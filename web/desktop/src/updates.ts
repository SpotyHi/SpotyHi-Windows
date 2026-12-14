import { app, ipcMain, shell } from 'electron';
import { spawn } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/**
 * Updates from GitHub Releases: the latest release of the SpotyHi-Windows
 * repository is checked against the running version, and the Windows
 * installer attached to it is downloaded and run when the user clicks
 * Update in Settings -> Desktop.
 */

const LATEST_RELEASE = 'https://api.github.com/repos/SpotyHi/SpotyHi-Windows/releases/latest';

export interface UpdateInfo {
  version: string;
  currentVersion: string;
  notes: string | null;
  /** The installer asset, kept out of the page. */
  url: string;
  name: string;
}

interface ReleaseAsset {
  name: string;
  browser_download_url: string;
}

interface Release {
  tag_name?: string;
  body?: string | null;
  assets?: ReleaseAsset[];
}

let cached: UpdateInfo | null = null;

/** Numeric comparison, so v0.0.10 is newer than v0.0.9. */
function isNewer(candidate: string, current: string): boolean {
  const parse = (value: string) =>
    value
      .replace(/^v/i, '')
      .split(/[.-]/)
      .map((part) => Number.parseInt(part, 10))
      .filter((part) => Number.isFinite(part));
  const a = parse(candidate);
  const b = parse(current);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    if (x !== y) return x > y;
  }
  return false;
}

export async function checkForUpdate(): Promise<UpdateInfo | null> {
  try {
    const response = await fetch(LATEST_RELEASE, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Spooty' },
    });
    if (!response.ok) return null;
    const release = (await response.json()) as Release;
    const version = String(release.tag_name ?? '').replace(/^v/, '');
    if (!version || !isNewer(version, app.getVersion())) return null;
    const assets = release.assets ?? [];
    const asset = assets.find((item) => /\.exe$/i.test(item.name)) ?? assets.find((item) => /\.msi$/i.test(item.name));
    if (!asset) return null;
    cached = {
      version,
      currentVersion: app.getVersion(),
      notes: release.body ?? null,
      url: asset.browser_download_url,
      name: asset.name,
    };
    return cached;
  } catch {
    return null;
  }
}

/** Downloads the installer and runs it; the app quits so it can replace it. */
export async function installUpdate(): Promise<boolean> {
  const update = cached ?? (await checkForUpdate());
  if (!update) return false;
  try {
    const response = await fetch(update.url, { redirect: 'follow' });
    if (!response.ok) return false;
    const bytes = Buffer.from(await response.arrayBuffer());
    const target = join(app.getPath('temp'), update.name);
    await writeFile(target, bytes);
    const child = spawn(target, [], { detached: true, stdio: 'ignore' });
    child.unref();
    setTimeout(() => app.quit(), 500);
    return true;
  } catch {
    return false;
  }
}

/** The IPC the preload exposes as window.spotyhiDesktop.updates. */
export function serveUpdates(
  getWindow: () => Electron.BrowserWindow | null,
  autoCheck: boolean,
): void {
  ipcMain.handle('spotyhi-updates:check', () => checkForUpdate());
  ipcMain.handle('spotyhi-updates:install', () => installUpdate());
  ipcMain.handle('spotyhi-updates:version', () => app.getVersion());

  // The startup check (when the setting is on) tells the page.
  if (!autoCheck) return;
  void checkForUpdate().then((update) => {
    const window = getWindow();
    if (update && window && !window.isDestroyed()) {
      window.webContents.send('spotyhi-updates:available', update);
    }
  });
}
