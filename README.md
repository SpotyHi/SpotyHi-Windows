<div align="center">

<img src="web/app/public/icon-512.png" alt="SpotyHi" width="160" onerror="this.style.display='none'" />

# SpotyHi for Windows

**The SpotyHi desktop app for Windows - a Rust/Tauri shell around the SpotyHi web player, shipped as an NSIS installer (.exe) and an MSI**

</div>

This repository holds the Windows desktop build of SpotyHi: the site in
[`web/app`](web/app), the extension library in [`web/extension`](web/extension)
and the desktop shell in [`web/desktop`](web/desktop) - the Rust/Tauri app in
[`web/desktop/src-tauri`](web/desktop/src-tauri) alongside the original Electron
main process kept until the Tauri build reaches parity (see
[`PORTING.md`](web/desktop/src-tauri/PORTING.md)).

## Download

<!-- latest-release:start -->
**Latest Windows release:** [SpotyHi for Windows v1.10.0](https://github.com/SpotyHi/SpotyHi-Windows/releases/tag/v1.10.0) (2026-12-14)

- [`SpotyHi_1.10.0_x64-setup.exe`](https://github.com/SpotyHi/SpotyHi-Windows/releases/download/v1.10.0/SpotyHi_1.10.0_x64-setup.exe) - NSIS installer
- [`SpotyHi_1.10.0_x64_en-US.msi`](https://github.com/SpotyHi/SpotyHi-Windows/releases/download/v1.10.0/SpotyHi_1.10.0_x64_en-US.msi) - MSI installer
<!-- latest-release:end -->

This block is rewritten by CI on every release, so the links above always point
at the newest `.exe` and `.msi`.

## Build

Requirements: Node 22+, pnpm (through corepack), Rust stable and the Visual
Studio C++ build tools (the MSVC linker).

```bash
corepack pnpm --dir web install
# the site into web/desktop/renderer/
corepack pnpm --filter @bitchord/desktop build:app
# the Rust app and the .exe/.msi installers
cd web/desktop
pnpm exec tauri build
```

The installers land in
`web/desktop/src-tauri/target/release/bundle/{nsis,msi}/`.

The Electron build is still available until parity:
`pnpm exec electron-builder --win --publish never` (output in `web/desktop/release/`).

## CI

- [`.github/workflows/tauri.yml`](.github/workflows/tauri.yml) - builds and tests
  the Rust shell on `windows-latest`, uploads the `.exe` and `.msi`, attaches
  them to a published release, and then rewrites the Download block above.
- [`.github/workflows/desktop.yml`](.github/workflows/desktop.yml) - the
  Electron build, kept until the Tauri build reaches parity.

## Credit and license

SpotyHi is built on [BitChord](https://github.com/kushagrasinghx/BitChord)
by Kushagra Singh and contributors. Licensed under GPL-3.0 (see
[`LICENSE`](LICENSE)); not affiliated with YouTube or Google.
