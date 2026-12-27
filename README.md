# FrameParley

**Private video review for small creative teams.** Draw on a cut, discuss the exact moment, then compare the revision and record each reviewer’s decision.

[Download the server](https://github.com/cobalt-otter/frameparley/releases/tag/v0.1.0) · [简体中文](README.zh-CN.md) · [Try the Orbit demo](https://cobalt-otter.github.io/frameparley/) · [Watch the quick tour](https://cobalt-otter.github.io/frameparley/tour/) · [Operations](docs/operations.md) · [Source](https://github.com/cobalt-otter/frameparley)

[![FrameParley showing a highlighted revenue tooltip, timecoded discussion and a filmstrip of the Orbit walkthrough](docs/studio.png)](https://cobalt-otter.github.io/frameparley/)

FrameParley 0.1.0 runs as one Go binary. The player, styles, icons and client code are built in. Feedback lives in a local bbolt database and video bytes live beside it. There are no accounts to provision, analytics, external services, runtime CDNs or automatic URL imports.

## Start a screening

With a portable archive, extract it and run the included executable. To build from this repository, use Go 1.26 or newer. Release checks use Go 1.27.5.

```sh
go build -mod=readonly -trimpath -o frameparley .
./frameparley -data ./data
```

On Windows, build with `-o frameparley.exe` and run `.\frameparley.exe -data .\data`. Node is only needed for development and the static demo build.

1. Open **[http://127.0.0.1:8787](http://127.0.0.1:8787)** on the same computer. Use the exact address printed by the process.
2. Enter a room name, your display name and the contents of `data/create.key`. The server generates this file at startup. Keep it with the operator.
3. **Save the owner link privately.** It appears once. The creation key cannot recover it. Import a browser-playable MP4 or WebM, such as [the synthetic Orbit clip](demo/orbit.webm).
4. Select **Invite**. Give each person a distinct display name and send their private link yourself. For a local trial, use a separate browser profile. Loopback links only work on this computer.
5. Use the version button to import another cut and **Compare** to select a muted reference. Open **Review** for decisions or **Export** for Markdown and CSV.

By default, uploads are limited to 1,024 MiB each. Use `-max-mib` to change this. Keep the data directory on local storage and use one running instance. See [deployment and recovery](docs/operations.md) before connecting other computers.

## Review a cut

| Task | How it works |
| --- | --- |
| Mark the picture | Choose a pin, arrow, box or ellipse. Draw inside the picture and post a note to save. Coordinates scale with the image, including when letterboxed. |
| Mark a range | Use **Range**, or press **I** and **O** to capture the start and end. Edit times as `mm:ss.sss`. A point drawing stays visible for 380 ms. |
| Work through changes | Click a timeline marker or feedback timecode. Search notes and names, filter by status, reply, edit your own posts, resolve or reopen. **N** jumps to the next open thread. |
| Check a revision | The active cut stays on the left. The right side seeks to matching elapsed time and holds at its end. Decoding may lag. There is no frame lock, edit alignment or audio sync between cuts. |
| Hand off | Each reviewer can approve, request changes or clear their own decision on each cut. Export includes all threads in that cut, including resolved notes, replies, decisions and normalized drawings. |

Press **?** for shortcuts. **Space** toggles playback, **← / →** step 100 ms and **Shift** changes the step to one second. **1–5** select tools. A keyboard user can move the drawing cursor with arrows and press **Enter** to place a pin or set each corner. **Ctrl / ⌘ + Enter** posts a note or reply. Timing uses the browser media clock. Frame-accurate editing and transcoding are outside this release.

## Trust and storage

| Access | Read, play and export | Comment, resolve and decide | Import, invite and revoke |
| --- | :---: | :---: | :---: |
| Owner | Yes | Yes | Yes |
| Reviewer | Yes | Yes | — |
| View only | Yes | — | — |

A link is a reusable bearer credential for **every current and future cut in one room**. Its holder acts as the named person. Use a trusted team and private channels. The owner can revoke guest links. Previously viewed, buffered or exported content cannot be recalled. Anyone with playback access can copy media.

Use a browser with **Web Locks** enabled. FrameParley uses them to order sign-ins and sign-outs for the same room across tabs. The tested Chromium setup supports this on the printed HTTP loopback address. Use HTTPS for network access. If locking is unavailable, FrameParley explains why and stops before creating a room, accepting a link or signing out.

The browser exchanges a URL fragment for a room-scoped HttpOnly cookie lasting 30 days. Each browser profile uses one identity per room. Opening another person’s link changes that identity across tabs. An older tab cannot sign the new identity out. If a link is rejected, reopen a valid private link. The failed invitation won’t open a different saved session.

Live updates preserve drafts and range edits and refresh an open **Review** panel. Each hosted download checks the selected cut with the server. If the check fails, no file is created. Wait for reconnection and try again. If a post is interrupted, check whether it appeared before resending it. Submitted edits persist across restarts. Refresh restores the cut and playhead in the same tab when session storage is available. Unsent drafts stay in memory, so post them before reloading.

For network use, put a dedicated HTTPS origin and a private access boundary in front of the loopback process. This release has no public signup, automatic email, encryption at rest or per-team storage quotas. Stop the service before backing up or clearing the **entire** data directory. [Operations](docs/operations.md) covers proxy headers, limits, link handling, restore and removal.

## Local-only Orbit demo

The [demo](https://cobalt-otter.github.io/frameparley/) shows fictional feedback on a 12-second [Frameglint clip](demo/SOURCE.md). Both sample versions use the same footage. The timing study is shown in grayscale. Import a different practice cut for an actual side-by-side comparison.

Feedback and imports stay in this browser’s IndexedDB. Tabs on the same origin share this storage. Changes appear on the next local edit, export or reload. If another tab resets the demo, reload before continuing. There is no live collaboration or backend. Use non-sensitive samples only, especially on shared web origins. Select **Local demo → Reset demo** to remove changes. After the service worker caches the demo, it can reload offline in supported browsers.

```sh
npm run demo
python3 -m http.server 8080 --bind 127.0.0.1 --directory dist/frameparley
```

Open [http://127.0.0.1:8080/](http://127.0.0.1:8080/). The generated contents of `dist/frameparley/` also work under the GitHub Pages project path `/frameparley/`. Only that generated directory belongs on a static host.

## Verify and contribute

```sh
go mod verify
go vet ./...
go test -race ./...
go build -o frameparley .
npm ci --ignore-scripts
npm run check
npm run demo
npx --no-install playwright install chromium
npm test
```

The browser suite starts a real temporary server and isolated owner, reviewer and viewer sessions. It also exercises touch input and offline demo reloads. See [Contributing](CONTRIBUTING.md), [Release checks](docs/release.md) and [third-party notices](THIRD_PARTY.md).

[MIT](LICENSE) © 2026 cobalt-otter
