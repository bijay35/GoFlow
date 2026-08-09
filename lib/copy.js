const fs = require("fs");
const path = require("path");
const { Worker } = require("worker_threads");
const { formatDuration, formatSize } = require("./format");
const { checkQuick } = require("./corruption");

const WORKER_SCRIPT = path.join(__dirname, "copy-worker.js");
const MAX_RECOPY_ATTEMPTS = 3;

function filterAlreadyCopied(filesToCopy, srcDir, destDir) {
  const skipped = [];
  const remaining = [];

  for (const file of filesToCopy) {
    const dst = path.join(destDir, file.name);
    if (fs.existsSync(dst)) {
      const dstStat = fs.statSync(dst);
      if (dstStat.size === file.sizeBytes) {
        skipped.push(file);
      } else {
        remaining.push(file);
      }
    } else {
      remaining.push(file);
    }
  }

  return { skipped, remaining };
}

function computeProgress(bytesRead, totalBytes, startTime) {
  const elapsed = (Date.now() - startTime) / 1000;
  const speed = elapsed > 0 ? bytesRead / elapsed : 0;
  const speedMBs = (speed / (1024 * 1024)).toFixed(1);
  const remaining = speed > 0 ? (totalBytes - bytesRead) / speed : 0;
  const pct = ((bytesRead / totalBytes) * 100).toFixed(1);
  return {
    bytesRead,
    totalBytes,
    pct: parseFloat(pct),
    speed: parseFloat(speedMBs),
    eta: formatDuration(remaining),
    elapsed,
  };
}

// ── Fastest: kernel-level copy in worker thread + polled progress ──
function copySingleFileFastest(file, srcDir, destDir, index, total, onProgress) {
  const src = path.join(srcDir, file.name);
  const dst = path.join(destDir, file.name);
  const startTime = Date.now();

  return new Promise((resolve) => {
    const worker = new Worker(WORKER_SCRIPT, { workerData: { src, dst } });

    const pollInterval = setInterval(() => {
      try {
        const dstStat = fs.statSync(dst);
        if (onProgress) {
          onProgress({ type: "progress", file: file.name, fileIndex: index, totalFiles: total, ...computeProgress(dstStat.size, file.sizeBytes, startTime) });
        }
      } catch {}
    }, 100);

    worker.on("message", (msg) => {
      clearInterval(pollInterval);
      if (msg.ok) {
        try {
          const stat = fs.statSync(src);
          fs.utimesSync(dst, stat.atime, stat.mtime);
        } catch {}
        const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
        const avgSpeed = (file.sizeBytes / (1024 * 1024) / (elapsed > 0 ? elapsed : 1)).toFixed(1);
        if (onProgress) {
          onProgress({ type: "file-complete", file: file.name, fileIndex: index, totalFiles: total, ok: true, elapsed, avgSpeed });
        }
        resolve(true);
      } else {
        if (onProgress) {
          onProgress({ type: "file-complete", file: file.name, fileIndex: index, totalFiles: total, ok: false, error: msg.error });
        }
        resolve(false);
      }
    });

    worker.on("error", (err) => {
      clearInterval(pollInterval);
      if (onProgress) {
        onProgress({ type: "file-complete", file: file.name, fileIndex: index, totalFiles: total, ok: false, error: err.message });
      }
      resolve(false);
    });
  });
}

// ── Fast: async streams with progress ──
function copySingleFileFast(file, srcDir, destDir, index, total, onProgress) {
  const src = path.join(srcDir, file.name);
  const dst = path.join(destDir, file.name);
  const startTime = Date.now();

  return new Promise((resolve) => {
    const readStream = fs.createReadStream(src, { highWaterMark: 16 * 1024 * 1024 });
    const writeStream = fs.createWriteStream(dst);
    let transferred = 0;

    readStream.on("data", (chunk) => {
      transferred += chunk.length;
      if (onProgress) {
        onProgress({ type: "progress", file: file.name, fileIndex: index, totalFiles: total, ...computeProgress(transferred, file.sizeBytes, startTime) });
      }
    });

    readStream.pipe(writeStream);

    writeStream.on("finish", () => {
      try {
        const stat = fs.statSync(src);
        fs.utimesSync(dst, stat.atime, stat.mtime);
      } catch {}
      const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
      const avgSpeed = (file.sizeBytes / (1024 * 1024) / (elapsed > 0 ? elapsed : 1)).toFixed(1);
      if (onProgress) {
        onProgress({ type: "file-complete", file: file.name, fileIndex: index, totalFiles: total, ok: true, elapsed, avgSpeed });
      }
      resolve(true);
    });

    const handleError = (err) => {
      if (onProgress) {
        onProgress({ type: "file-complete", file: file.name, fileIndex: index, totalFiles: total, ok: false, error: err.message });
      }
      resolve(false);
    };

    readStream.on("error", handleError);
    writeStream.on("error", handleError);
  });
}

// ── Chunked: synchronous read/write with progress ──
function copySingleFileChunked(file, srcDir, destDir, index, total, onProgress, chunkSize) {
  const src = path.join(srcDir, file.name);
  const dst = path.join(destDir, file.name);

  let srcFd, dstFd;
  try {
    srcFd = fs.openSync(src, "r");
    dstFd = fs.openSync(dst, "w");
  } catch (err) {
    if (onProgress) {
      onProgress({ type: "file-complete", file: file.name, fileIndex: index, totalFiles: total, ok: false, error: err.message });
    }
    return false;
  }

  const buf = Buffer.alloc(chunkSize);
  let fileRead = 0;
  const startTime = Date.now();

  try {
    while (true) {
      const bytesRead = fs.readSync(srcFd, buf, 0, chunkSize);
      if (bytesRead === 0) break;
      fs.writeSync(dstFd, buf, 0, bytesRead);
      fileRead += bytesRead;
      if (onProgress) {
        onProgress({ type: "progress", file: file.name, fileIndex: index, totalFiles: total, ...computeProgress(fileRead, file.sizeBytes, startTime) });
      }
    }

    fs.closeSync(srcFd);
    fs.closeSync(dstFd);

    const stat = fs.statSync(src);
    fs.utimesSync(dst, stat.atime, stat.mtime);

    const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
    const avgSpeed = (file.sizeBytes / (1024 * 1024) / (elapsed > 0 ? elapsed : 1)).toFixed(1);
    if (onProgress) {
      onProgress({ type: "file-complete", file: file.name, fileIndex: index, totalFiles: total, ok: true, elapsed, avgSpeed });
    }
    return true;
  } catch (err) {
    fs.closeSync(srcFd);
    fs.closeSync(dstFd);
    if (onProgress) {
      onProgress({ type: "file-complete", file: file.name, fileIndex: index, totalFiles: total, ok: false, error: err.message });
    }
    return false;
  }
}

async function copySingleFile(file, srcDir, destDir, index, total, onProgress, config) {
  const mode = config.copyMode || "fastest";
  switch (mode) {
    case "fastest":
      return await copySingleFileFastest(file, srcDir, destDir, index, total, onProgress);
    case "fast":
      return await copySingleFileFast(file, srcDir, destDir, index, total, onProgress);
    case "chunked":
      return copySingleFileChunked(file, srcDir, destDir, index, total, onProgress, (config.chunkSizeMB || 4) * 1024 * 1024);
    default:
      return await copySingleFileFastest(file, srcDir, destDir, index, total, onProgress);
  }
}

async function verifyCopiedFiles(copiedFiles, srcDir, destDir, onProgress, config) {
  let healthy = 0;
  let corruptedFiles = [];

  for (let i = 0; i < copiedFiles.length; i++) {
    const file = copiedFiles[i];
    const dstPath = path.join(destDir, file.name);

    if (onProgress) {
      onProgress({ type: "verify", file: file.name, fileIndex: i, totalFiles: copiedFiles.length, status: "checking" });
    }

    const result = checkQuick(dstPath);

    if (result.ok) {
      healthy++;
      if (onProgress) {
        onProgress({ type: "verify", file: file.name, fileIndex: i, totalFiles: copiedFiles.length, status: "ok" });
      }
    } else {
      corruptedFiles.push(file);
      if (onProgress) {
        onProgress({ type: "verify", file: file.name, fileIndex: i, totalFiles: copiedFiles.length, status: "corrupted" });
      }
    }
  }

  if (corruptedFiles.length === 0) {
    if (onProgress) {
      onProgress({ type: "verify-complete", healthy, corrupted: 0 });
    }
    return;
  }

  // Auto-recopy corrupted files
  for (let attempt = 1; attempt <= MAX_RECOPY_ATTEMPTS && corruptedFiles.length > 0; attempt++) {
    if (onProgress) {
      onProgress({ type: "verify-recopy", attempt, maxAttempts: MAX_RECOPY_ATTEMPTS, files: corruptedFiles.map((f) => f.name) });
    }

    for (const file of corruptedFiles) {
      const dstPath = path.join(destDir, file.name);
      try { fs.unlinkSync(dstPath); } catch {}
    }

    for (let i = 0; i < corruptedFiles.length; i++) {
      await copySingleFile(corruptedFiles[i], srcDir, destDir, i, corruptedFiles.length, onProgress, config);
    }

    const stillCorrupted = [];
    for (const file of corruptedFiles) {
      const dstPath = path.join(destDir, file.name);
      const result = checkQuick(dstPath);
      if (result.ok) {
        healthy++;
      } else {
        stillCorrupted.push(file);
      }
    }
    corruptedFiles = stillCorrupted;
  }

  if (onProgress) {
    onProgress({ type: "verify-complete", healthy, corrupted: corruptedFiles.length, failedFiles: corruptedFiles.map((f) => f.name) });
  }
}

async function copyWithProgress(filesToCopy, srcDir, destDir, onProgress, config) {
  fs.mkdirSync(destDir, { recursive: true });

  const totalSize = filesToCopy.reduce((s, f) => s + f.sizeBytes, 0);
  let copied = 0;
  let failed = 0;
  const successfullyCopied = [];

  for (let i = 0; i < filesToCopy.length; i++) {
    const ok = await copySingleFile(filesToCopy[i], srcDir, destDir, i, filesToCopy.length, onProgress, config);
    if (ok) {
      copied++;
      successfullyCopied.push(filesToCopy[i]);
    } else {
      failed++;
    }
  }

  if (onProgress) {
    onProgress({ type: "copy-complete", copied, failed, totalSize, destDir });
  }

  if (successfullyCopied.length > 0) {
    await verifyCopiedFiles(successfullyCopied, srcDir, destDir, onProgress, config);
  }

  return { copied, failed, destDir };
}

module.exports = { filterAlreadyCopied, copySingleFile, copyWithProgress, verifyCopiedFiles };
