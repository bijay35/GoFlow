const path = require("path");
const { execSync } = require("child_process");
const fs = require("fs");

function getFFmpegPath() {
  // Packaged Electron app
  if (process.type === "browser") {
    try {
      const { app } = require("electron");
      if (app.isPackaged) {
        const p = path.join(process.resourcesPath, "bin", process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg");
        return p;
      }
    } catch {}
  }
  // Development: use ffmpeg-static npm package
  try {
    return require("ffmpeg-static");
  } catch {}
  // Fallback: system PATH
  return "ffmpeg";
}

function getFFprobePath() {
  if (process.type === "browser") {
    try {
      const { app } = require("electron");
      if (app.isPackaged) {
        const p = path.join(process.resourcesPath, "bin", process.platform === "win32" ? "ffprobe.exe" : "ffprobe");
        return p;
      }
    } catch {}
  }
  try {
    return require("ffprobe-static").path;
  } catch {}
  return "ffprobe";
}

function checkFFmpegInstalled() {
  const ffmpeg = getFFmpegPath();
  const ffprobe = getFFprobePath();
  const missing = [];

  // Check ffmpeg
  if (ffmpeg !== "ffmpeg" && !fs.existsSync(ffmpeg)) {
    missing.push("ffmpeg");
  } else if (ffmpeg === "ffmpeg") {
    try {
      execSync("ffmpeg -version", { stdio: "ignore", timeout: 5000 });
    } catch {
      missing.push("ffmpeg");
    }
  }

  // Check ffprobe
  if (ffprobe !== "ffprobe" && !fs.existsSync(ffprobe)) {
    missing.push("ffprobe");
  } else if (ffprobe === "ffprobe") {
    try {
      execSync("ffprobe -version", { stdio: "ignore", timeout: 5000 });
    } catch {
      missing.push("ffprobe");
    }
  }

  if (missing.length === 0) {
    return { ok: true };
  }

  const platform = process.platform;
  let installHint;
  if (platform === "linux") {
    installHint = "sudo apt install ffmpeg";
  } else if (platform === "darwin") {
    installHint = "brew install ffmpeg";
  } else if (platform === "win32") {
    installHint = "Download from https://ffmpeg.org/download.html and add to PATH";
  } else {
    installHint = "Install ffmpeg from https://ffmpeg.org/download.html";
  }

  return {
    ok: false,
    missing,
    message: `${missing.join(" and ")} not found.\n\nGoFlow requires ffmpeg to work with video files.\n\nInstall with:\n  ${installHint}\n\nOr run: npm install ffmpeg-static ffprobe-static`,
    installHint,
  };
}

module.exports = { getFFmpegPath, getFFprobePath, checkFFmpegInstalled };
