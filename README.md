# GoFlow

A GoPro video manager with both a **desktop app** (Electron) and **terminal CLI** for copying, merging, verifying, and extracting telemetry from GoPro footage.

## Features

- **Copy videos** from GoPro SD card with real-time progress, transfer speed (MB/s), and ETA
- **3 copy modes** — Fastest (kernel-level copyFileSync), Fast (async streams), Chunked (configurable buffer)
- **Merge videos** using ffmpeg concat (no re-encoding)
- **Corruption check** — quick (metadata) or full (frame-by-frame decode)
- **Auto-fix** corrupted files — automatically deletes and recopies corrupted files after copy (up to 3 retries)
- **Extract telemetry** — pull GPS, gyro, and accelerometer data as sidecar files
- **Copy history** — track what was copied, when, and where
- **Smart skip** — detects already-copied files by size comparison
- **Video thumbnails** — preview frames in the desktop app file selector
- **Cross-platform** — runs on Linux, Windows, and macOS

## Requirements

- [Node.js](https://nodejs.org/) (v18+)

ffmpeg/ffprobe are **bundled automatically** when using the desktop app. For CLI-only usage, install ffmpeg separately or run `npm install` to get the bundled binaries.

## Installation

### Desktop App

```bash
git clone https://github.com/bijay35/GoFlow.git
cd GoFlow
npm install
npm start
```

### Build Installers

```bash
# Linux (.AppImage + .deb)
npm run build:linux

# Windows (.exe)
npm run build:win

# macOS (.dmg)
npm run build:mac
```

Built packages are in the `dist/` folder.

### CLI Only

```bash
git clone https://github.com/bijay35/GoFlow.git
cd GoFlow
npm install
node gopro.js
```

Or install globally:

```bash
npm install -g .
goflow
```

## Configuration

On first run, you'll be prompted to set:
- **GoPro SD card path** — e.g. `/media/user/SD_CARD/DCIM/100GOPRO`
- **Videos root folder** — where copied/merged videos are stored
- **Copy mode** — Fastest, Fast, or Chunked
- **Chunk size** — buffer size in MB (only for Chunked mode)

Config is saved locally in `.goflow.json` (gitignored).

## Usage

### Desktop App

```bash
npm start
```

The app has a sidebar with all features: Copy, Merge, Copy + Merge, Check Files, Telemetry, History, and Settings. Use the native folder picker to select directories, check/uncheck files with thumbnails, and watch live progress bars.

### CLI

```bash
npm run cli
# or
node gopro.js
```

Select from the interactive menu:

| Feature | Description |
|---------|-------------|
| Copy videos | Copy selected videos with speed and ETA display |
| Merge videos | Merge multiple MP4 files into one using ffmpeg |
| Copy + Merge | Copy then merge in one flow |
| Check corruption | Verify file integrity (quick or full decode) |
| Extract telemetry | Extract GPS/gyro/accelerometer data as sidecar files |
| View history | See past copy operations |
| Settings | Update paths, copy mode, and chunk size |

## Project Structure

```
GoFlow/
  gopro.js          # CLI entry point
  main.js           # Electron main process
  preload.js        # Electron IPC bridge
  lib/              # Shared backend modules (used by both CLI and app)
    ffmpeg.js       # ffmpeg/ffprobe path resolution + availability check
    config.js       # Config read/write
    history.js      # Copy history
    scanner.js      # Directory scanning with ffprobe metadata
    copy.js         # 3 copy modes with progress callbacks
    merge.js        # Video merge with compatibility check
    corruption.js   # Quick and full integrity checks
    telemetry.js    # GoPro telemetry extraction
    thumbnail.js    # Video thumbnail generation
    format.js       # Size/duration formatting
  ui/               # Desktop app frontend
    index.html      # SPA shell
    style.css       # Dark theme
    app.js          # View router and logic
    components/     # Reusable UI components
```

## How It Works

1. Scans the GoPro SD card directory for MP4 files
2. Groups files by date and displays a summary (size, duration, orientation)
3. Lets you select files — interactive checkboxes (CLI) or visual grid with thumbnails (app)
4. Copies with per-file progress bars showing speed and ETA
5. Automatically verifies copied files for corruption, recopies if needed
6. Merges using `ffmpeg -c copy` (stream copy, no re-encoding) after checking codec compatibility
7. Logs all copy operations to a local history file

## ffmpeg Handling

GoFlow resolves ffmpeg/ffprobe in this order:
1. **Bundled binary** — packaged Electron app includes ffmpeg in `resources/bin/`
2. **npm package** — `ffmpeg-static` / `ffprobe-static` installed via `npm install`
3. **System PATH** — falls back to system-installed ffmpeg
4. **Not found** — shows a friendly error with platform-specific install instructions

## License

MIT
