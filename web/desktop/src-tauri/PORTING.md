# Porting the desktop shell to Rust (Tauri)

The Electron main process (`web/desktop/src/*.ts`) is being replaced by a
Rust/Tauri shell in [`src-tauri/`](.). The site (`web/app`) and the extension
library (`web/extension/lib`) are JavaScript and stay as they are - the web
UI is still a webview, and the bridge logic is shared with the browser
extension.

## What maps to what

| Electron (TypeScript) | Rust |
|---|---|
| `main.ts` - app setup, IPC handlers, window behaviour | `src/lib.rs`, `src/commands.rs` |
| `appPaths.ts` - Music/BitChord folders | `src/paths.rs` |
| `storage.ts` - `browser.storage.local` file store | `src/store.rs` (`FileStorage`) |
| `configStore.ts` - config/settings.json | `src/playback.rs` (`ConfigStore`) |
| `playbackStore.ts` - config/playback.json | `src/playback.rs` (`PlaybackStore`, same validation) |
| `downloads.ts` - save/reveal downloaded tracks | `src/downloads.rs` |
| `windows.ts` - sign-in windows, in-app hosts | `src/windows.rs` |
| `tray.ts` - tray icon, close-to-tray settings | `src/tray.rs`, `src/state.rs` |
| `memory.ts` - trim the working set while hidden | `src/memory.rs` |
| `thumbar.ts` - taskbar hover controls | `src/thumbar/` (glyph math always built; Win32 glue behind the `win32-thumbar` feature) |
| `preload.ts` - `window.bitchordDesktop`, bridge relay | `tauri/bridge-shim.js` (injected initialization script) |
| `dnr.ts` - header rule engine over `webRequest` | **not ported** (Tauri has no equivalent hook) |
| `addons.ts` / `browserShim.ts` - extension shims | **not ported** |

## Current status

- The shell (windows, tray, stores, downloads, settings, window controls,
  fullscreen state) is ported.
- The **bridge worker** - YouTube auth, Spotify, Discord, lyrics, addons,
  request-header rules - still runs in the Electron main process. The Tauri
  shim answers bridge requests with `unsupported` until that worker is bundled
  for the webview (`window.__SPOTYHI_BRIDGE__` is the hook for it).
- The Electron implementation is kept in `web/desktop/src/` as the working
  build until the Tauri build reaches parity.

## Verification

`cargo check` could not run on the conversion machine: Rust is installed but
the MSVC linker (Visual Studio C++ workload) is not, so nothing could be
linked. To verify:

```powershell
# once, if missing:
#   winget install Microsoft.VisualStudio.2022.BuildTools --override "--add Microsoft.VisualStudio.Workload.VCTools"
cd web/desktop/src-tauri
cargo check
cargo check --features win32-thumbar   # the Win32 taskbar code
```

The frontend side needs `pnpm install` and `pnpm --filter @bitchord/desktop build:app`
to put the site into `web/desktop/renderer/`, which `tauri.conf.json` serves.
