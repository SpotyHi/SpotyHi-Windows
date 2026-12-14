/**
 * A song saved in Music/Spooty/downloads, as the player holds it: a queue key
 * carrying the file's path, in the same "src:" family as an addon's rows, so
 * every place that asks "is this a YouTube video?" answers no for it too.
 *
 * Kept free of imports: the data layer (asking YouTube for a radio) checks for
 * these keys without pulling the player in.
 */
const PREFIX = 'src:dl:';

/** The Downloads page's list of saved songs (a react-query key). */
export const DOWNLOADS_QUERY_KEY = ['downloads'] as const;

/** A saved file's queue key. */
export function keyFor(path: string): string {
  return `${PREFIX}${path}`;
}

/** The file a key points at, or null when the key isn't one. */
export function parseKey(key: string): string | null {
  return key.startsWith(PREFIX) ? key.slice(PREFIX.length) : null;
}

export const isLocalKey = (key: string): boolean => key.startsWith(PREFIX);
