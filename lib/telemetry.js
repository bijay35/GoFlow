const fs = require("fs");
const path = require("path");
const { execSync } = require("child_process");
const { getFFmpegPath, getFFprobePath } = require("./ffmpeg");

function extractTelemetry(filePath, outputDir) {
  const ffmpeg = getFFmpegPath();
  const ffprobe = getFFprobePath();
  const baseName = path.basename(filePath, path.extname(filePath));
  const results = [];

  try {
    const probe = execSync(
      `"${ffprobe}" -v quiet -show_streams -of json "${filePath}"`,
      { encoding: "utf-8" }
    );
    const streams = JSON.parse(probe).streams || [];
    const dataStreams = streams.filter(
      (s) => s.codec_type === "data" || s.codec_tag_string === "gpmd"
    );

    if (dataStreams.length === 0) {
      return { found: false, files: [] };
    }

    for (const stream of dataStreams) {
      const tag = stream.codec_tag_string || stream.codec_name || "data";
      const outFile = path.join(outputDir, `${baseName}_telemetry_${tag}.bin`);
      try {
        execSync(
          `"${ffmpeg}" -v quiet -y -i "${filePath}" -map 0:${stream.index} -f rawvideo "${outFile}"`,
          { encoding: "utf-8", timeout: 60000 }
        );
        if (fs.existsSync(outFile) && fs.statSync(outFile).size > 0) {
          results.push(outFile);
        }
      } catch {}
    }

    const jsonFile = path.join(outputDir, `${baseName}_metadata.json`);
    try {
      const metadata = execSync(
        `"${ffprobe}" -v quiet -show_format -show_streams -of json "${filePath}"`,
        { encoding: "utf-8" }
      );
      fs.writeFileSync(jsonFile, metadata);
      results.push(jsonFile);
    } catch {}

    return { found: true, files: results };
  } catch {
    return { found: false, files: [] };
  }
}

async function runTelemetryExtraction(filesToExtract, srcDir, destDir, onProgress) {
  fs.mkdirSync(destDir, { recursive: true });

  let extracted = 0;
  let noData = 0;

  for (let i = 0; i < filesToExtract.length; i++) {
    const file = filesToExtract[i];
    const filePath = path.join(srcDir, file.name);

    if (onProgress) {
      onProgress({ type: "extracting", file: file.name, fileIndex: i, totalFiles: filesToExtract.length });
    }

    const result = extractTelemetry(filePath, destDir);

    if (result.found && result.files.length > 0) {
      extracted++;
      if (onProgress) {
        onProgress({ type: "file-complete", file: file.name, found: true, sidecarCount: result.files.length, sidecarFiles: result.files });
      }
    } else {
      noData++;
      if (onProgress) {
        onProgress({ type: "file-complete", file: file.name, found: false });
      }
    }
  }

  if (onProgress) {
    onProgress({ type: "complete", extracted, noData, destDir });
  }

  return { extracted, noData, destDir };
}

module.exports = { extractTelemetry, runTelemetryExtraction };
