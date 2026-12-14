/**
 * A song saved in Music/Spooty/downloads, played straight off disk (the
 * Downloads page): the file's bytes as something the player can stream, and
 * the row it makes in that page's list. Keys and query keys are in localKey.ts.
 */
import { desktop, type DownloadedListing } from '@/desktop';
import type { Track } from '@/data/music/types';
import { keyFor, parseKey } from './localKey';

export { isLocalKey, keyFor, parseKey, DOWNLOADS_QUERY_KEY } from './localKey';

/** What the player is told the file is, by its extension. */
const CONTAINER: Record<string, { mime: string; codec: string }> = {
  '.mp3': { mime: 'audio/mpeg', codec: 'MP3' },
  '.m4a': { mime: 'audio/mp4', codec: 'AAC' },
  '.mp4': { mime: 'audio/mp4', codec: 'AAC' },
  '.aac': { mime: 'audio/aac', codec: 'AAC' },
  '.alac': { mime: 'audio/mp4', codec: 'ALAC' },
  '.flac': { mime: 'audio/flac', codec: 'FLAC' },
  '.opus': { mime: 'audio/ogg', codec: 'OPUS' },
  '.ogg': { mime: 'audio/ogg', codec: 'VORBIS' },
  '.oga': { mime: 'audio/ogg', codec: 'VORBIS' },
  '.webm': { mime: 'audio/webm', codec: 'OPUS' },
  '.wav': { mime: 'audio/wav', codec: 'PCM' },
};

function containerFor(path: string): { mime: string; codec: string } {
  const dot = path.lastIndexOf('.');
  return CONTAINER[path.slice(dot).toLowerCase()] ?? { mime: '', codec: 'AUDIO' };
}

/** The one local file currently held as a blob URL: playing it, then the next. */
let held: { key: string; url: string } | null = null;

/**
 * The file's bytes as a URL the player can stream. The previous file's URL is
 * released first - its load is over by the time another one starts - so only
 * one download is ever held in memory this way.
 */
export async function localFileFor(key: string): Promise<{ url: string; mime: string; codec: string } | null> {
  const path = parseKey(key);
  if (!path) return null;
  const { mime, codec } = containerFor(path);
  if (held?.key === key) return { url: held.url, mime, codec };
  const bytes = await desktop?.downloads?.read(path);
  if (!bytes?.byteLength) return null;
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], mime ? { type: mime } : undefined));
  held = { key, url };
  return { url, mime, codec };
}

/** Lets go of the held file's URL (its bytes, once nothing else references them). */
export function releaseLocalFile(): void {
  if (!held) return;
  URL.revokeObjectURL(held.url);
  held = null;
}

/**
 * A saved file as a queue track. The details saved beside it are used when
 * they are there; a file saved before they were kept falls back to its name,
 * which is "artist - title".
 */
export function trackForDownload(file: DownloadedListing): Track {
  const meta = file.meta;
  const split = file.name.split(' - ');
  const artists = meta ? meta.artists : split.length > 1 ? split[0] : '';
  const title = meta ? meta.title : split.length > 1 ? split.slice(1).join(' - ') : file.name;
  return {
    videoId: keyFor(file.path),
    title,
    artists: artists ? [{ name: artists, id: null }] : [],
    album: meta?.album ? { name: meta.album, id: null } : null,
    durationSec: meta?.durationSec ?? null,
    explicit: false,
    thumbnail: meta?.artwork ?? null,
    index: null,
    plays: null,
  };
}
