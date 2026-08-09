const { execSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const { getFFmpegPath } = require("./ffmpeg");

const THUMB_CACHE = new Map();

function generateThumbnail(filePath) {
  // Check cache by filepath + mtime
  const stat = fs.statSync(filePath);
  const cacheKey = `${filePath}:${stat.mtimeMs}`;

  if (THUMB_CACHE.has(cacheKey)) {
    return THUMB_CACHE.get(cacheKey);
  }

  try {
    const ffmpeg = getFFmpegPath();
    const buf = execSync(
      `"${ffmpeg}" -v quiet -ss 1 -i "${filePath}" -vframes 1 -s 320x180 -f image2pipe -vcodec mjpeg pipe:1`,
      { encoding: "buffer", timeout: 10000, maxBuffer: 1024 * 1024 }
    );
    const base64 = `data:image/jpeg;base64,${buf.toString("base64")}`;
    THUMB_CACHE.set(cacheKey, base64);
    return base64;
  } catch {
    return null;
  }
}

module.exports = { generateThumbnail };
