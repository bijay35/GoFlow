# GoFlow

A terminal-based GoPro video manager for copying, merging, and verifying GoPro footage.

## Features

- **Copy videos** from GoPro SD card with progress tracking and resume support
- **Merge videos** using ffmpeg concat (no re-encoding)
- **Corruption check** — quick (metadata) or full (frame-by-frame decode)
- **Auto-fix** corrupted files by recopying from SD card
- **Smart skip** — detects already-copied files by size comparison
- Interactive TUI with arrow-key navigation and multi-select

## Requirements

- [Node.js](https://nodejs.org/) (v14+)
- [ffmpeg](https://ffmpeg.org/) and ffprobe installed and available in PATH

## Setup

```bash
git clone https://github.com/bijay35/GoFlow.git
cd GoFlow
node gopro.js
```

On first run, you'll be prompted to configure:
- **GoPro SD card path** — e.g. `/media/user/SD_CARD/DCIM/100GOPRO`
- **Videos root folder** — where copied/merged videos are stored

Config is saved locally in `.goflow.json` (gitignored).

## Usage

```bash
node gopro.js
```

Select from the interactive menu:

| Feature | Description |
|---------|-------------|
| Copy videos | Copy selected videos from SD card to a destination folder |
| Merge videos | Merge multiple MP4 files into one using ffmpeg |
| Copy + Merge | Copy then merge in one flow |
| Check corruption | Verify file integrity (quick or full decode) |
| Settings | Update SD card and video folder paths |

## How It Works

1. Scans the GoPro SD card directory for MP4 files
2. Groups files by date and displays a summary (size, duration, orientation)
3. Lets you select dates and individual files via interactive checkboxes
4. Copies with per-file progress bars and handles failures with retry/resume
5. Merges using `ffmpeg -c copy` (stream copy, no re-encoding) after checking codec compatibility
6. Verifies merged output for corruption

## License

MIT
