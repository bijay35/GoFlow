// Progress panel component — displays live progress bars for jobs

class ProgressPanel {
  constructor(containerEl) {
    this.container = containerEl;
    this.currentFileEl = null;
    this.overallEl = null;
    this.resultsEl = null;
    this.unsubscribe = null;
  }

  start(jobType) {
    this.container.style.display = "block";
    this.container.innerHTML = "";

    // Overall progress
    this.overallEl = document.createElement("div");
    this.overallEl.className = "progress-overall";
    this.overallEl.innerHTML = `
      <h3><span class="spinner"></span> ${jobType} in progress...</h3>
      <div class="progress-bar-track"><div class="progress-bar-fill" id="overall-bar"></div></div>
      <div class="progress-stats" id="overall-stats"></div>
    `;
    this.container.appendChild(this.overallEl);

    // Current file progress
    this.currentFileEl = document.createElement("div");
    this.currentFileEl.className = "progress-item";
    this.currentFileEl.style.display = "none";
    this.container.appendChild(this.currentFileEl);

    // Results log
    this.resultsEl = document.createElement("div");
    this.resultsEl.className = "progress-results";
    this.container.appendChild(this.resultsEl);

    // Listen for progress events
    this.unsubscribe = window.goflow.onProgress((data) => this.handleProgress(data));
  }

  stop() {
    if (this.unsubscribe) {
      this.unsubscribe();
      this.unsubscribe = null;
    }
  }

  handleProgress(data) {
    switch (data.type) {
      case "progress":
        this.showFileProgress(data);
        break;
      case "file-complete":
        this.showFileComplete(data);
        break;
      case "copy-complete":
        this.showCopyComplete(data);
        break;
      case "verify":
        this.showVerify(data);
        break;
      case "verify-complete":
        this.showVerifyComplete(data);
        break;
      case "verify-recopy":
        this.showVerifyRecopy(data);
        break;
      case "skipped":
        this.showSkipped(data);
        break;
      case "checking":
        this.showChecking(data);
        break;
      case "file-result":
        this.showFileResult(data);
        break;
      case "extracting":
        this.showExtracting(data);
        break;
      case "merge-starting":
        this.addLog("Merge starting...", "accent");
        break;
      case "complete":
        this.showComplete(data);
        break;
      case "job-done":
        this.showJobDone(data);
        break;
      case "error":
        this.showError(data);
        break;
    }
  }

  showFileProgress(data) {
    this.currentFileEl.style.display = "block";
    this.currentFileEl.innerHTML = `
      <div class="progress-item-header">
        <span class="progress-file-name">${data.file}</span>
        <span class="progress-stats">${data.pct}% | ${data.speed} MB/s | ETA ${data.eta}</span>
      </div>
      <div class="progress-bar-track">
        <div class="progress-bar-fill" style="width: ${data.pct}%"></div>
      </div>
    `;

    // Update overall
    if (data.totalFiles > 1) {
      const overallPct = ((data.fileIndex / data.totalFiles) * 100 + data.pct / data.totalFiles).toFixed(1);
      const overallBar = this.overallEl.querySelector("#overall-bar");
      const overallStats = this.overallEl.querySelector("#overall-stats");
      if (overallBar) overallBar.style.width = `${overallPct}%`;
      if (overallStats) overallStats.textContent = `File ${data.fileIndex + 1} of ${data.totalFiles}`;
    }
  }

  showFileComplete(data) {
    this.currentFileEl.style.display = "none";
    if (data.ok) {
      this.addLog(`${data.file} <span class="badge badge-ok">OK</span> ${data.elapsed}s @ ${data.avgSpeed} MB/s`, "success");
    } else if (data.ok === false) {
      this.addLog(`${data.file} <span class="badge badge-error">FAILED</span> ${data.error || ""}`, "error");
    } else {
      // Telemetry file-complete
      if (data.found) {
        this.addLog(`${data.file} <span class="badge badge-ok">${data.sidecarCount} sidecar(s)</span>`, "success");
      } else {
        this.addLog(`${data.file} <span class="badge badge-skip">no telemetry</span>`, "dim");
      }
    }
  }

  showCopyComplete(data) {
    this.addLog(`Copy complete: ${data.copied} copied, ${data.failed} failed`, data.failed > 0 ? "error" : "success");
  }

  showVerify(data) {
    if (data.status === "checking") {
      const overallStats = this.overallEl.querySelector("#overall-stats");
      if (overallStats) overallStats.textContent = `Verifying ${data.fileIndex + 1} of ${data.totalFiles}...`;
    } else if (data.status === "ok") {
      this.addLog(`${data.file} <span class="badge badge-ok">verified</span>`, "dim");
    } else if (data.status === "corrupted") {
      this.addLog(`${data.file} <span class="badge badge-error">CORRUPTED</span>`, "error");
    }
  }

  showVerifyComplete(data) {
    if (data.corrupted === 0) {
      this.addLog(`All ${data.healthy} files verified - no corruption`, "success");
    } else {
      this.addLog(`${data.healthy} healthy, ${data.corrupted} still corrupted`, "error");
    }
  }

  showVerifyRecopy(data) {
    this.addLog(`Recopy attempt ${data.attempt}/${data.maxAttempts} for ${data.files.length} file(s)`, "accent");
  }

  showSkipped(data) {
    this.addLog(`${data.count} files already exist (skipped)`, "dim");
  }

  showChecking(data) {
    const overallStats = this.overallEl.querySelector("#overall-stats");
    if (overallStats) overallStats.textContent = `Checking ${data.fileIndex + 1} of ${data.totalFiles}...`;
    const overallBar = this.overallEl.querySelector("#overall-bar");
    if (overallBar) overallBar.style.width = `${((data.fileIndex + 1) / data.totalFiles * 100).toFixed(1)}%`;
  }

  showFileResult(data) {
    if (data.ok) {
      this.addLog(`${data.file} <span class="badge badge-ok">healthy</span>`, "success");
    } else {
      this.addLog(`${data.file} <span class="badge badge-error">CORRUPTED</span>`, "error");
      if (data.errors) {
        const errLines = data.errors.split("\n").slice(0, 3).join("<br>");
        this.addLog(`<small style="color:var(--text-dim)">${errLines}</small>`, "dim");
      }
    }
  }

  showExtracting(data) {
    const overallStats = this.overallEl.querySelector("#overall-stats");
    if (overallStats) overallStats.textContent = `Extracting ${data.fileIndex + 1} of ${data.totalFiles}...`;
    const overallBar = this.overallEl.querySelector("#overall-bar");
    if (overallBar) overallBar.style.width = `${((data.fileIndex + 1) / data.totalFiles * 100).toFixed(1)}%`;
  }

  showComplete(data) {
    // Telemetry complete or merge complete
    if (data.extracted !== undefined) {
      this.finishOverall();
      this.addResult(`Telemetry extraction complete: ${data.extracted} with data, ${data.noData} without`);
    }
    if (data.outputPath) {
      this.finishOverall();
      this.addResult(`Merge complete: ${data.outputPath}`);
    }
  }

  showJobDone(data) {
    this.finishOverall();
    if (data.verify) {
      // Merge job done
      const v = data.verify;
      let html = `<h3>${v.ok ? "Merge Successful" : "Merge Complete (verification failed)"}</h3>`;
      if (v.details) {
        html += `<p>Duration: ${v.details.duration} | Size: ${v.details.sizeFormatted} | Bitrate: ${v.details.bitrateMbps} Mbps</p>`;
        if (v.details.video) html += `<p>Video: ${v.details.video.codec} ${v.details.video.width}x${v.details.video.height} ${v.details.video.fps}fps</p>`;
        if (v.details.audio) html += `<p>Audio: ${v.details.audio.codec}</p>`;
      }
      this.addResult(html);
    } else if (data.healthy !== undefined) {
      // Corruption check done
      let html = `<h3>Check Complete</h3><p class="success">${data.healthy} healthy</p>`;
      if (data.corrupted > 0) {
        html += `<p class="error">${data.corrupted} corrupted</p>`;
        for (const c of data.corruptedFiles) {
          html += `<p class="error">${c.file.name}</p>`;
        }
      }
      this.addResult(html);
    } else if (data.extracted !== undefined) {
      // Telemetry done
      this.addResult(`<h3>Extraction Complete</h3><p>${data.extracted} files with telemetry, ${data.noData} without</p>`);
    } else if (data.copied !== undefined) {
      // Copy done
      let html = `<h3>Copy Complete</h3><p class="success">${data.copied} files copied</p>`;
      if (data.failed > 0) html += `<p class="error">${data.failed} failed</p>`;
      if (data.skipped > 0) html += `<p>${data.skipped} skipped (already exist)</p>`;
      this.addResult(html);
    }
  }

  showError(data) {
    this.finishOverall();
    this.addResult(`<h3 class="error">Error</h3><p class="error">${data.error}</p>`);
  }

  finishOverall() {
    if (this.overallEl) {
      const bar = this.overallEl.querySelector("#overall-bar");
      if (bar) {
        bar.style.width = "100%";
        bar.classList.add("done");
      }
      const h3 = this.overallEl.querySelector("h3");
      if (h3) h3.innerHTML = "Complete";
    }
  }

  addLog(html, cls) {
    const p = document.createElement("p");
    p.innerHTML = html;
    p.style.fontSize = "13px";
    p.style.padding = "4px 0";
    if (cls === "success") p.style.color = "var(--green)";
    else if (cls === "error") p.style.color = "var(--red)";
    else if (cls === "accent") p.style.color = "var(--accent)";
    else if (cls === "dim") p.style.color = "var(--text-dim)";
    this.resultsEl.appendChild(p);
    this.resultsEl.scrollTop = this.resultsEl.scrollHeight;
  }

  addResult(html) {
    const div = document.createElement("div");
    div.className = "job-result";
    div.innerHTML = html;
    this.container.appendChild(div);
  }
}
