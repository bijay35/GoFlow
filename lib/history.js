const fs = require("fs");
const path = require("path");

const HISTORY_PATH = path.join(__dirname, "..", ".goflow-history.json");

function loadHistory() {
  if (fs.existsSync(HISTORY_PATH)) {
    return JSON.parse(fs.readFileSync(HISTORY_PATH, "utf-8"));
  }
  return [];
}

function saveHistory(history) {
  fs.writeFileSync(HISTORY_PATH, JSON.stringify(history, null, 2));
}

function logToHistory(entry) {
  const history = loadHistory();
  history.push({
    timestamp: new Date().toISOString(),
    ...entry,
  });
  saveHistory(history);
}

function logCopyToHistory(files, srcDir, destDir) {
  logToHistory({
    action: "copy",
    source: srcDir,
    destination: destDir,
    files: files.map((f) => ({
      name: f.name,
      sizeMB: Math.round(f.sizeMB * 10) / 10,
      durationSec: Math.round(f.durationSec),
    })),
    totalFiles: files.length,
    totalSizeMB: Math.round(files.reduce((s, f) => s + f.sizeMB, 0) * 10) / 10,
  });
}

function logMergeToHistory(files, outputPath, details) {
  logToHistory({
    action: "merge",
    files: files.map((f) => ({
      name: f.name,
      sizeMB: Math.round(f.sizeMB * 10) / 10,
      durationSec: Math.round(f.durationSec),
    })),
    totalFiles: files.length,
    outputPath,
    outputSizeMB: details?.sizeMB ? Math.round(details.sizeMB * 10) / 10 : null,
    outputDuration: details?.duration || null,
  });
}

function logCorruptionCheckToHistory(files, srcDir, mode, healthy, corrupted) {
  logToHistory({
    action: "corruption-check",
    source: srcDir,
    mode,
    totalFiles: files.length,
    healthy,
    corrupted,
    corruptedFiles: corrupted > 0 ? files.filter((_, i) => i < corrupted).map((f) => f.name) : [],
  });
}

function logTelemetryToHistory(files, srcDir, destDir, extracted, noData) {
  logToHistory({
    action: "telemetry",
    source: srcDir,
    destination: destDir,
    totalFiles: files.length,
    extracted,
    noData,
  });
}

module.exports = {
  loadHistory,
  saveHistory,
  logToHistory,
  logCopyToHistory,
  logMergeToHistory,
  logCorruptionCheckToHistory,
  logTelemetryToHistory,
  HISTORY_PATH,
};
