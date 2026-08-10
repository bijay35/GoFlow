const { app, BrowserWindow, ipcMain, dialog } = require("electron");
const path = require("path");
const fs = require("fs");
const { getConfig, saveConfig } = require("./lib/config");
const { loadHistory, logCopyToHistory, logMergeToHistory, logCorruptionCheckToHistory, logTelemetryToHistory } = require("./lib/history");
const { scanDirectory, getVideoInfo, listSubdirectories } = require("./lib/scanner");
const { copyWithProgress, filterAlreadyCopied } = require("./lib/copy");
const { checkMergeCompatibility, mergeVideos, verifyMergedFile } = require("./lib/merge");
const { checkQuick, checkFull } = require("./lib/corruption");
const { runTelemetryExtraction } = require("./lib/telemetry");
const { generateThumbnail } = require("./lib/thumbnail");
const { formatSize, formatDuration } = require("./lib/format");
const { checkFFmpegInstalled } = require("./lib/ffmpeg");

let mainWindow;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    title: "GoFlow",
    icon: path.join(__dirname, "ui", "icon.png"),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.loadFile(path.join(__dirname, "ui", "index.html"));
  mainWindow.setMenuBarVisibility(false);
}

app.whenReady().then(() => {
  createWindow();

  // Check ffmpeg on startup
  const ffmpegCheck = checkFFmpegInstalled();
  if (!ffmpegCheck.ok) {
    dialog.showMessageBoxSync(mainWindow, {
      type: "error",
      title: "ffmpeg not found",
      message: `${ffmpegCheck.missing.join(" and ")} not found`,
      detail: `GoFlow requires ffmpeg to work with video files.\n\nInstall with:\n${ffmpegCheck.installHint}`,
      buttons: ["OK"],
    });
  }
});

app.on("window-all-closed", () => {
  app.quit();
});

// ── IPC Handlers ──

// Config
ipcMain.handle("config:get", () => getConfig());

ipcMain.handle("config:set", (_, config) => {
  saveConfig(config);
  return { ok: true };
});

// Browse directory (native dialog)
ipcMain.handle("browse:directory", async (_, opts) => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ["openDirectory"],
    title: opts?.title || "Select Directory",
    defaultPath: opts?.defaultPath || undefined,
  });
  if (result.canceled) return null;
  return result.filePaths[0];
});

// List subdirectories
ipcMain.handle("browse:list", (_, dirPath) => {
  const dirs = listSubdirectories(dirPath);
  return dirs.map((name) => {
    const full = path.join(dirPath, name);
    const mp4s = fs.readdirSync(full).filter((f) => f.toLowerCase().endsWith(".mp4"));
    return { name, path: full, mp4Count: mp4s.length };
  });
});

// Scan directory for videos
ipcMain.handle("scan:directory", (_, dirPath) => {
  try {
    return scanDirectory(dirPath);
  } catch (err) {
    return { error: err.message };
  }
});

// Thumbnail
ipcMain.handle("thumbnail:get", (_, filePath) => {
  return generateThumbnail(filePath);
});

// History
ipcMain.handle("history:get", () => loadHistory());

// Check merge compatibility
ipcMain.handle("merge:check", (_, { files, srcDir }) => {
  return checkMergeCompatibility(files, srcDir);
});

// Verify merged file
ipcMain.handle("merge:verify", (_, outputPath) => {
  return verifyMergedFile(outputPath);
});

// ── Long-running jobs via IPC send/on ──

let activeJob = null;

function sendProgress(event, data) {
  try {
    event.sender.send("job:progress", data);
  } catch {}
}

// Copy
ipcMain.on("copy:start", async (event, { files, srcDir, destDir }) => {
  const config = getConfig();
  activeJob = "copy";

  const onProgress = (data) => sendProgress(event, data);

  try {
    // Check for already copied
    const { skipped, remaining } = filterAlreadyCopied(files, srcDir, destDir);

    if (skipped.length > 0) {
      sendProgress(event, { type: "skipped", files: skipped.map((f) => f.name), count: skipped.length });
    }

    if (remaining.length === 0) {
      sendProgress(event, { type: "copy-complete", copied: 0, failed: 0, skipped: skipped.length, destDir });
      activeJob = null;
      return;
    }

    const result = await copyWithProgress(remaining, srcDir, destDir, onProgress, config);

    if (result.copied > 0) {
      logCopyToHistory(remaining.slice(0, result.copied), srcDir, destDir);
    }

    sendProgress(event, { type: "job-done", ...result, skipped: skipped.length });
  } catch (err) {
    sendProgress(event, { type: "error", error: err.message });
  }

  activeJob = null;
});

// Merge
ipcMain.on("merge:start", async (event, { files, srcDir, outputName }) => {
  activeJob = "merge";
  const onProgress = (data) => sendProgress(event, data);

  try {
    const outputPath = await mergeVideos(files, srcDir, outputName, onProgress);
    const verifyResult = verifyMergedFile(outputPath);
    logMergeToHistory(files, outputPath, verifyResult.details);
    sendProgress(event, { type: "job-done", outputPath, verify: verifyResult });
  } catch (err) {
    sendProgress(event, { type: "error", error: err.message });
  }

  activeJob = null;
});

// Copy + Merge
ipcMain.on("copy-merge:start", async (event, { files, srcDir, destDir, outputName }) => {
  const config = getConfig();
  activeJob = "copy-merge";
  const onProgress = (data) => sendProgress(event, data);

  try {
    const { skipped, remaining } = filterAlreadyCopied(files, srcDir, destDir);

    if (skipped.length > 0) {
      sendProgress(event, { type: "skipped", files: skipped.map((f) => f.name), count: skipped.length });
    }

    if (remaining.length > 0) {
      const copyResult = await copyWithProgress(remaining, srcDir, destDir, onProgress, config);
      if (copyResult.copied > 0) {
        logCopyToHistory(remaining.slice(0, copyResult.copied), srcDir, destDir);
      }
    }

    sendProgress(event, { type: "merge-starting" });
    const outputPath = await mergeVideos(files, destDir, outputName, onProgress);
    const verifyResult = verifyMergedFile(outputPath);
    logMergeToHistory(files, outputPath, verifyResult.details);
    sendProgress(event, { type: "job-done", outputPath, verify: verifyResult });
  } catch (err) {
    sendProgress(event, { type: "error", error: err.message });
  }

  activeJob = null;
});

// Corruption check
ipcMain.on("corruption:start", async (event, { files, srcDir, mode }) => {
  activeJob = "corruption";
  const isFullCheck = mode === "full";

  const corrupted = [];
  const healthy = [];

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const filePath = path.join(srcDir, file.name);

    sendProgress(event, { type: "checking", file: file.name, fileIndex: i, totalFiles: files.length });

    let result;
    if (isFullCheck) {
      result = await checkFull(filePath);
    } else {
      result = checkQuick(filePath);
    }

    if (result.ok) {
      healthy.push(file);
      sendProgress(event, { type: "file-result", file: file.name, ok: true, fileIndex: i, totalFiles: files.length });
    } else {
      corrupted.push({ file, errors: result.errors });
      sendProgress(event, { type: "file-result", file: file.name, ok: false, errors: result.errors, fileIndex: i, totalFiles: files.length });
    }
  }

  logCorruptionCheckToHistory(files, srcDir, mode, healthy.length, corrupted.length);
  sendProgress(event, { type: "job-done", healthy: healthy.length, corrupted: corrupted.length, corruptedFiles: corrupted });
  activeJob = null;
});

// Telemetry extraction
ipcMain.on("telemetry:start", async (event, { files, srcDir, destDir }) => {
  activeJob = "telemetry";
  const onProgress = (data) => sendProgress(event, data);

  try {
    const result = await runTelemetryExtraction(files, srcDir, destDir, onProgress);
    logTelemetryToHistory(files, srcDir, destDir, result.extracted, result.noData);
    sendProgress(event, { type: "job-done", ...result });
  } catch (err) {
    sendProgress(event, { type: "error", error: err.message });
  }

  activeJob = null;
});
