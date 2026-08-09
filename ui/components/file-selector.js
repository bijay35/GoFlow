// File selector component — renders file grid with thumbnails and checkboxes

class FileSelector {
  constructor(gridEl, summaryEl, srcDir) {
    this.gridEl = gridEl;
    this.summaryEl = summaryEl;
    this.srcDir = srcDir;
    this.files = [];
    this.selected = new Set();
  }

  setFiles(grouped, dates) {
    this.files = [];
    this.gridEl.innerHTML = "";

    for (const date of dates) {
      const group = document.createElement("div");
      group.className = "date-group";

      const header = document.createElement("div");
      header.className = "date-header";
      const filesForDate = grouped[date];
      const totalSize = filesForDate.reduce((s, f) => s + f.sizeMB, 0);
      header.textContent = `${date} (${filesForDate.length} files, ${formatSizeMB(totalSize)})`;
      group.appendChild(header);

      for (const file of filesForDate) {
        this.files.push(file);
        const row = this.createFileRow(file);
        group.appendChild(row);
      }

      this.gridEl.appendChild(group);
    }

    this.updateSummary();
  }

  createFileRow(file) {
    const row = document.createElement("div");
    row.className = "file-row";
    row.dataset.name = file.name;

    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = false;
    cb.addEventListener("change", () => {
      if (cb.checked) {
        this.selected.add(file.name);
        row.classList.add("selected");
      } else {
        this.selected.delete(file.name);
        row.classList.remove("selected");
      }
      this.updateSummary();
    });

    const thumbEl = document.createElement("div");
    thumbEl.className = "file-thumb-placeholder";
    thumbEl.textContent = "...";

    // Load thumbnail async
    const filePath = this.srcDir + "/" + file.name;
    window.goflow.getThumbnail(filePath).then((base64) => {
      if (base64) {
        const img = document.createElement("img");
        img.className = "file-thumb";
        img.src = base64;
        thumbEl.replaceWith(img);
      } else {
        thumbEl.textContent = "No preview";
      }
    });

    const nameEl = document.createElement("span");
    nameEl.className = "file-name";
    nameEl.textContent = file.name;

    const metaEl = document.createElement("div");
    metaEl.className = "file-meta";
    metaEl.innerHTML = `
      <span>${formatSizeMB(file.sizeMB)}</span>
      <span>${formatDur(file.durationSec)}</span>
      <span>${file.orientation}</span>
      ${file.width ? `<span>${file.width}x${file.height}</span>` : ""}
    `;

    row.appendChild(cb);
    row.appendChild(thumbEl);
    row.appendChild(nameEl);
    row.appendChild(metaEl);

    row.addEventListener("click", (e) => {
      if (e.target === cb) return;
      cb.checked = !cb.checked;
      cb.dispatchEvent(new Event("change"));
    });

    return row;
  }

  selectAll() {
    this.files.forEach((f) => this.selected.add(f.name));
    this.gridEl.querySelectorAll("input[type=checkbox]").forEach((cb) => {
      cb.checked = true;
      cb.closest(".file-row").classList.add("selected");
    });
    this.updateSummary();
  }

  selectNone() {
    this.selected.clear();
    this.gridEl.querySelectorAll("input[type=checkbox]").forEach((cb) => {
      cb.checked = false;
      cb.closest(".file-row").classList.remove("selected");
    });
    this.updateSummary();
  }

  getSelectedFiles() {
    return this.files.filter((f) => this.selected.has(f.name));
  }

  updateSummary() {
    const sel = this.getSelectedFiles();
    const totalSize = sel.reduce((s, f) => s + f.sizeMB, 0);
    const totalDur = sel.reduce((s, f) => s + f.durationSec, 0);
    this.summaryEl.textContent = `${sel.length} selected | ${formatSizeMB(totalSize)} | ${formatDur(totalDur)}`;
  }
}

function formatSizeMB(mb) {
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`;
  return `${mb.toFixed(1)} MB`;
}

function formatDur(sec) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}
