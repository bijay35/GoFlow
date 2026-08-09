const fs = require("fs");
const path = require("path");
const { execSync, spawn } = require("child_process");
const { getFFmpegPath, getFFprobePath } = require("./ffmpeg");
const { formatDuration, formatSize } = require("./format");
const { checkQuick } = require("./corruption");

function getStreamInfo(filePath) {
  try {
    const ffprobe = getFFprobePath();
    const out = execSync(
      `"${ffprobe}" -v quiet -select_streams v:0 -show_entries stream=codec_name,width,height,r_frame_rate -of json "${filePath}"`,
      { encoding: "utf-8" }
    );
    const video = JSON.parse(out).streams[0];

    const audioOut = execSync(
      `"${ffprobe}" -v quiet -select_streams a:0 -show_entries stream=codec_name,sample_rate,channels -of json "${filePath}"`,
      { encoding: "utf-8" }
    );
    const audioStreams = JSON.parse(audioOut).streams;
    const audio = audioStreams.length > 0 ? audioStreams[0] : null;

    return { video, audio };
  } catch {
    return null;
  }
}

function checkMergeCompatibility(filesToMerge, srcDir) {
  const infos = [];
  for (const file of filesToMerge) {
    const filePath = path.join(srcDir, file.name);
    const info = getStreamInfo(filePath);
    if (!info) {
      return { compatible: false, error: `Could not read stream info for ${file.name}` };
    }
    infos.push({ file, info });
  }

  const ref = infos[0].info;
  const mismatches = [];

  for (let i = 1; i < infos.length; i++) {
    const { file, info } = infos[i];
    const issues = [];

    if (info.video.codec_name !== ref.video.codec_name)
      issues.push(`codec: ${info.video.codec_name} vs ${ref.video.codec_name}`);
    if (info.video.width !== ref.video.width || info.video.height !== ref.video.height)
      issues.push(`resolution: ${info.video.width}x${info.video.height} vs ${ref.video.width}x${ref.video.height}`);
    if (info.video.r_frame_rate !== ref.video.r_frame_rate)
      issues.push(`fps: ${info.video.r_frame_rate} vs ${ref.video.r_frame_rate}`);
    if (ref.audio && info.audio) {
      if (info.audio.codec_name !== ref.audio.codec_name)
        issues.push(`audio codec: ${info.audio.codec_name} vs ${ref.audio.codec_name}`);
      if (info.audio.sample_rate !== ref.audio.sample_rate)
        issues.push(`sample rate: ${info.audio.sample_rate} vs ${ref.audio.sample_rate}`);
    }

    if (issues.length > 0) {
      mismatches.push({ file: file.name, issues });
    }
  }

  const fps = ref.video.r_frame_rate ? Math.round(eval(ref.video.r_frame_rate)) : "?";
  const reference = {
    codec: ref.video.codec_name,
    width: ref.video.width,
    height: ref.video.height,
    fps,
    audioCodec: ref.audio ? ref.audio.codec_name : null,
    audioSampleRate: ref.audio ? ref.audio.sample_rate : null,
  };

  return { compatible: mismatches.length === 0, mismatches, reference };
}

function mergeVideos(filesToMerge, destDir, outputName, onProgress) {
  return new Promise((resolve, reject) => {
    const ffmpeg = getFFmpegPath();
    const inputTxtPath = path.join(destDir, "input.txt");
    const inputContent = filesToMerge
      .map((f) => `file '${path.join(destDir, f.name)}'`)
      .join("\n");
    fs.writeFileSync(inputTxtPath, inputContent);

    const outputPath = path.join(destDir, `${outputName}.mp4`);
    const totalDuration = filesToMerge.reduce((s, f) => s + f.durationSec, 0);

    const proc = spawn(ffmpeg, [
      "-f", "concat",
      "-safe", "0",
      "-i", inputTxtPath,
      "-c", "copy",
      "-y",
      outputPath,
    ], { stdio: ["pipe", "pipe", "pipe"] });

    let stderrBuf = "";

    proc.stderr.on("data", (data) => {
      stderrBuf += data.toString();

      const timeMatch = stderrBuf.match(/time=(\d+):(\d+):(\d+\.\d+)/g);
      if (timeMatch && onProgress) {
        const last = timeMatch[timeMatch.length - 1];
        const parts = last.match(/time=(\d+):(\d+):(\d+\.\d+)/);
        const currentSec = parseInt(parts[1]) * 3600 + parseInt(parts[2]) * 60 + parseFloat(parts[3]);
        const pct = Math.min((currentSec / totalDuration) * 100, 100).toFixed(1);
        onProgress({
          type: "progress",
          currentSec,
          totalDuration,
          pct: parseFloat(pct),
          currentFormatted: formatDuration(currentSec),
          totalFormatted: formatDuration(totalDuration),
        });
      }
    });

    proc.on("close", (code) => {
      // Clean up input.txt
      try { fs.unlinkSync(inputTxtPath); } catch {}

      if (code === 0) {
        const outStat = fs.statSync(outputPath);
        if (onProgress) {
          onProgress({ type: "complete", outputPath, sizeMB: outStat.size / (1024 * 1024) });
        }
        resolve(outputPath);
      } else {
        const err = new Error(`ffmpeg exit code ${code}`);
        if (onProgress) {
          onProgress({ type: "error", error: err.message });
        }
        reject(err);
      }
    });
  });
}

function verifyMergedFile(outputPath) {
  const result = checkQuick(outputPath);
  if (!result.ok) {
    return { ok: false, errors: result.errors };
  }

  try {
    const ffprobe = getFFprobePath();
    const out = execSync(
      `"${ffprobe}" -v quiet -show_entries format=duration,size,bit_rate -show_entries stream=codec_name,width,height,r_frame_rate,bit_rate -of json "${outputPath}"`,
      { encoding: "utf-8" }
    );
    const info = JSON.parse(out);
    const format = info.format || {};
    const video = (info.streams || []).find((s) => s.codec_name && s.width);
    const audio = (info.streams || []).find((s) => s.codec_name && !s.width);

    const durationSec = parseFloat(format.duration || 0);
    const sizeBytes = parseInt(format.size || 0);
    const bitrate = parseInt(format.bit_rate || 0);

    return {
      ok: true,
      details: {
        duration: formatDuration(durationSec),
        durationSec,
        sizeMB: sizeBytes / (1024 * 1024),
        sizeFormatted: formatSize(sizeBytes / (1024 * 1024)),
        bitrateMbps: (bitrate / 1000000).toFixed(1),
        video: video ? {
          codec: video.codec_name,
          width: video.width,
          height: video.height,
          fps: video.r_frame_rate ? Math.round(eval(video.r_frame_rate)) : null,
        } : null,
        audio: audio ? { codec: audio.codec_name } : null,
      },
    };
  } catch {
    return { ok: true, details: null };
  }
}

module.exports = { getStreamInfo, checkMergeCompatibility, mergeVideos, verifyMergedFile };
