const fs = require("fs");
const path = require("path");
const { execSync, spawn } = require("child_process");
const readline = require("readline");

// ── Config ──
const CONFIG_PATH = path.join(__dirname, ".goflow.json");

let GOPRO_DIR = "";
let VIDEOS_DIR = "";

function loadConfig() {
  if (fs.existsSync(CONFIG_PATH)) {
    const config = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf-8"));
    GOPRO_DIR = config.goproDir || "";
    VIDEOS_DIR = config.videosDir || "";
    return true;
  }
  return false;
}

function saveConfig() {
  fs.writeFileSync(CONFIG_PATH, JSON.stringify({ goproDir: GOPRO_DIR, videosDir: VIDEOS_DIR }, null, 2));
}

// ── Colors ──
const GREEN = "\x1b[32m";
const DIM = "\x1b[2m";
const BOLD = "\x1b[1m";
const CYAN = "\x1b[36m";
const YELLOW = "\x1b[33m";
const RESET = "\x1b[0m";
const CLEAR_LINE = "\x1b[2K\r";

// ── Helpers ──
function formatDuration(sec) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

function formatSize(mb) {
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`;
  return `${mb.toFixed(1)} MB`;
}

function getVideoInfo(filePath) {
  try {
    const out = execSync(
      `ffprobe -v quiet -select_streams v:0 -show_entries stream=width,height -show_entries format=duration -of csv=p=0 "${filePath}"`,
      { encoding: "utf-8" }
    ).trim();
    const lines = out.split("\n");
    const [w, h] = lines[0].split(",").map(Number);
    const durationSec = parseFloat(lines[1]);
    const orientation = w > h ? "Landscape" : h > w ? "Portrait" : "Square";
    return { orientation, durationSec };
  } catch {
    return { orientation: "Unknown", durationSec: 0 };
  }
}

// ── Scan files (lazy) ──
let allFiles = [];
let grouped = {};
let dates = [];
let scanned = false;

function scanSDCard() {
  if (scanned) return;
  console.log(`\n${CYAN}Scanning ${GOPRO_DIR}...${RESET}\n`);

  allFiles = fs.readdirSync(GOPRO_DIR).filter((f) => f.toLowerCase().endsWith(".mp4"));

  for (const file of allFiles) {
    const filePath = path.join(GOPRO_DIR, file);
    const stat = fs.statSync(filePath);
    const date = stat.mtime.toISOString().split("T")[0];
    const { orientation, durationSec } = getVideoInfo(filePath);

    if (!grouped[date]) grouped[date] = [];
    grouped[date].push({
      name: file,
      sizeMB: stat.size / (1024 * 1024),
      sizeBytes: stat.size,
      modified: stat.mtime.toLocaleTimeString(),
      orientation,
      durationSec,
    });
  }

  // Sort each group by filename ascending
  for (const date of Object.keys(grouped)) {
    grouped[date].sort((a, b) => a.name.localeCompare(b.name));
  }

  dates = Object.keys(grouped).sort().reverse();
  scanned = true;

  // Print summary
  for (const date of dates) {
    const files = grouped[date];
    console.log(`📅 ${BOLD}${date}${RESET} (${files.length} files)`);
    console.log(`${DIM}${"─".repeat(70)}${RESET}`);
    for (const f of files) {
      console.log(
        `  ${f.name.padEnd(20)} ${(f.sizeMB.toFixed(1) + " MB").padStart(10)}   ${formatDuration(f.durationSec).padStart(6)}   ${f.orientation.padEnd(10)} ${f.modified}`
      );
    }
    const totalSize = files.reduce((sum, f) => sum + f.sizeMB, 0);
    const totalDur = files.reduce((sum, f) => sum + f.durationSec, 0);
    console.log(`${DIM}${"─".repeat(70)}${RESET}`);
    console.log(`  ${"TOTAL".padEnd(20)} ${formatSize(totalSize).padStart(10)}   ${formatDuration(totalDur).padStart(6)}`);
    console.log();
  }
  console.log(`Total: ${allFiles.length} files across ${dates.length} dates\n`);
}

// ── Interactive UI helpers ──
function enableRawMode() {
  process.stdin.setRawMode(true);
  process.stdin.resume();
  process.stdin.setEncoding("utf-8");
}

function disableRawMode() {
  process.stdin.setRawMode(false);
  process.stdin.pause();
}

function hideCursor() {
  process.stdout.write("\x1b[?25l");
}

function showCursor() {
  process.stdout.write("\x1b[?25h");
}

function moveCursorUp(n) {
  if (n > 0) process.stdout.write(`\x1b[${n}A`);
}

function clearDown() {
  process.stdout.write("\x1b[J");
}

// ── Arrow-key selector (single choice) ──
function selectOne(title, options, labelFn) {
  return new Promise((resolve) => {
    let cursor = 0;

    function render() {
      moveCursorUp(options.length + 1);
      clearDown();
      console.log(`${BOLD}${title}${RESET} ${DIM}(↑↓ navigate, Enter select)${RESET}`);
      for (let i = 0; i < options.length; i++) {
        const pointer = i === cursor ? `${CYAN}❯${RESET}` : " ";
        const label = labelFn ? labelFn(options[i], i) : options[i];
        console.log(` ${pointer} ${i === cursor ? BOLD : ""}${label}${RESET}`);
      }
    }

    // Reserve space
    console.log(title);
    for (const _ of options) console.log();

    hideCursor();
    enableRawMode();
    render();

    process.stdin.on("data", function handler(key) {
      if (key === "\x1b[A" && cursor > 0) cursor--;
      else if (key === "\x1b[B" && cursor < options.length - 1) cursor++;
      else if (key === "\r" || key === "\n") {
        process.stdin.removeListener("data", handler);
        disableRawMode();
        showCursor();
        moveCursorUp(options.length + 1);
        clearDown();
        const label = labelFn ? labelFn(options[cursor], cursor) : options[cursor];
        console.log(`${BOLD}${title}${RESET} ${GREEN}${label}${RESET}\n`);
        return resolve(cursor);
      } else if (key === "\x03") {
        showCursor();
        disableRawMode();
        process.exit();
      }
      render();
    });
  });
}

// ── Checkbox selector (multi choice) ──
function selectMulti(title, items, labelFn, selected) {
  return new Promise((resolve) => {
    let cursor = 0;

    function render() {
      moveCursorUp(items.length + 2);
      clearDown();
      console.log(`${BOLD}${title}${RESET} ${DIM}(↑↓ navigate, Space toggle, A all, N none, Enter confirm)${RESET}`);
      for (let i = 0; i < items.length; i++) {
        const pointer = i === cursor ? `${CYAN}❯${RESET}` : " ";
        const check = selected[i] ? `${GREEN}✔${RESET}` : `${DIM}○${RESET}`;
        const label = labelFn(items[i], i);
        const style = selected[i] ? "" : DIM;
        console.log(` ${pointer} ${check} ${style}${label}${RESET}`);
      }
      const selCount = selected.filter(Boolean).length;
      const selSize = items.filter((_, i) => selected[i]).reduce((s, f) => s + f.sizeMB, 0);
      const selDur = items.filter((_, i) => selected[i]).reduce((s, f) => s + f.durationSec, 0);
      console.log(`${DIM}  Selected: ${selCount}/${items.length} files | ${formatSize(selSize)} | ${formatDuration(selDur)}${RESET}`);
    }

    // Reserve space
    console.log(title);
    for (const _ of items) console.log();
    console.log();

    hideCursor();
    enableRawMode();
    render();

    process.stdin.on("data", function handler(key) {
      if (key === "\x1b[A" && cursor > 0) cursor--;
      else if (key === "\x1b[B" && cursor < items.length - 1) cursor++;
      else if (key === " ") selected[cursor] = !selected[cursor];
      else if (key === "a" || key === "A") selected.fill(true);
      else if (key === "n" || key === "N") selected.fill(false);
      else if (key === "\r" || key === "\n") {
        process.stdin.removeListener("data", handler);
        disableRawMode();
        showCursor();
        moveCursorUp(items.length + 2);
        clearDown();
        const selCount = selected.filter(Boolean).length;
        console.log(`${BOLD}${title}${RESET} ${GREEN}${selCount} files selected${RESET}\n`);
        return resolve(selected);
      } else if (key === "\x03") {
        showCursor();
        disableRawMode();
        process.exit();
      }
      render();
    });
  });
}

// ── Text input ──
function askText(prompt, defaultVal) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const suffix = defaultVal ? ` ${DIM}(default: ${defaultVal})${RESET} ` : " ";
    rl.question(`${BOLD}${prompt}${RESET}${suffix}`, (answer) => {
      rl.close();
      resolve(answer.trim() || defaultVal || "");
    });
  });
}

// ── Compare and filter already copied files ──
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

// ── Copy a single file with progress ──
function copySingleFile(file, srcDir, destDir, index, total) {
  const src = path.join(srcDir, file.name);
  const dst = path.join(destDir, file.name);

  console.log(`  ${CYAN}[${index + 1}/${total}]${RESET} ${BOLD}${file.name}${RESET}  ${DIM}${formatSize(file.sizeBytes / (1024 * 1024))}${RESET}`);

  const srcFd = fs.openSync(src, "r");
  const dstFd = fs.openSync(dst, "w");
  const chunkSize = 4 * 1024 * 1024; // 4MB chunks
  const buf = Buffer.alloc(chunkSize);
  let fileRead = 0;

  try {
    while (true) {
      const bytesRead = fs.readSync(srcFd, buf, 0, chunkSize);
      if (bytesRead === 0) break;
      fs.writeSync(dstFd, buf, 0, bytesRead);
      fileRead += bytesRead;

      const filePct = ((fileRead / file.sizeBytes) * 100).toFixed(1);
      const barWidth = 40;
      const filled = Math.round((fileRead / file.sizeBytes) * barWidth);
      const bar = `${GREEN}${"█".repeat(filled)}${RESET}${DIM}${"░".repeat(barWidth - filled)}${RESET}`;

      process.stdout.write(
        `${CLEAR_LINE}  [${bar}] ${filePct}%  ${DIM}${formatSize(fileRead / (1024 * 1024))} / ${formatSize(file.sizeBytes / (1024 * 1024))}${RESET}`
      );
    }

    fs.closeSync(srcFd);
    fs.closeSync(dstFd);

    // Preserve modified time
    const stat = fs.statSync(src);
    fs.utimesSync(dst, stat.atime, stat.mtime);

    const barFull = `${GREEN}${"█".repeat(40)}${RESET}`;
    process.stdout.write(
      `${CLEAR_LINE}  [${barFull}] 100%  ${GREEN}✔ done${RESET}  ${formatSize(file.sizeBytes / (1024 * 1024))}\n`
    );
    console.log();
    return true;
  } catch (err) {
    fs.closeSync(srcFd);
    fs.closeSync(dstFd);

    const RED = "\x1b[31m";
    process.stdout.write(
      `${CLEAR_LINE}  ${RED}✘ FAILED${RESET}  ${file.name}  ${err.message}\n`
    );
    console.log();
    return false;
  }
}

// ── Pick existing sibling folder ──
async function pickExistingFolder() {
  const siblings = fs.readdirSync(VIDEOS_DIR)
    .filter((f) => fs.statSync(path.join(VIDEOS_DIR, f)).isDirectory())
    .sort();

  if (siblings.length === 0) {
    console.log(`${YELLOW}No folders found in ${VIDEOS_DIR}.${RESET}`);
    return null;
  }

  const folderIdx = await selectOne(
    "Select folder:",
    siblings,
    (name) => {
      const full = path.join(VIDEOS_DIR, name);
      const files = fs.readdirSync(full).filter((f) => f.toLowerCase().endsWith(".mp4"));
      return `${name}  ${DIM}(${files.length} mp4 files)${RESET}`;
    }
  );
  return path.join(VIDEOS_DIR, siblings[folderIdx]);
}

// ── Copy with progress ──
async function copyWithProgress(filesToCopy, srcDir, destDir) {
  fs.mkdirSync(destDir, { recursive: true });

  const totalSize = filesToCopy.reduce((s, f) => s + f.sizeBytes, 0);
  let copied = 0;
  let failed = 0;

  console.log(`\n${BOLD}Copying ${filesToCopy.length} files to ${destDir}${RESET}\n`);

  for (let i = 0; i < filesToCopy.length; i++) {
    const ok = copySingleFile(filesToCopy[i], srcDir, destDir, i, filesToCopy.length);
    if (ok) {
      copied++;
    } else {
      failed++;

      const RED = "\x1b[31m";
      console.log(`${RED}${BOLD}Copy failed at file ${i + 1}/${filesToCopy.length}${RESET}\n`);

      const actionIdx = await selectOne("What would you like to do?", [
        "Select existing folder to resume (compare & skip already copied)",
        "Retry this file",
        "Skip this file and continue",
        "Abort",
      ]);

      if (actionIdx === 0) {
        // Select existing folder, compare, copy remaining
        const resumeDir = await pickExistingFolder();
        if (!resumeDir) {
          console.log(`${YELLOW}No folder selected. Aborting.${RESET}`);
          return { copied, failed, destDir };
        }

        // Compare all remaining files (including the failed one)
        const remainingFiles = filesToCopy.slice(i);
        const { skipped, remaining } = filterAlreadyCopied(remainingFiles, srcDir, resumeDir);

        if (skipped.length > 0) {
          console.log(`\n${GREEN}✔ ${skipped.length} files already copied (matching size):${RESET}`);
          for (const f of skipped) {
            console.log(`  ${DIM}${f.name}  ${formatSize(f.sizeBytes / (1024 * 1024))}${RESET}`);
          }
          console.log();
        }

        if (remaining.length === 0) {
          console.log(`${GREEN}${BOLD}All remaining files already exist in ${resumeDir}!${RESET}\n`);
          return { copied: copied + skipped.length, failed: 0, destDir: resumeDir };
        }

        console.log(`${CYAN}${remaining.length} files still need to be copied:${RESET}`);
        for (const f of remaining) {
          console.log(`  ${f.name}  ${DIM}${formatSize(f.sizeBytes / (1024 * 1024))}${RESET}`);
        }
        console.log();

        // Copy remaining files to the resume dir
        for (let j = 0; j < remaining.length; j++) {
          const ok2 = copySingleFile(remaining[j], srcDir, resumeDir, copied + j, filesToCopy.length);
          if (ok2) copied++;
          else failed++;
        }

        console.log(`${DIM}${"─".repeat(60)}${RESET}`);
        console.log(`  ${GREEN}${BOLD}${copied} files copied${RESET}${failed > 0 ? `  ${YELLOW}${failed} failed${RESET}` : ""}  ${formatSize(totalSize / (1024 * 1024))}`);
        return { copied, failed, destDir: resumeDir };
      } else if (actionIdx === 1) {
        // Retry
        i--;
        failed--;
        continue;
      } else if (actionIdx === 2) {
        // Skip and continue
        continue;
      } else {
        // Abort
        console.log(`${YELLOW}Aborted.${RESET}`);
        return { copied, failed, destDir };
      }
    }
  }

  console.log(`${DIM}${"─".repeat(60)}${RESET}`);
  console.log(`  ${GREEN}${BOLD}All ${copied} files copied${RESET}  ${formatSize(totalSize / (1024 * 1024))}`);
  return { copied, failed, destDir };
}

// ── Check merge compatibility ──
function getStreamInfo(filePath) {
  try {
    const out = execSync(
      `ffprobe -v quiet -select_streams v:0 -show_entries stream=codec_name,width,height,r_frame_rate -of json "${filePath}"`,
      { encoding: "utf-8" }
    );
    const video = JSON.parse(out).streams[0];

    const audioOut = execSync(
      `ffprobe -v quiet -select_streams a:0 -show_entries stream=codec_name,sample_rate,channels -of json "${filePath}"`,
      { encoding: "utf-8" }
    );
    const audioStreams = JSON.parse(audioOut).streams;
    const audio = audioStreams.length > 0 ? audioStreams[0] : null;

    return { video, audio };
  } catch {
    return null;
  }
}

async function checkMergeCompatibility(filesToMerge, srcDir) {
  const RED = "\x1b[31m";
  console.log(`\n${BOLD}Checking merge compatibility...${RESET}\n`);

  const infos = [];
  for (const file of filesToMerge) {
    const filePath = path.join(srcDir, file.name);
    const info = getStreamInfo(filePath);
    if (!info) {
      console.log(`  ${RED}✘${RESET} ${file.name}  ${RED}could not read stream info${RESET}`);
      return false;
    }
    infos.push({ file, info });
  }

  // Compare all against first file
  const ref = infos[0].info;
  const refFps = ref.video.r_frame_rate;
  const mismatches = [];

  for (let i = 1; i < infos.length; i++) {
    const { file, info } = infos[i];
    const issues = [];

    if (info.video.codec_name !== ref.video.codec_name)
      issues.push(`codec: ${info.video.codec_name} vs ${ref.video.codec_name}`);
    if (info.video.width !== ref.video.width || info.video.height !== ref.video.height)
      issues.push(`resolution: ${info.video.width}x${info.video.height} vs ${ref.video.width}x${ref.video.height}`);
    if (info.video.r_frame_rate !== refFps)
      issues.push(`fps: ${info.video.r_frame_rate} vs ${refFps}`);
    if (ref.audio && info.audio) {
      if (info.audio.codec_name !== ref.audio.codec_name)
        issues.push(`audio codec: ${info.audio.codec_name} vs ${ref.audio.codec_name}`);
      if (info.audio.sample_rate !== ref.audio.sample_rate)
        issues.push(`sample rate: ${info.audio.sample_rate} vs ${ref.audio.sample_rate}`);
    }

    if (issues.length > 0) {
      mismatches.push({ file, issues });
    }
  }

  // Show reference format
  const fps = ref.video.r_frame_rate ? Math.round(eval(ref.video.r_frame_rate)) : "?";
  console.log(`  ${DIM}Reference: ${ref.video.codec_name} ${ref.video.width}x${ref.video.height} ${fps}fps${ref.audio ? ` / ${ref.audio.codec_name} ${ref.audio.sample_rate}Hz` : ""}${RESET}`);

  if (mismatches.length === 0) {
    console.log(`  ${GREEN}✔ All ${filesToMerge.length} files are compatible — no re-encoding needed${RESET}\n`);
    return true;
  }

  console.log(`\n  ${RED}${BOLD}✘ ${mismatches.length} file(s) have mismatched formats:${RESET}\n`);
  for (const { file, issues } of mismatches) {
    console.log(`  ${RED}✘${RESET} ${file.name}`);
    for (const issue of issues) {
      console.log(`    ${DIM}${issue}${RESET}`);
    }
  }
  console.log(`\n  ${YELLOW}Merging with -c copy will likely fail or produce a broken file.${RESET}`);
  console.log(`  ${YELLOW}Files need the same codec, resolution, fps, and audio format.${RESET}\n`);

  const actionIdx = await selectOne("What would you like to do?", [
    "Merge anyway (may produce errors)",
    "Cancel",
  ]);

  return actionIdx === 0;
}

// ── Merge videos with ffmpeg ──
function mergeVideos(filesToMerge, destDir, outputName) {
  return new Promise((resolve, reject) => {
    // Create input.txt
    const inputTxtPath = path.join(destDir, "input.txt");
    const inputContent = filesToMerge
      .map((f) => `file '${path.join(destDir, f.name)}'`)
      .join("\n");
    fs.writeFileSync(inputTxtPath, inputContent);

    console.log(`\n${DIM}Created ${inputTxtPath}${RESET}`);

    const outputPath = path.join(destDir, `${outputName}.mp4`);
    console.log(`\n${BOLD}Merging ${filesToMerge.length} videos into ${outputPath}${RESET}\n`);

    const totalDuration = filesToMerge.reduce((s, f) => s + f.durationSec, 0);

    const ffmpeg = spawn("ffmpeg", [
      "-f", "concat",
      "-safe", "0",
      "-i", inputTxtPath,
      "-c", "copy",
      "-y",
      outputPath,
    ], { stdio: ["pipe", "pipe", "pipe"] });

    let stderrBuf = "";

    ffmpeg.stderr.on("data", (data) => {
      stderrBuf += data.toString();

      // Parse time from ffmpeg output like "time=00:01:23.45"
      const timeMatch = stderrBuf.match(/time=(\d+):(\d+):(\d+\.\d+)/g);
      if (timeMatch) {
        const last = timeMatch[timeMatch.length - 1];
        const parts = last.match(/time=(\d+):(\d+):(\d+\.\d+)/);
        const currentSec = parseInt(parts[1]) * 3600 + parseInt(parts[2]) * 60 + parseFloat(parts[3]);
        const pct = Math.min((currentSec / totalDuration) * 100, 100).toFixed(1);
        const barWidth = 30;
        const filled = Math.round((currentSec / totalDuration) * barWidth);
        const bar = `${GREEN}${"█".repeat(Math.min(filled, barWidth))}${RESET}${DIM}${"░".repeat(Math.max(barWidth - filled, 0))}${RESET}`;
        process.stdout.write(
          `${CLEAR_LINE}  [${bar}] ${pct}%  ${DIM}${formatDuration(currentSec)} / ${formatDuration(totalDuration)}${RESET}`
        );
      }
    });

    ffmpeg.on("close", (code) => {
      if (code === 0) {
        const barFull = `${GREEN}${"█".repeat(30)}${RESET}`;
        process.stdout.write(
          `${CLEAR_LINE}  [${barFull}] 100%  ${GREEN}✔ Merge complete${RESET}  ${formatDuration(totalDuration)}\n`
        );

        const outStat = fs.statSync(outputPath);
        console.log(`\n${GREEN}${BOLD}Merged!${RESET} ${outputPath} (${formatSize(outStat.size / (1024 * 1024))})\n`);
        resolve(outputPath);
      } else {
        console.log(`\n${YELLOW}ffmpeg exited with code ${code}${RESET}`);
        reject(new Error(`ffmpeg exit code ${code}`));
      }
    });
  });
}

// ── Verify merged file ──
function verifyMergedFile(outputPath) {
  const RED = "\x1b[31m";
  console.log(`${BOLD}Verifying merged file...${RESET}\n`);

  // Quick corruption check
  const result = checkQuick(outputPath);

  if (!result.ok) {
    console.log(`  ${RED}✘ CORRUPTED${RESET}`);
    if (result.errors) {
      for (const line of result.errors.split("\n").slice(0, 5)) {
        console.log(`    ${DIM}${line}${RESET}`);
      }
    }
    console.log();
    return;
  }

  // Get full details
  try {
    const out = execSync(
      `ffprobe -v quiet -show_entries format=duration,size,bit_rate -show_entries stream=codec_name,width,height,r_frame_rate,bit_rate -of json "${outputPath}"`,
      { encoding: "utf-8" }
    );
    const info = JSON.parse(out);
    const format = info.format || {};
    const video = (info.streams || []).find((s) => s.codec_name && s.width);
    const audio = (info.streams || []).find((s) => s.codec_name && !s.width);

    const durationSec = parseFloat(format.duration || 0);
    const sizeBytes = parseInt(format.size || 0);
    const bitrate = parseInt(format.bit_rate || 0);

    console.log(`  ${GREEN}✔ File is healthy${RESET}\n`);
    console.log(`  ${BOLD}File details:${RESET}`);
    console.log(`${DIM}${"─".repeat(40)}${RESET}`);
    console.log(`  Duration     ${formatDuration(durationSec)}`);
    console.log(`  Size         ${formatSize(sizeBytes / (1024 * 1024))}`);
    console.log(`  Bitrate      ${(bitrate / 1000000).toFixed(1)} Mbps`);
    if (video) {
      const fps = video.r_frame_rate ? eval(video.r_frame_rate) : "?";
      console.log(`  Video        ${video.codec_name}  ${video.width}x${video.height}  ${Math.round(fps)}fps`);
    }
    if (audio) {
      console.log(`  Audio        ${audio.codec_name}`);
    }
    console.log();
  } catch {
    console.log(`  ${GREEN}✔ File is healthy${RESET}\n`);
  }
}

// ── Common: select date & videos ──
async function selectDateAndVideos() {
  scanSDCard();
  // Select date
  const dateIdx = await selectOne(
    "Select a date:",
    dates,
    (d) => {
      const files = grouped[d];
      const totalSize = files.reduce((s, f) => s + f.sizeMB, 0);
      const totalDur = files.reduce((s, f) => s + f.durationSec, 0);
      return `${d}  (${files.length} files, ${formatSize(totalSize)}, ${formatDuration(totalDur)})`;
    }
  );
  const selectedDate = dates[dateIdx];
  const dateFiles = grouped[selectedDate];

  // All or selective?
  const modeIdx = await selectOne("Select videos:", [
    "All videos",
    "Selective videos",
  ]);

  const selected = new Array(dateFiles.length).fill(modeIdx === 0);

  // Show checkbox list to toggle
  await selectMulti(
    `Videos from ${selectedDate}:`,
    dateFiles,
    (f) => `${f.name.padEnd(18)} ${(f.sizeMB.toFixed(1) + " MB").padStart(10)}  ${formatDuration(f.durationSec).padStart(6)}  ${f.orientation}`,
    selected
  );

  const selectedFiles = dateFiles.filter((_, i) => selected[i]).sort((a, b) => a.name.localeCompare(b.name));

  if (selectedFiles.length === 0) {
    console.log(`${YELLOW}No files selected. Exiting.${RESET}`);
    process.exit(0);
  }

  return { selectedDate, selectedFiles };
}

// ── Check corruption: quick (ffprobe) ──
function checkQuick(filePath) {
  try {
    execSync(
      `ffprobe -v error -select_streams v:0 -show_entries stream=codec_name,width,height,duration -show_entries format=duration,size -of csv=p=0 "${filePath}"`,
      { encoding: "utf-8", timeout: 30000 }
    );
    return { ok: true, errors: null };
  } catch (err) {
    return { ok: false, errors: (err.stderr || err.message).trim() };
  }
}

// ── Check corruption: full decode (ffmpeg -f null) ──
function checkFull(filePath, durationSec) {
  return new Promise((resolve) => {
    const errors = [];
    const ffmpeg = spawn("ffmpeg", [
      "-v", "error",
      "-i", filePath,
      "-f", "null",
      "-",
    ], { stdio: ["pipe", "pipe", "pipe"] });

    ffmpeg.stderr.on("data", (data) => {
      const lines = data.toString().trim().split("\n").filter(Boolean);
      errors.push(...lines);
    });

    ffmpeg.on("close", (code) => {
      resolve({
        ok: errors.length === 0 && code === 0,
        errors: errors.length > 0 ? errors.join("\n") : null,
      });
    });
  });
}

// ── Corruption check feature ──
async function runCorruptionCheck(filesToCheck, srcDir) {
  const RED = "\x1b[31m";

  const modeIdx = await selectOne("Check mode:", [
    "Quick check (metadata only — fast)",
    "Full check (decode all frames — slow but thorough)",
  ]);

  const isFullCheck = modeIdx === 1;
  const label = isFullCheck ? "Full" : "Quick";

  console.log(`\n${BOLD}${label} corruption check on ${filesToCheck.length} files${RESET}\n`);

  const corrupted = [];
  const healthy = [];

  for (let i = 0; i < filesToCheck.length; i++) {
    const file = filesToCheck[i];
    const filePath = path.join(srcDir, file.name);

    process.stdout.write(
      `${CLEAR_LINE}  ${DIM}[${i + 1}/${filesToCheck.length}]${RESET} ${file.name}  ${DIM}checking...${RESET}`
    );

    let result;
    if (isFullCheck) {
      result = await checkFull(filePath, file.durationSec);
    } else {
      result = checkQuick(filePath);
    }

    if (result.ok) {
      healthy.push(file);
      process.stdout.write(
        `${CLEAR_LINE}  ${GREEN}✔${RESET} ${file.name}  ${DIM}${formatSize(file.sizeMB)}  ${formatDuration(file.durationSec)}${RESET}\n`
      );
    } else {
      corrupted.push({ file, errors: result.errors });
      process.stdout.write(
        `${CLEAR_LINE}  ${RED}✘${RESET} ${BOLD}${file.name}${RESET}  ${RED}CORRUPTED${RESET}\n`
      );
      if (result.errors) {
        const errorLines = result.errors.split("\n").slice(0, 5);
        for (const line of errorLines) {
          console.log(`    ${DIM}${line}${RESET}`);
        }
        if (result.errors.split("\n").length > 5) {
          console.log(`    ${DIM}... and ${result.errors.split("\n").length - 5} more errors${RESET}`);
        }
      }
    }
  }

  // Summary
  console.log(`\n${DIM}${"─".repeat(60)}${RESET}`);
  console.log(`  ${GREEN}${BOLD}${healthy.length}${RESET} healthy    ${corrupted.length > 0 ? `${RED}${BOLD}${corrupted.length}${RESET} corrupted` : ""}`);

  if (corrupted.length > 0) {
    console.log(`\n${RED}${BOLD}Corrupted files:${RESET}`);
    for (const { file } of corrupted) {
      console.log(`  ${RED}✘${RESET} ${file.name}  ${formatSize(file.sizeMB)}`);
    }
  } else {
    console.log(`\n${GREEN}${BOLD}All files are healthy!${RESET}`);
  }
  console.log();

  return corrupted;
}

// ── Setup config ──
async function setupConfig() {
  console.log(`\n${BOLD}GoFlow Setup${RESET}\n`);

  const goproDir = await askText("GoPro SD card path (e.g. /media/vzk/018D-D424/DCIM/100GOPRO):", GOPRO_DIR);
  const videosDir = await askText("Videos root folder (for sibling folders):", VIDEOS_DIR);

  if (!goproDir || !videosDir) {
    console.log(`${YELLOW}Both paths are required.${RESET}`);
    process.exit(0);
  }

  GOPRO_DIR = goproDir;
  VIDEOS_DIR = videosDir;
  saveConfig();
  console.log(`\n${GREEN}✔ Config saved to ${CONFIG_PATH}${RESET}\n`);
}

// ── Main flow ──
async function main() {
  console.log(`\n${BOLD}${CYAN}GoFlow${RESET} ${DIM}— GoPro Video Manager${RESET}\n`);

  // Load or create config
  if (!loadConfig() || !GOPRO_DIR || !VIDEOS_DIR) {
    console.log(`${DIM}No config found. Let's set up your paths.${RESET}`);
    await setupConfig();
  } else {
    console.log(`${DIM}SD Card:  ${GOPRO_DIR}${RESET}`);
    console.log(`${DIM}Videos:   ${VIDEOS_DIR}${RESET}\n`);
  }

  // Step 1: Select feature
  const featureIdx = await selectOne("Select feature:", [
    "Copy videos",
    "Merge videos",
    "Copy + Merge videos",
    "Check corruption",
    "Settings",
  ]);

  if (featureIdx === 4) {
    await setupConfig();
    return main();
  }

  if (featureIdx === 3) {
    // Corruption check flow
    const sourceIdx = await selectOne("Check files from:", [
      "GoPro SD card",
      "Existing folder",
    ]);

    let checkDir;
    let filesToCheck;

    if (sourceIdx === 0) {
      // Select date & videos from GoPro
      const { selectedFiles } = await selectDateAndVideos();
      checkDir = GOPRO_DIR;
      filesToCheck = selectedFiles;
    } else {
      // Pick existing folder
      checkDir = await pickExistingFolder();
      if (!checkDir) {
        console.log(`${YELLOW}No folder selected. Exiting.${RESET}`);
        process.exit(0);
      }
      // Scan mp4 files in the folder
      const mp4s = fs.readdirSync(checkDir)
        .filter((f) => f.toLowerCase().endsWith(".mp4"))
        .sort();

      if (mp4s.length === 0) {
        console.log(`${YELLOW}No MP4 files found in ${checkDir}. Exiting.${RESET}`);
        process.exit(0);
      }

      console.log(`\n${CYAN}Found ${mp4s.length} MP4 files in ${checkDir}${RESET}\n`);

      filesToCheck = mp4s.map((name) => {
        const stat = fs.statSync(path.join(checkDir, name));
        const { orientation, durationSec } = getVideoInfo(path.join(checkDir, name));
        return {
          name,
          sizeMB: stat.size / (1024 * 1024),
          sizeBytes: stat.size,
          durationSec,
          orientation,
        };
      });
    }

    const corrupted = await runCorruptionCheck(filesToCheck, checkDir);

    // Offer to fix corrupted files if checking an existing folder (not the SD card itself)
    if (corrupted.length > 0 && sourceIdx === 1) {
      const RED = "\x1b[31m";
      const fixIdx = await selectOne("Fix corrupted files?", [
        "Yes — delete corrupted and recopy from GoPro SD card",
        "No — exit",
      ]);

      if (fixIdx === 0) {
        const corruptedFiles = corrupted.map((c) => c.file);

        // Delete corrupted files
        console.log(`\n${BOLD}Deleting ${corruptedFiles.length} corrupted files...${RESET}\n`);
        for (const file of corruptedFiles) {
          const filePath = path.join(checkDir, file.name);
          fs.unlinkSync(filePath);
          console.log(`  ${RED}✘${RESET} Deleted ${file.name}`);
        }

        // Find matching files on SD card to recopy
        const toRecopy = [];
        for (const file of corruptedFiles) {
          const srcPath = path.join(GOPRO_DIR, file.name);
          if (fs.existsSync(srcPath)) {
            const stat = fs.statSync(srcPath);
            const { orientation, durationSec } = getVideoInfo(srcPath);
            toRecopy.push({
              name: file.name,
              sizeMB: stat.size / (1024 * 1024),
              sizeBytes: stat.size,
              durationSec,
              orientation,
            });
          } else {
            console.log(`\n  ${YELLOW}⚠ ${file.name} not found on SD card — cannot recopy${RESET}`);
          }
        }

        if (toRecopy.length > 0) {
          toRecopy.sort((a, b) => a.name.localeCompare(b.name));
          const result = await copyWithProgress(toRecopy, GOPRO_DIR, checkDir);
          console.log(`\n${GREEN}${BOLD}Fixed!${RESET} ${result.copied} files recopied to ${checkDir}\n`);
        }
      }
    }

    return;
  }

  if (featureIdx === 1) {
    // ── Merge only — pick from sibling folders, no SD card scan ──
    const mergeDir = await pickExistingFolder();
    if (!mergeDir) {
      console.log(`${YELLOW}No folder selected. Exiting.${RESET}`);
      process.exit(0);
    }

    // Scan mp4 files in the folder
    const mp4s = fs.readdirSync(mergeDir)
      .filter((f) => f.toLowerCase().endsWith(".mp4"))
      .sort();

    if (mp4s.length === 0) {
      console.log(`${YELLOW}No MP4 files found in ${mergeDir}. Exiting.${RESET}`);
      process.exit(0);
    }

    console.log(`\n${CYAN}Found ${mp4s.length} MP4 files in ${mergeDir}${RESET}\n`);

    const folderFiles = mp4s.map((name) => {
      const filePath = path.join(mergeDir, name);
      const stat = fs.statSync(filePath);
      const { orientation, durationSec } = getVideoInfo(filePath);
      return {
        name,
        sizeMB: stat.size / (1024 * 1024),
        sizeBytes: stat.size,
        durationSec,
        orientation,
      };
    });

    // All or selective?
    const modeIdx = await selectOne("Select videos to merge:", [
      "All videos",
      "Selective videos",
    ]);

    const selected = new Array(folderFiles.length).fill(modeIdx === 0);

    await selectMulti(
      `Videos in ${path.basename(mergeDir)}:`,
      folderFiles,
      (f) => `${f.name.padEnd(18)} ${(f.sizeMB.toFixed(1) + " MB").padStart(10)}  ${formatDuration(f.durationSec).padStart(6)}  ${f.orientation}`,
      selected
    );

    const filesToMerge = folderFiles.filter((_, i) => selected[i]).sort((a, b) => a.name.localeCompare(b.name));

    if (filesToMerge.length === 0) {
      console.log(`${YELLOW}No files selected. Exiting.${RESET}`);
      process.exit(0);
    }

    const canMerge = await checkMergeCompatibility(filesToMerge, mergeDir);
    if (!canMerge) {
      console.log(`${YELLOW}Merge cancelled.${RESET}`);
      process.exit(0);
    }

    const defaultName = path.basename(mergeDir);
    const outputName = await askText("Enter output filename (without .mp4):", defaultName);

    const mergedPath = await mergeVideos(filesToMerge, mergeDir, outputName);
    verifyMergedFile(mergedPath);
    return;
  }

  // ── Copy or Copy + Merge — needs SD card ──
  const doCopy = true;
  const doMerge = featureIdx === 2;

  // Step 2: Select date & videos
  const { selectedDate, selectedFiles } = await selectDateAndVideos();

  // Step 3: New or existing folder?
  const folderModeIdx = await selectOne("Destination:", [
    "New folder",
    "Existing folder",
  ]);

  let destDir;
  if (folderModeIdx === 1) {
    destDir = await pickExistingFolder();
    if (!destDir) {
      console.log(`${YELLOW}No folder selected. Exiting.${RESET}`);
      process.exit(0);
    }
  } else {
    const folderName = await askText("Enter destination folder name:");
    if (!folderName) {
      console.log(`${YELLOW}No folder name given. Exiting.${RESET}`);
      process.exit(0);
    }
    destDir = path.join(VIDEOS_DIR, folderName);
  }

  console.log(`\n${DIM}Destination: ${destDir}${RESET}`);
  console.log(`${DIM}Files: ${selectedFiles.length} | Size: ${formatSize(selectedFiles.reduce((s, f) => s + f.sizeMB, 0))} | Duration: ${formatDuration(selectedFiles.reduce((s, f) => s + f.durationSec, 0))}${RESET}`);

  let finalDestDir = destDir;

  if (folderModeIdx === 1) {
    // Existing folder — compare and copy only remaining
    const { skipped, remaining } = filterAlreadyCopied(selectedFiles, GOPRO_DIR, destDir);

    if (skipped.length > 0) {
      console.log(`\n${GREEN}✔ ${skipped.length} files already copied (matching size):${RESET}`);
      for (const f of skipped) {
        console.log(`  ${DIM}${f.name}  ${formatSize(f.sizeBytes / (1024 * 1024))}${RESET}`);
      }
    }

    if (remaining.length === 0) {
      console.log(`\n${GREEN}${BOLD}All files already exist in ${destDir}!${RESET}\n`);
    } else {
      console.log(`\n${CYAN}${remaining.length} files still need to be copied:${RESET}`);
      for (const f of remaining) {
        console.log(`  ${f.name}  ${DIM}${formatSize(f.sizeBytes / (1024 * 1024))}${RESET}`);
      }

      const result = await copyWithProgress(remaining, GOPRO_DIR, destDir);
      finalDestDir = result.destDir;
      console.log(`\n${GREEN}${BOLD}Copy done!${RESET} ${result.copied} files copied, ${skipped.length} skipped\n`);
    }
  } else {
    // New folder — copy all
    const result = await copyWithProgress(selectedFiles, GOPRO_DIR, destDir);
    finalDestDir = result.destDir;
    console.log(`\n${GREEN}${BOLD}Copy done!${RESET} ${result.copied} files copied to ${finalDestDir}\n`);
  }

  if (doMerge) {
    const canMerge = await checkMergeCompatibility(selectedFiles, finalDestDir);
    if (!canMerge) {
      console.log(`${YELLOW}Merge cancelled.${RESET}`);
      process.exit(0);
    }

    const defaultName = path.basename(finalDestDir);
    const outputName = await askText("Enter output filename (without .mp4):", defaultName);
    const mergedPath = await mergeVideos(selectedFiles, finalDestDir, outputName);
    verifyMergedFile(mergedPath);
  }

  console.log();
}

main().catch((err) => {
  showCursor();
  console.error(err);
  process.exit(1);
});
