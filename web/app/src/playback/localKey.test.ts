import { describe, expect, it } from 'vitest';
import { isLocalKey, keyFor, parseKey } from './localKey';

/** A saved file's key is its path under a prefix the player recognises. */
describe('local keys', () => {
  const path = 'C:\\Users\\someone\\Music\\Spooty\\downloads\\Artist - Song.mp3';

  it('round-trips the file path', () => {
    expect(parseKey(keyFor(path))).toBe(path);
    expect(isLocalKey(keyFor(path))).toBe(true);
  });

  it('leaves YouTube video ids and addon rows alone', () => {
    expect(isLocalKey('dQw4w9WgXcQ')).toBe(false);
    expect(parseKey('dQw4w9WgXcQ')).toBeNull();
    // Addons share the "src:" family but are their own keys.
    expect(isLocalKey('src:some-addon-track')).toBe(false);
  });
});
