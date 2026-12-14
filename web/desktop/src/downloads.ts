import { shell } from 'electron';
import { existsSync } from 'node:fs';
import { readdir, stat, unlink, writeFile } from 'node:fs/promises';
import { extname, join, normalize, relative, sep } from 'node:path';
import { ensureAppFolders } from './appPaths';

/**
 * Downloads land in the app's own folder (Music/Spooty/downloads). The page
 * sends a name and the bytes; the name is cleaned here, never trusted as a path,
 * and only files inside that folder can be revealed.
 */
const MAX_BYTES = 1024 * 1024 * 1024;
const AUDIO_EXTENSIONS = new Set(['.flac', '.m4a', '.mp3', '.opus', '.ogg', '.webm', '.wav', '.aac', '.alac', '.mp4']);

function downloadsDir(): string {
  return join(ensureAppFolders(), 'downloads');
}

/** "AC/DC: Back in Black?" → "AC-DC- Back in Black", trimmed of what Windows refuses. */
function cleanName(name: string): string {
  const cleaned = name
    .replace(/[\u0000-\u001f<>:"/\|?*]+/g, '-')
    .replace(/[. ]+$/g, '')
    .trim()
    .slice(0, 150);
  return /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(cleaned) || !cleaned ? 'Track' : cleaned;
}

/** Writes [bytes] as [name].[extension] (numbered when taken) and returns the full path, or null if refused. */
export async function saveDownload(name: unknown, extension: unknown, bytes: unknown): Promise<string | null> {
  if (typeof name !== 'string' || typeof extension !== 'string' || !(bytes instanceof Uint8Array)) return null;
  const ext = `.${extension.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
  if (!AUDIO_EXTENSIONS.has(ext) || bytes.byteLength === 0 || bytes.byteLength > MAX_BYTES) return null;
  const dir = downloadsDir();
  const base = cleanName(name);
  let path = join(dir, base + ext);
  for (let n = 2; existsSync(path); n++) path = join(dir, `${base} (${n})${ext}`);
  await writeFile(path, bytes);
  return path;
}

/** Shows [path] in the file manager, if it's a download; otherwise opens the downloads folder. */
export function revealDownload(path: unknown): boolean {
  const dir = downloadsDir();
  if (typeof path === 'string') {
    const target = normalize(path);
    const rel = relative(dir, target);
    if (rel && !rel.startsWith('..') && !rel.includes(`..${sep}`) && AUDIO_EXTENSIONS.has(extname(target).toLowerCase()) && existsSync(target)) {
      shell.showItemInFolder(target);
      return true;
    }
  }
  void shell.openPath(dir);
  return false;
}

export interface DownloadedListing {
  name: string;
  size: number;
  /** File-modified time, in milliseconds. */
  mtime: number;
  path: string;
}

/** Deletes one saved song; only files inside the downloads folder go. */
export async function removeDownload(path: unknown): Promise<boolean> {
  if (typeof path !== 'string') return false;
  const dir = downloadsDir();
  const target = normalize(path);
  const rel = relative(dir, target);
  if (!rel || rel.startsWith('..') || rel.includes(`..${sep}`) || !AUDIO_EXTENSIONS.has(extname(target).toLowerCase())) return false;
  try {
    await unlink(target);
    return true;
  } catch {
    return false;
  }
}

/** Every saved song in the downloads folder, newest first (the Downloads page lists these). */
export async function listDownloads(): Promise<DownloadedListing[]> {
  const dir = downloadsDir();
  let names: string[];
  try {
    names = await readdir(dir);
  } catch {
    return [];
  }
  const listed = await Promise.all(
    names.map(async (name): Promise<DownloadedListing | null> => {
      const path = join(dir, name);
      try {
        const info = await stat(path);
        if (!info.isFile() || !AUDIO_EXTENSIONS.has(extname(name).toLowerCase())) return null;
        return { name: name.replace(extname(name), ''), size: info.size, mtime: info.mtimeMs, path };
      } catch {
        return null;
      }
    }),
  );
  return listed.filter((entry): entry is DownloadedListing => entry !== null).sort((a, b) => b.mtime - a.mtime);
}
