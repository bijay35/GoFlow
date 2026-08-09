const fs = require("fs");
const path = require("path");
const { execSync } = require("child_process");
const { getFFprobePath } = require("./ffmpeg");

function getVideoInfo(filePath) {
  try {
    const ffprobe = getFFprobePath();
    const out = execSync(
      `"${ffprobe}" -v quiet -select_streams v:0 -show_entries stream=width,height -show_entries format=duration -of csv=p=0 "${filePath}"`,
      { encoding: "utf-8" }
    ).trim();
    const lines = out.split("\n");
    const [w, h] = lines[0].split(",").map(Number);
    const durationSec = parseFloat(lines[1]);
    const orientation = w > h ? "Landscape" : h > w ? "Portrait" : "Square";
    return { orientation, durationSec, width: w, height: h };
  } catch {
    return { orientation: "Unknown", durationSec: 0, width: 0, height: 0 };
  }
}

function scanDirectory(dirPath) {
  const mp4s = fs.readdirSync(dirPath).filter((f) => f.toLowerCase().endsWith(".mp4"));
  const grouped = {};

  for (const file of mp4s) {
    const filePath = path.join(dirPath, file);
    const stat = fs.statSync(filePath);
    const date = stat.mtime.toISOString().split("T")[0];
    const { orientation, durationSec, width, height } = getVideoInfo(filePath);

    if (!grouped[date]) grouped[date] = [];
    grouped[date].push({
      name: file,
      sizeMB: stat.size / (1024 * 1024),
      sizeBytes: stat.size,
      modified: stat.mtime.toLocaleTimeString(),
      modifiedISO: stat.mtime.toISOString(),
      orientation,
      durationSec,
      width,
      height,
    });
  }

  for (const date of Object.keys(grouped)) {
    grouped[date].sort((a, b) => a.name.localeCompare(b.name));
  }

  const dates = Object.keys(grouped).sort().reverse();

  return { grouped, dates, totalFiles: mp4s.length };
}

function listSubdirectories(dirPath) {
  try {
    return fs.readdirSync(dirPath)
      .filter((f) => {
        try { return fs.statSync(path.join(dirPath, f)).isDirectory(); }
        catch { return false; }
      })
      .sort();
  } catch {
    return [];
  }
}

module.exports = { getVideoInfo, scanDirectory, listSubdirectories };
