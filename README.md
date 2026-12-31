# ⛳️ Swingstr

[![CI](https://github.com/mpbozentka/Swingstr/actions/workflows/ci.yml/badge.svg)](https://github.com/mpbozentka/Swingstr/actions/workflows/ci.yml)
[![Latest release](https://img.shields.io/github/v/release/mpbozentka/Swingstr?label=release)](https://github.com/mpbozentka/Swingstr/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Live demo](https://img.shields.io/badge/demo-swingstr.vercel.app-7c3aed)](https://swingstr.vercel.app)

Swingstr is a golf swing video-review app for instructors: compare swings, control playback, draw annotations, mark P1–P10 checkpoints, trim selections, and export images or clips.

**Live website:** [swingstr.vercel.app](https://swingstr.vercel.app) · **Mac app:** [download the latest release](https://github.com/mpbozentka/Swingstr/releases/latest)

![Two tour pro swings compared side by side in the Swingstr desktop app](docs/images/split-screen.jpg)

<details>
<summary>More screenshots</summary>

![The swing sequence export, showing eight evenly spaced frames from two swings stacked in a comparison grid (animated demo clip)](docs/images/swing-sequence-export.png)

</details>


The normal website is deployed from this repository's `main` branch to the Vercel project `swingstr`. It uses temporary video sources for analysis and user-initiated downloads. Student profiles and saved-video library access are available only in the Electron desktop app; the website cannot save videos or video links to a library. Existing device library data is preserved.

This release is for manual video review. Automatic body tracking, skeletons, 3D avatars, and biomechanical measurements are not part of the normal website. Experimental biomechanics work is separate and is not included in this release.

## 🚀 Key Features

### 🎥 Pro Video Analysis
- **Split-Screen Comparison** — compare two swings side-by-side (Student vs. Pro).
- **Synchronized Playback** — link videos and play, pause, and scrub together. A drift-correction loop keeps them tempo-locked during play (no manual re-syncing every few seconds).
- **Sync Points** — set a per-video reference frame (e.g. impact) and the linked playback offsets the right video to keep the two events aligned.
- **Precision Control** — step exactly one frame at a time (the scrubber shows time and frame number), variable playback speed (0.25x–2.0x), and independent zooming/panning per screen.
- **Mirror View** — press **M** to flip the active pane left/right, so a left-hander can be compared with a right-hander. Drawings stay attached to the body and exports match the screen; the video file is never changed.
- **Global Scrubber** — full-width timeline for navigation that doesn't obscure the video.

### ✏️ Telestration Suite
- Lines, Vertical Lines, Angles (3-click), Circles, Boxes, and Freehand drawing.
- **Privacy Blur** — dedicated "Eye Off" tool to blur faces or sensitive details before sharing.
- Bright **ROYGBIV** stroke presets (red default), a custom color picker, and adjustable thickness via pop-up menus.
- **Emoji stamps** — ✅, ❌, 👍, 👎, 🎯, and ⭐. Choose Drawing tools → Emoji, then click or tap the video. Drag a stamp's center to move it or its corners to resize it; stamps are included in annotated exports.
- Editing and comparison setup controls are hidden by default behind **Show editing tools**. Drawing and playback controls remain available. The floating drawing-scope/settings bar is not overlaid on the video.
- **Selection & Edit** — click any shape to select; drag handles to reshape; click empty space to deselect.

### 🔗 Video Sources
- Upload or drag in a local video, or stream from Google Drive (optional sign-in).
- **Desktop app:** paste a YouTube or X (Twitter) post link and Swingstr downloads it with `yt-dlp` into the library, reusing the clip if the same link is pasted again.

### 🗂️ Student Library (desktop only)
- Profile management — create, edit, delete student profiles.
- **Persistent Video Locker** — native desktop storage under `~/Documents/Swingstr Library`, with saved videos that can be reopened from a student’s page. The website hides the student library and disables saving.
- Auto-saving Coach's Notes (debounced).
- Each saved swing keeps its checkpoints, drawings and notes.

### 🎯 Swing Sequence Export
- Generate a 5/8/10-frame strip (single video) or grid (both videos compared).
- Use evenly-spaced frames or your set markers as the source.
- Annotations are mapped through the letterbox so they land on the right pixel even when the video aspect ratio differs from the cell.

### 📸 Screenshot Export
- Save the paused frame straight from the video, with or without drawings and without playback controls.
- Match the video or choose 9:16, 4:5, 1:1 or 16:9 with fit or fill framing, an optional title, and PNG or JPEG output.

### 💻 Modern Tech Stack
- **Framework:** React 19 + Vite
- **Styling:** Tailwind CSS (dark mode optimized)
- **Icons:** Lucide React
- **Desktop:** Electron with a native filesystem library; browser video/library writes are disabled on the website

## 🛠️ Getting Started

### Download the Mac app

Grab `Swingstr-<version>-mac.dmg` from the [latest release](https://github.com/mpbozentka/Swingstr/releases/latest), open it, and drag Swingstr into Applications. It runs on Apple silicon and Intel Macs.

The app isn't notarized by Apple yet, so the first time you open it macOS will say it can't verify the developer. Right-click (or Control-click) Swingstr in Applications, choose **Open**, then choose **Open** again. On recent macOS versions you may instead need **System Settings → Privacy & Security → Open Anyway**. You only need to do this once.

To run from source instead, follow the steps below.

### Prerequisites
- Node.js 22.12+ (Node.js 24 is used by the production deployment)
- npm

### Installation
```bash
git clone https://github.com/mpbozentka/Swingstr.git
cd Swingstr
npm ci
npm run dev
```

Open http://localhost:5173.

To review a swing on the website, choose **Upload File** or drag a compatible video onto a pane. Use single or split screen, select a drawing tool, and use the bottom playback controls. Open **Show editing tools** for segment selection and comparison alignment. Use **Export swing sequence or video clip** to download the result. Supported video codecs and recording formats depend on the browser.

### Optional: Swing chat (desktop app)

A chat panel beside the video that can look at the swing on screen, answer
questions, and run Swingstr's own controls: scrub, mark checkpoints, draw,
compare and export. It's off by default and never part of the website.

It runs your own installed copy of [Claude Code](https://code.claude.com/docs),
using the account you signed in to there. Swingstr doesn't ask for or store a
key or sign-in, and usage counts toward that account's limits.

1. Install Claude Code, run `claude` once in Terminal and sign in.
2. Quit Swingstr, then add `"swingChat": true` to
   `~/Library/Application Support/Swingstr/settings.json` (create the file as
   `{ "swingChat": true }` if it doesn't exist).
3. Open Swingstr and choose **Swing chat** at the top right.

Claude can use Swingstr's named commands only: no shell, file or web access.
Saving to the library, opening a file or link, and anything that would clear
drawings waits for you to choose **Allow**. Conversations aren't kept after
Swingstr closes.

### Optional: Google Drive

Basic local-file analysis needs no account or keys. To open videos from your own Google Drive:

1. In the [Google Cloud console](https://console.cloud.google.com/), create a project and enable the **Google Drive API**.
2. Under **APIs & Services → Credentials**, create an **OAuth client ID** of type *Web application*.
3. Add `http://localhost:5173` (and your own deployed URL, if any) to **Authorized JavaScript origins**.
4. Copy `.env.example` to `.env` and set `VITE_GOOGLE_CLIENT_ID` to your client ID, then restart `npm run dev`.

The Drive button stays hidden until a client ID is set. `.env` is gitignored; never commit credentials or private clips.

### Optional: YouTube and X links (desktop app)

Pasting a YouTube or X link in the desktop app needs [`yt-dlp`](https://github.com/yt-dlp/yt-dlp) and `ffmpeg` installed, for example with Homebrew on macOS: `brew install yt-dlp ffmpeg`.

For the desktop app, build the renderer and launch Electron:

```bash
npm run desktop:build
```

`desktop:build` builds `dist/` and opens Electron. To make a packaged `.dmg` installer on a Mac, run `npm run desktop:dist` (output in `release/`). `npm run desktop` opens Electron using the existing build. On macOS, `scripts/install-desktop-app.sh` creates a clickable `Swingstr.app` on your Desktop that launches this checkout. The desktop app is developed and tested on macOS.

### Scripts
- `npm run dev` — start the dev server
- `npm run build` — production build to `dist/`
- `npm run preview` — preview the production build
- `npm run lint` — ESLint + react-hooks rules
- `npm test` — protocol, drawing, export-plan, seek, and storage regression checks
- `npm run desktop` — open Electron using the existing renderer build
- `npm run desktop:build` — build the renderer and open Electron
- `npm run desktop:dist` — build a macOS `.dmg` installer into `release/`

## 🎮 Controls & Shortcuts

| Action | Shortcut |
| --- | --- |
| Play / Pause | Space |
| Step forward / backward one frame | → / ← |
| Mirror the active pane | M |
| Set checkpoint at current time | Hold P + 1..0 (1 = P1/Address … 0 = P10/Finish) |
| Jump to checkpoint | 1..0 |
| Previous / next checkpoint | P + ← / →, or < / > |
| Zoom in/out (active screen) | + / − buttons in header |
| Pan | Move tool + click & drag |
| Sync videos | "Linked" button |
| Set sync point | L / R crosshair buttons |

## 📂 Project Structure

```
Swingstr/
├── public/              # Logo, favicon and app icons
├── src/
│   ├── App.jsx          # Top-level state, keyboard shortcuts and routing
│   ├── components/      # Analyzer layout, panes, video canvas, timeline,
│   │                    # library, export, screenshot and dialog components
│   ├── hooks/           # Video sources, markers, frame rate, Google Drive,
│   │                    # swing workflow and desktop control bridge
│   ├── utils/           # Storage, drawing/hit-testing, export planning,
│   │                    # decoded-frame helpers and URL validation
│   └── constants/       # P1–P10 checkpoint definitions
├── electron/            # Desktop app (main process, preload, exports, yt-dlp)
├── mcp/                 # Local MCP server for agent control of the desktop app
├── scripts/             # Desktop install helper
├── tests/               # Node regression tests (`npm test`)
└── index.html, vite.config.js, tailwind.config.js, package.json
```

## 🔒 Privacy

Swingstr is built so student data never leaves the coach's device unless the coach exports or shares it, or turns on the optional swing chat.

- The website analyzes videos in the browser. Nothing is uploaded to a Swingstr server, and the website does not save videos or student records.
- The desktop app keeps student profiles, notes and saved swings in `~/Documents/Swingstr Library` on your own computer.
- The optional swing chat sends what Claude looks at to Anthropic under your own account: video frames, drawings, and any student names, swing labels and notes it reads. Email addresses and phone numbers in the profile fields are left out. The chat is off unless you turn it on.
- Google Drive access is optional and uses your own OAuth client ID from `.env`, which is never committed.
- This repository contains no student videos, names or records. `.gitignore` and `.vercelignore` exclude video files, `students.json` and the local library, so please keep it that way in pull requests.

## Production deployment

The normal site's Vercel project is `swingstr`, linked to `mpbozentka/Swingstr` on GitHub. Production uses `main`, runs `npm run build`, and serves `dist/` at [swingstr.vercel.app](https://swingstr.vercel.app). Verify the deployment's commit and Ready status after pushing; do not deploy the separate experimental branch or a checkout containing its uncommitted changes.

Run `npm test` and `npm run build` before a release, and review lint results. Keep `.vercelignore` protections for saved video files, `students.json`, and the local library. Do not upload source footage or student records to GitHub or Vercel, and do not erase an existing device library during deployment.

## Local MCP control

The desktop app exposes its existing controls through a private Unix socket
at `~/Library/Application Support/Swingstr/control/bridge.sock`. The socket
accepts only validated, named commands, is restricted to the current Mac user,
and starts/stops with Swingstr. It does not open a network control port. The
public website has no command listener or library access.

After `npm install` and `npm run build`, open the desktop app. Register the
stdio MCP server using absolute paths to your Node executable and this repo:

```sh
codex mcp add swingstr -- /absolute/path/to/node /absolute/path/to/Swingstr/mcp/server.mjs
claude mcp add --scope user swingstr -- /absolute/path/to/node /absolute/path/to/Swingstr/mcp/server.mjs
```

Reload Codex's MCP connections, or restart Codex if the tools do not appear.
Swingstr must be running when a tool is called. The connection uses the
standard [Codex MCP configuration](https://developers.openai.com/codex/mcp).

Available tools: `get_state`, `get_frame`, `get_frames` (contact sheet of up to
24 moments), `list_swings`, `open_swing`, `save_annotations`, `load_annotations`,
`save_template`, `list_templates`, `apply_template`,
`load_video`, `save_swing`, `create_student`, `update_student`, `get_student`,
`playback`, `select_tool`, `set_style`, `configure_view`, `draw_shape`, and
`update_shape`. `list_swings` returns IDs, student names and clip labels;
`get_student` returns one profile with contact details and coaching notes.
Opening by ID currently supports local saved files; remote/Drive videos can
still be opened through the app.

`load_video` takes an absolute local file path (mp4, m4v, mov, webm, up to
4 GB) or an http(s)/YouTube URL. The main process reads local files, so movie
bytes never cross the control socket. `save_swing` saves a pane's video to an
existing student (`studentId`) or a new one (`newStudentName`) in the desktop
Swingstr Library, the same as the Save dialog. `create_student` and
`update_student` edit profiles. No library delete or arbitrary code execution
tool is exposed. Explicit exports save new files outside the library;
remove_drawing removes one temporary annotation.

Drawings use normalized video coordinates: top left is `{x: 0, y: 0}` and
bottom right is `{x: 1, y: 1}`. `get_frame` returns a native-resolution JPEG
with drawings and its timestamp. For example:

```json
{"type":"line","points":[{"x":0.61,"y":0.61},{"x":0.61,"y":0.92}]}
```

Line, vertical line, circle and box use two points; a circle uses center and
radius endpoint. Angles use vertex, first arm endpoint, second arm endpoint.
Frame stepping uses `frames / fps` seconds (30 fps by default), matching the
app's time-based stepping rather than promising decoded frame indexing.
Playback honors the app's active pane, linking and trim controls. Drawings
pause their selected pane and remain temporary source-relative analysis overlays. MCP commands can request decoded-frame scope when supported, explicit ranges, or throughout-source visibility. Opening a
saved swing restores its saved checkpoints, drawings and notes.

Run `npm test` for protocol, validation, coordinate mapping, drawing, export-plan, seek and storage regressions. The protocol test connects a real MCP client
over stdio to an isolated socket; it never reads or edits the saved library.

## Short clips and comparison exports

Mark each swing independently using the P menu or P + digit. Linking playback
never copies or replaces the other swing's markers. Jump both requires that
position in both sources, including when using linked marker navigation.
Previous/next in linked or aligned mode visits common checkpoints only.

The segment bar chooses literal source seconds or position references, with
0–2 seconds of optional padding. Apply it separately to each pane. Existing
In/Out controls use the same selection state. Checkpoint selections follow
marker edits; deleting a referenced marker leaves an unresolved selection and
blocks export until repaired. Clear selection restores the full timeline.

Align playback at a marked position inside both selections, normally P7.
The common clock preserves equal speed and holds the shorter boundaries,
labeling those frames Held. Drawing, seeking and changing speed pause that
clock. Jump both can navigate outside a selection.

The website's drawings default to throughout-source visibility. The removed
floating scope/settings bar is not part of the video UI. Desktop MCP commands
can apply decoded-frame, time-range, checkpoint-range, or throughout-source
visibility and change an annotation's angle-label setting. Shapes stay attached
to the source through layout changes, letterboxing, resizing, zoom and export
framing. New angles have no numeric label. Bright ROYGBIV presets and custom
colors are available. Decoded-frame scope requires decoded identity; keyboard
frame stepping itself remains a time estimate.

Export > Video uses the current per-pane selections (full source if cleared).
Choose source, portrait/square/landscape canvas, speed, 1/3/5 encoded passes,
clean or annotated output, start/checkpoint/end holds, optional title/labels,
and contain/crop framing. Crop values are normalized source fractions. The
recipe preview shows resolved bounds, anchor times, actual output dimensions,
expected duration, format and silent audio. It does not enable player looping.

Recording uses separate media elements and redraws eligible annotations, so
editor time, rate, play state, view, zoom and overlays remain intact. Keep the
window visible during real-time recording. Output is 30 fps and silent;
MediaRecorder is not a frame-perfect offline encoder. A source decode timeout,
source replacement, excessive drift or failed artifact check fails the job.
Use slow motion for high-frame-rate footage and inspect important frame-only
drawings in the saved file.

Desktop recording saves a new file in Movies/Swingstr Exports. Save / Download
can also choose a destination with the native dialog. Collisions get a new
filename; checkout and student-library destinations are rejected. Website
recording creates a temporary Blob and downloads only on the user's Save /
Download action. It does not persist videos or video links into browser
library storage. Recordings and source footage remain excluded from Git and
Vercel uploads.

Additional MCP tools:

- `set_marker`, `remove_marker`, `seek_position`: explicit side and human
  P positions 1–10; `seek_position` accepts left/right/both.
- `set_segment`, `clear_segment`: source times or human P positions, with
  optional before/after padding. Current state includes resolved bounds/errors.
- `configure_comparison`: independent or aligned with anchorPosition.
- `remove_drawing`: one stable ID. draw_shape/update_shape accept visibility
  and showAngleLabel; update_shape accepts ID or the existing index.
- `start_export`: source, preset, speed, repeats, annotations, optional holds,
  title, paneLabels, per-pane framing, and destination exports/dialog.
- `get_export_status`, `cancel_export`: session job ID. Start responds promptly;
  status includes progress and verified dimensions/duration/format/saved path.

Only one export job is active at a time across UI and MCP. Movie bytes never
travel through the private control socket. A renderer reload discards unfinished
jobs; querying an old ID returns an interrupted/unknown-session error. Refresh
MCP tool discovery after restarting the updated desktop app.

Example: mark each source's P5–P8, seek_position P6 both, add scoped drawings,
set both segments P5→P8, configure_comparison aligned at P7, then start_export
both/portrait/0.5/3/annotated. Poll get_export_status and return the saved path.
Exports never publish automatically.

## 🔮 Possible future work (not shipped)

- Voiceover recording (screen + microphone) for remote video lessons.
- Pinch-to-zoom on touch.
- Undo/Redo for shapes.

## Sharing one library across Macs

The desktop app keeps its library in `~/Documents/Swingstr Library` by default.
To share it between Macs, put it in a synced folder:

1. Install Google Drive for desktop (or turn on iCloud Drive) on each Mac.
2. On the Mac with the library you want to keep, open Student Library and
   click **Share across Macs…**, then pick a folder in Google Drive (for
   example `My Drive`). Swingstr copies the library there as
   `Swingstr Library`. The old folder in Documents is left as it was.
3. Once it has synced, do the same on the other Mac and pick that
   `Swingstr Library` folder. Swingstr joins it instead of copying.

Student edits from the other Mac appear within a few seconds. If both Macs
save at the same moment, the second one loads the newer library and asks you
to redo the change rather than overwriting it.

### Phone Inbox

Clips placed in `Swingstr Library/Inbox` show up in the Student Library's
Phone Inbox, newest first, and Swingstr shows a notice when one arrives.
On iPhone: Share a video, choose **Drive**, and save it to the Inbox folder
(or **Save to Files** for iCloud Drive). Saving an Inbox clip to a student
files it under that student and moves the Inbox copy to the Trash.

## License

Swingstr is open source under the [MIT License](LICENSE). You're free to use, change and share it, including for your own coaching business; keep the copyright notice with any copies.

Built with 💜 by a Golf Pro & Bitcoin Maxi.
