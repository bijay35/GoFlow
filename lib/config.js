const fs = require("fs");
const path = require("path");

const CONFIG_PATH = path.join(__dirname, "..", ".goflow.json");

function loadConfig() {
  if (fs.existsSync(CONFIG_PATH)) {
    return JSON.parse(fs.readFileSync(CONFIG_PATH, "utf-8"));
  }
  return null;
}

function saveConfig(config) {
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2));
}

function getConfig() {
  const config = loadConfig();
  if (!config) {
    return {
      goproDir: "",
      videosDir: "",
      chunkSizeMB: 4,
      copyMode: "fastest",
    };
  }
  return {
    goproDir: config.goproDir || "",
    videosDir: config.videosDir || "",
    chunkSizeMB: config.chunkSizeMB || 4,
    copyMode: config.copyMode || "fastest",
  };
}

module.exports = { loadConfig, saveConfig, getConfig, CONFIG_PATH };
