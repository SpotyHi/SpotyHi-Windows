import { shell } from 'electron';
import { existsSync } from 'node:fs';
import { readFile, readdir, stat, unlink, writeFile } from 'node:fs/promises';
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

/** A saved song's own details, written beside the file so the Downloads page can show them. */
export interface DownloadMeta {
  videoId: string;
  title: string;
  artists: string;
  album: string | null;
  artwork: string | null;
  durationSec: number | null;
}

/** True when [path] names a file with an audio extension inside the downloads folder. */
function isDownloadFile(path: string): boolean {
  const target = normalize(path);
  const rel = relative(downloadsDir(), target);
  return !!rel && !rel.startsWith('..') && !rel.includes(`..${sep}`) && AUDIO_EXTENSIONS.has(extname(target).toLowerCase());
}

/** The sidecar holding a song's details: the audio file's path with ".json" on the end. */
function metaPathFor(audioPath: string): string {
  return `${audioPath}.json`;
}

/** Writes a song's details beside its file (best effort: the file plays without them). */
export async function saveDownloadMeta(path: unknown, meta: unknown): Promise<boolean> {
  if (typeof path !== 'string' || !isDownloadFile(path) || !meta || typeof meta !== 'object') return false;
  try {
    await writeFile(metaPathFor(path), JSON.stringify(meta), 'utf8');
    return true;
  } catch {
    return false;
  }
}

/** A saved song's details, or null for a file saved before they were kept. */
async function readMeta(audioPath: string): Promise<DownloadMeta | null> {
  try {
    const parsed: unknown = JSON.parse(await readFile(metaPathFor(audioPath), 'utf8'));
    if (!parsed || typeof parsed !== 'object') return null;
    const meta = parsed as Partial<DownloadMeta>;
    if (typeof meta.title !== 'string') return null;
    return {
      videoId: typeof meta.videoId === 'string' ? meta.videoId : '',
      title: meta.title,
      artists: typeof meta.artists === 'string' ? meta.artists : '',
      album: typeof meta.album === 'string' ? meta.album : null,
      artwork: typeof meta.artwork === 'string' ? meta.artwork : null,
      durationSec: typeof meta.durationSec === 'number' ? meta.durationSec : null,
    };
  } catch {
    return null;
  }
}

/** A saved song's bytes, for playing it from the Downloads page; null when it isn't there. */
export async function readDownload(path: unknown): Promise<Uint8Array | null> {
  if (typeof path !== 'string' || !isDownloadFile(path)) return null;
  try {
    const bytes = await readFile(path);
    return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  } catch {
    return null;
  }
}

/** Shows [path] in the file manager, if it's a download; otherwise opens the downloads folder. */
export function revealDownload(path: unknown): boolean {
  if (typeof path === 'string' && isDownloadFile(path) && existsSync(path)) {
    shell.showItemInFolder(normalize(path));
    return true;
  }
  void shell.openPath(downloadsDir());
  return false;
}

export interface DownloadedListing {
  name: string;
  size: number;
  /** File-modified time, in milliseconds. */
  mtime: number;
  path: string;
  /** The song's own details, when the file was saved with them. */
  meta: DownloadMeta | null;
}

/** Deletes one saved song (and its details); only files inside the downloads folder go. */
export async function removeDownload(path: unknown): Promise<boolean> {
  if (typeof path !== 'string' || !isDownloadFile(path)) return false;
  try {
    await unlink(path);
  } catch {
    return false;
  }
  // The details file goes with the song; a file saved without them has none.
  await unlink(metaPathFor(path)).catch(() => undefined);
  return true;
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
        return {
          name: name.slice(0, name.length - extname(name).length),
          size: info.size,
          mtime: info.mtimeMs,
          path,
          meta: await readMeta(path),
        };
      } catch {
        return null;
      }
    }),
  );
  return listed.filter((entry): entry is DownloadedListing => entry !== null).sort((a, b) => b.mtime - a.mtime);
}
