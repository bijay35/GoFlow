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

function logCopyToHistory(files, srcDir, destDir) {
  const history = loadHistory();
  history.push({
    timestamp: new Date().toISOString(),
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
  saveHistory(history);
}

module.exports = { loadHistory, saveHistory, logCopyToHistory, HISTORY_PATH };
