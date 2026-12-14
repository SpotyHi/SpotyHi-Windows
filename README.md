<div align="center">

<img src="web/app/public/icon-512.png" alt="SpotyHi" width="160" onerror="this.style.display='none'" />

# SpotyHi for Windows

**The SpotyHi desktop app for Windows, packaged as an NSIS installer (.exe)**

</div>

This repository holds the Windows desktop build of SpotyHi. It is the
Electron app in [`web/desktop`](web/desktop) wrapping the web player in
[`web/app`](web/app), with the browser extension's work built in. The same
`web/` workspace also builds the site and the extension.

## Build

Requirements: Node 22+ and pnpm (through corepack).

```bash
corepack pnpm --dir web install
corepack pnpm --filter @bitchord/desktop build:app
cd web/desktop
pnpm exec electron-builder --win --publish never
```

The installer lands in `web/desktop/release/`.

## CI

[`.github/workflows/desktop.yml`](.github/workflows/desktop.yml) builds the
Windows installer on `windows-latest` on every push that touches `web/`, and
attaches it to a GitHub release when one is published.

## Credit and license

SpotyHi is built on [BitChord](https://github.com/kushagrasinghx/BitChord)
by Kushagra Singh and contributors. Licensed under GPL-3.0 (see
[`LICENSE`](LICENSE)); not affiliated with YouTube or Google.
