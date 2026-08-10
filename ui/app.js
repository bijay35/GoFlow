// ── GoFlow App — View Router & Logic ──

const content = document.getElementById("content");
let currentView = null;

// ── Navigation ──
document.querySelectorAll(".nav-item").forEach((item) => {
  item.addEventListener("click", (e) => {
    e.preventDefault();
    const view = item.dataset.view;
    switchView(view);
  });
});

function switchView(viewName) {
  // Update nav
  document.querySelectorAll(".nav-item").forEach((el) => el.classList.remove("active"));
  document.querySelector(`[data-view="${viewName}"]`)?.classList.add("active");

  // Load template
  const tmpl = document.getElementById(`tmpl-${viewName}`);
  if (!tmpl) return;

  content.innerHTML = "";
  content.appendChild(tmpl.content.cloneNode(true));
  currentView = viewName;

  // Initialize view
  switch (viewName) {
    case "copy": initCopyView(); break;
    case "merge": initMergeView(); break;
    case "copy-merge": initCopyMergeView(); break;
    case "corruption": initCorruptionView(); break;
    case "telemetry": initTelemetryView(); break;
    case "history": initHistoryView(); break;
    case "settings": initSettingsView(); break;
  }
}

// ── Helpers ──
async function loadConfigDefaults() {
  return await window.goflow.getConfig();
}

function setupBrowseButton(btnId, inputId, title, defaultPath) {
  const btn = document.getElementById(btnId);
  const input = document.getElementById(inputId);
  btn.addEventListener("click", async () => {
    const dir = await window.goflow.browseDirectory({ title, defaultPath: input.value || defaultPath });
    if (dir) {
      input.value = dir;
      input.dispatchEvent(new Event("change"));
    }
  });
}

function setupScanButton(scanBtnId, srcInputId, fileAreaId, gridId, summaryId, selectAllId, selectNoneId, onScan) {
  const scanBtn = document.getElementById(scanBtnId);
  const srcInput = document.getElementById(srcInputId);

  srcInput.addEventListener("change", () => {
    scanBtn.disabled = !srcInput.value;
  });

  scanBtn.addEventListener("click", async () => {
    const dir = srcInput.value;
    if (!dir) return;

    scanBtn.disabled = true;
    scanBtn.innerHTML = '<span class="spinner"></span> Scanning...';

    const result = await window.goflow.scanDirectory(dir);

    if (result.error) {
      scanBtn.textContent = "Scan Source";
      scanBtn.disabled = false;
      alert("Scan failed: " + result.error);
      return;
    }

    scanBtn.style.display = "none";

    const fileArea = document.getElementById(fileAreaId);
    fileArea.style.display = "block";

    const grid = document.getElementById(gridId);
    const summary = document.getElementById(summaryId);
    const selector = new FileSelector(grid, summary, dir);
    selector.setFiles(result.grouped, result.dates);

    document.getElementById(selectAllId).addEventListener("click", () => selector.selectAll());
    document.getElementById(selectNoneId).addEventListener("click", () => selector.selectNone());

    if (onScan) onScan(selector, result);
  });
}

// ── Copy View ──
function initCopyView() {
  loadConfigDefaults().then((config) => {
    document.getElementById("copy-src").value = config.goproDir || "";
    document.getElementById("copy-dest").value = config.videosDir || "";
    document.getElementById("copy-scan-btn").disabled = !config.goproDir;
  });

  setupBrowseButton("copy-src-btn", "copy-src", "Select GoPro SD Card Folder");
  setupBrowseButton("copy-dest-btn", "copy-dest", "Select Destination Folder");

  let fileSelector = null;

  setupScanButton("copy-scan-btn", "copy-src", "copy-file-area", "copy-file-grid", "copy-summary", "copy-select-all", "copy-select-none", (selector) => {
    fileSelector = selector;
  });

  document.getElementById("copy-start-btn").addEventListener("click", () => {
    if (!fileSelector) return;
    const files = fileSelector.getSelectedFiles();
    if (files.length === 0) return alert("No files selected");

    const srcDir = document.getElementById("copy-src").value;
    let destDir = document.getElementById("copy-dest").value;
    const newFolder = document.getElementById("copy-new-folder").value.trim();
    if (newFolder) destDir = destDir + "/" + newFolder;
    if (!destDir) return alert("No destination selected");

    document.getElementById("copy-file-area").style.display = "none";
    const progressArea = document.getElementById("copy-progress");
    const panel = new ProgressPanel(progressArea);
    panel.start("Copy");

    window.goflow.startCopy({ files, srcDir, destDir });
  });
}

// ── Merge View ──
function initMergeView() {
  loadConfigDefaults().then((config) => {
    document.getElementById("merge-src").value = config.videosDir || "";
  });

  setupBrowseButton("merge-src-btn", "merge-src", "Select Folder with Videos");

  let fileSelector = null;

  setupScanButton("merge-scan-btn", "merge-src", "merge-file-area", "merge-file-grid", "merge-summary", "merge-select-all", "merge-select-none", (selector) => {
    fileSelector = selector;
  });

  document.getElementById("merge-start-btn").addEventListener("click", async () => {
    if (!fileSelector) return;
    const files = fileSelector.getSelectedFiles();
    if (files.length < 2) return alert("Select at least 2 files to merge");

    const srcDir = document.getElementById("merge-src").value;
    const outputName = document.getElementById("merge-output-name").value.trim() || "merged-output";

    // Check compatibility first
    const compat = await window.goflow.checkMergeCompat(files, srcDir);
    const compatEl = document.getElementById("merge-compat");

    if (compat.compatible) {
      const ref = compat.reference;
      compatEl.className = "compat-result compat-ok";
      compatEl.textContent = `All ${files.length} files compatible: ${ref.codec} ${ref.width}x${ref.height} ${ref.fps}fps`;
    } else if (compat.error) {
      compatEl.className = "compat-result compat-warn";
      compatEl.textContent = compat.error;
      return;
    } else {
      compatEl.className = "compat-result compat-warn";
      let html = `${compat.mismatches.length} file(s) have mismatched formats:<br>`;
      for (const m of compat.mismatches) {
        html += `${m.file}: ${m.issues.join(", ")}<br>`;
      }
      compatEl.innerHTML = html;
      if (!confirm("Files have mismatched formats. Merge anyway?")) return;
    }

    document.getElementById("merge-file-area").style.display = "none";
    const progressArea = document.getElementById("merge-progress");
    const panel = new ProgressPanel(progressArea);
    panel.start("Merge");

    window.goflow.startMerge({ files, srcDir, outputName });
  });
}

// ── Copy + Merge View ──
function initCopyMergeView() {
  loadConfigDefaults().then((config) => {
    document.getElementById("cm-src").value = config.goproDir || "";
    document.getElementById("cm-dest").value = config.videosDir || "";
    document.getElementById("cm-scan-btn").disabled = !config.goproDir;
  });

  setupBrowseButton("cm-src-btn", "cm-src", "Select GoPro SD Card Folder");
  setupBrowseButton("cm-dest-btn", "cm-dest", "Select Destination Folder");

  let fileSelector = null;

  setupScanButton("cm-scan-btn", "cm-src", "cm-file-area", "cm-file-grid", "cm-summary", "cm-select-all", "cm-select-none", (selector) => {
    fileSelector = selector;
  });

  document.getElementById("cm-start-btn").addEventListener("click", () => {
    if (!fileSelector) return;
    const files = fileSelector.getSelectedFiles();
    if (files.length === 0) return alert("No files selected");

    const srcDir = document.getElementById("cm-src").value;
    let destDir = document.getElementById("cm-dest").value;
    const newFolder = document.getElementById("cm-new-folder").value.trim();
    if (newFolder) destDir = destDir + "/" + newFolder;
    const outputName = document.getElementById("cm-output-name").value.trim() || "merged-output";
    if (!destDir) return alert("No destination selected");

    document.getElementById("cm-file-area").style.display = "none";
    const progressArea = document.getElementById("cm-progress");
    const panel = new ProgressPanel(progressArea);
    panel.start("Copy + Merge");

    window.goflow.startCopyMerge({ files, srcDir, destDir, outputName });
  });
}

// ── Corruption Check View ──
function initCorruptionView() {
  loadConfigDefaults().then((config) => {
    document.getElementById("corr-src").value = config.videosDir || "";
  });

  setupBrowseButton("corr-src-btn", "corr-src", "Select Folder to Check");

  let fileSelector = null;

  setupScanButton("corr-scan-btn", "corr-src", "corr-file-area", "corr-file-grid", "corr-summary", "corr-select-all", "corr-select-none", (selector) => {
    fileSelector = selector;
  });

  document.getElementById("corr-start-btn").addEventListener("click", () => {
    if (!fileSelector) return;
    const files = fileSelector.getSelectedFiles();
    if (files.length === 0) return alert("No files selected");

    const srcDir = document.getElementById("corr-src").value;
    const mode = document.getElementById("corr-mode").value;

    document.getElementById("corr-file-area").style.display = "none";
    const progressArea = document.getElementById("corr-progress");
    const panel = new ProgressPanel(progressArea);
    panel.start(mode === "full" ? "Full Corruption Check" : "Quick Corruption Check");

    window.goflow.startCorruptionCheck({ files, srcDir, mode });
  });
}

// ── Telemetry View ──
function initTelemetryView() {
  loadConfigDefaults().then((config) => {
    document.getElementById("tele-src").value = config.goproDir || "";
    document.getElementById("tele-scan-btn").disabled = !config.goproDir;
  });

  setupBrowseButton("tele-src-btn", "tele-src", "Select Folder with GoPro Videos");

  let fileSelector = null;

  setupScanButton("tele-scan-btn", "tele-src", "tele-file-area", "tele-file-grid", "tele-summary", "tele-select-all", "tele-select-none", (selector) => {
    fileSelector = selector;
  });

  document.getElementById("tele-start-btn").addEventListener("click", () => {
    if (!fileSelector) return;
    const files = fileSelector.getSelectedFiles();
    if (files.length === 0) return alert("No files selected");

    const srcDir = document.getElementById("tele-src").value;
    const destDir = srcDir + "/telemetry";

    document.getElementById("tele-file-area").style.display = "none";
    const progressArea = document.getElementById("tele-progress");
    const panel = new ProgressPanel(progressArea);
    panel.start("Telemetry Extraction");

    window.goflow.startTelemetry({ files, srcDir, destDir });
  });
}

// ── History View ──
const actionLabels = {
  copy: "Copy",
  merge: "Merge",
  "corruption-check": "Corruption Check",
  telemetry: "Telemetry",
};

const actionColors = {
  copy: "var(--accent)",
  merge: "var(--green)",
  "corruption-check": "var(--yellow)",
  telemetry: "var(--text)",
};

function renderHistoryEntry(entry) {
  const date = new Date(entry.timestamp);
  const action = entry.action || "copy";
  const label = actionLabels[action] || action;
  const color = actionColors[action] || "var(--text)";

  let details = "";
  switch (action) {
    case "copy":
      details = `
        <span>${entry.totalFiles} files</span>
        <span>${formatSizeMB(entry.totalSizeMB)}</span>
        <span>${entry.source} &rarr; ${entry.destination}</span>
      `;
      break;
    case "merge":
      details = `
        <span>${entry.totalFiles} files merged</span>
        ${entry.outputSizeMB ? `<span>${formatSizeMB(entry.outputSizeMB)}</span>` : ""}
        ${entry.outputDuration ? `<span>${entry.outputDuration}</span>` : ""}
        <span>${entry.outputPath}</span>
      `;
      break;
    case "corruption-check":
      details = `
        <span>${entry.totalFiles} files checked (${entry.mode})</span>
        <span style="color:var(--green)">${entry.healthy} healthy</span>
        ${entry.corrupted > 0 ? `<span style="color:var(--red)">${entry.corrupted} corrupted</span>` : ""}
        <span>${entry.source}</span>
      `;
      break;
    case "telemetry":
      details = `
        <span>${entry.totalFiles} files scanned</span>
        <span>${entry.extracted} with telemetry</span>
        <span>${entry.noData} without</span>
        <span>${entry.destination}</span>
      `;
      break;
    default:
      details = `<span>${entry.totalFiles || 0} files</span>`;
  }

  return `
    <div class="history-entry">
      <div class="history-date">
        <span class="badge" style="background:${color}20;color:${color}">${label}</span>
        ${date.toLocaleDateString()} ${date.toLocaleTimeString()}
      </div>
      <div class="history-details">${details}</div>
    </div>
  `;
}

async function initHistoryView() {
  const list = document.getElementById("history-list");
  const history = await window.goflow.getHistory();

  if (history.length === 0) {
    list.innerHTML = '<div class="history-empty">No history yet</div>';
    return;
  }

  const entries = history.slice(-30).reverse();
  list.innerHTML = entries.map(renderHistoryEntry).join("");
}

// ── Settings View ──
async function initSettingsView() {
  const config = await window.goflow.getConfig();

  document.getElementById("set-gopro-dir").value = config.goproDir || "";
  document.getElementById("set-videos-dir").value = config.videosDir || "";
  document.getElementById("set-copy-mode").value = config.copyMode || "fastest";
  document.getElementById("set-chunk-size").value = config.chunkSizeMB || 4;

  // Show/hide chunk size based on mode
  const modeSelect = document.getElementById("set-copy-mode");
  const chunkRow = document.getElementById("set-chunk-row");
  chunkRow.style.display = modeSelect.value === "chunked" ? "block" : "none";
  modeSelect.addEventListener("change", () => {
    chunkRow.style.display = modeSelect.value === "chunked" ? "block" : "none";
  });

  setupBrowseButton("set-gopro-browse", "set-gopro-dir", "Select GoPro SD Card Path");
  setupBrowseButton("set-videos-browse", "set-videos-dir", "Select Videos Root Folder");

  document.getElementById("set-save-btn").addEventListener("click", async () => {
    const newConfig = {
      goproDir: document.getElementById("set-gopro-dir").value,
      videosDir: document.getElementById("set-videos-dir").value,
      copyMode: document.getElementById("set-copy-mode").value,
      chunkSizeMB: parseInt(document.getElementById("set-chunk-size").value) || 4,
    };

    await window.goflow.setConfig(newConfig);
    const result = document.getElementById("set-result");
    result.textContent = "Settings saved!";
    result.className = "save-result success";
    setTimeout(() => { result.textContent = ""; }, 3000);
  });
}

// ── Init: load default view ──
switchView("copy");
