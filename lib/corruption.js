const { execSync, spawn } = require("child_process");
const { getFFmpegPath, getFFprobePath } = require("./ffmpeg");

function checkQuick(filePath) {
  try {
    const ffprobe = getFFprobePath();
    execSync(
      `"${ffprobe}" -v error -select_streams v:0 -show_entries stream=codec_name,width,height,duration -show_entries format=duration,size -of csv=p=0 "${filePath}"`,
      { encoding: "utf-8", timeout: 30000 }
    );
    return { ok: true, errors: null };
  } catch (err) {
    return { ok: false, errors: (err.stderr || err.message).trim() };
  }
}

function checkFull(filePath) {
  return new Promise((resolve) => {
    const ffmpeg = getFFmpegPath();
    const errors = [];
    const proc = spawn(ffmpeg, [
      "-v", "error",
      "-i", filePath,
      "-f", "null",
      "-",
    ], { stdio: ["pipe", "pipe", "pipe"] });

    proc.stderr.on("data", (data) => {
      const lines = data.toString().trim().split("\n").filter(Boolean);
      errors.push(...lines);
    });

    proc.on("close", (code) => {
      resolve({
        ok: errors.length === 0 && code === 0,
        errors: errors.length > 0 ? errors.join("\n") : null,
      });
    });
  });
}

module.exports = { checkQuick, checkFull };
