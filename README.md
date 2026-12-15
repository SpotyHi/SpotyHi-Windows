<div align="center">

<img src="web/desktop/build/icon.svg" alt="Spooty" width="96" />

# Spooty

**The SpotyHi desktop music player for Windows**

</div>

Spooty is the Windows desktop app by SpotyHi. It is the music player UI
(`web/app`) with the extension bridge's work built in (`web/extension`,
`web/shared`), running as an Electron desktop app (`web/desktop`) with a system
tray, taskbar media controls, downloads, a mini player and in-app sign-in
windows for YouTube Music, Spotify and Discord.

## Layout

| Folder | What it is |
|---|---|
| `web/desktop` | The Electron main process: windows, tray, thumbar, stores, downloads, sign-in |
| `web/app` | The React player UI |
| `web/extension` | The background logic the desktop app runs in-process |
| `web/shared` | The bridge protocol between the UI and the background logic |

## Build

Requirements: Node 22+ and pnpm (through corepack).

```bash
corepack pnpm --dir web install
corepack pnpm --filter @spotyhi/desktop build:app
cd web/desktop
pnpm exec electron-builder --win --publish never
```

The installer lands in `web/desktop/release/`. The CI build is in
[`.github/workflows/desktop.yml`](.github/workflows/desktop.yml).

## License

GPL-3.0, see [`LICENSE`](LICENSE).
