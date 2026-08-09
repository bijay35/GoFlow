# GoFlow

A terminal-based GoPro video manager for copying, merging, verifying, and extracting telemetry from GoPro footage.

## Features

- **Copy videos** from GoPro SD card with real-time progress, transfer speed (MB/s), and ETA
- **Merge videos** using ffmpeg concat (no re-encoding)
- **Corruption check** — quick (metadata) or full (frame-by-frame decode)
- **Auto-fix** corrupted files by recopying from SD card
- **Extract telemetry** — pull GPS, gyro, and accelerometer data as sidecar files
- **Copy history** — track what was copied, when, and where
- **Smart skip** — detects already-copied files by size comparison
- **Configurable chunk size** — tune copy buffer for faster transfers on SSDs
- Interactive TUI with arrow-key navigation and multi-select

## Requirements

- [Node.js](https://nodejs.org/) (v14+)
- [ffmpeg](https://ffmpeg.org/) and ffprobe installed and available in PATH

## Installation

### Option 1: Run directly

```bash
git clone https://github.com/bijay35/GoFlow.git
cd GoFlow
node gopro.js
```

### Option 2: Install globally

```bash
git clone https://github.com/bijay35/GoFlow.git
cd GoFlow
npm install -g .
goflow
```

After global install, run `goflow` from anywhere.

## Configuration

On first run, you'll be prompted to set:
- **GoPro SD card path** — e.g. `/media/user/SD_CARD/DCIM/100GOPRO`
- **Videos root folder** — where copied/merged videos are stored
- **Copy chunk size** — buffer size in MB (default 4MB, increase for SSDs)

Config is saved locally in `.goflow.json` (gitignored).

## Usage

```bash
goflow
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
| Settings | Update paths and chunk size |

## How It Works

1. Scans the GoPro SD card directory for MP4 files
2. Groups files by date and displays a summary (size, duration, orientation)
3. Lets you select dates and individual files via interactive checkboxes
4. Copies with per-file progress bars showing speed and ETA, handles failures with retry/resume
5. Merges using `ffmpeg -c copy` (stream copy, no re-encoding) after checking codec compatibility
6. Verifies merged output for corruption
7. Logs all copy operations to a local history file

## License

MIT
