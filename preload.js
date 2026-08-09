const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("goflow", {
  // Config
  getConfig: () => ipcRenderer.invoke("config:get"),
  setConfig: (config) => ipcRenderer.invoke("config:set", config),

  // Browse
  browseDirectory: (opts) => ipcRenderer.invoke("browse:directory", opts),
  listFolders: (dirPath) => ipcRenderer.invoke("browse:list", dirPath),

  // Scan
  scanDirectory: (dirPath) => ipcRenderer.invoke("scan:directory", dirPath),

  // Thumbnails
  getThumbnail: (filePath) => ipcRenderer.invoke("thumbnail:get", filePath),

  // History
  getHistory: () => ipcRenderer.invoke("history:get"),

  // Merge check
  checkMergeCompat: (files, srcDir) => ipcRenderer.invoke("merge:check", { files, srcDir }),
  verifyMergedFile: (outputPath) => ipcRenderer.invoke("merge:verify", outputPath),

  // Long-running jobs
  startCopy: (data) => ipcRenderer.send("copy:start", data),
  startMerge: (data) => ipcRenderer.send("merge:start", data),
  startCopyMerge: (data) => ipcRenderer.send("copy-merge:start", data),
  startCorruptionCheck: (data) => ipcRenderer.send("corruption:start", data),
  startTelemetry: (data) => ipcRenderer.send("telemetry:start", data),

  // Progress listener
  onProgress: (callback) => {
    const handler = (_, data) => callback(data);
    ipcRenderer.on("job:progress", handler);
    return () => ipcRenderer.removeListener("job:progress", handler);
  },
});
