import { useMutation, useQuery } from '@tanstack/react-query';
import type { Track } from '@/data/music/types';
import type { QueueSource } from '@/playback/queue/timeline';
import { queryClient } from '@/lib/queryClient';

/**
 * The desktop app's own API (web/desktop/src/preload.ts), present only when
 * the site runs there. The bridge itself goes through window messages, as
 * with the extension; this is just the app's window behaviour.
 */
export interface DesktopSettings {
  /** Closing the window keeps Spooty running in the system tray (the menu bar on macOS). */
  closeToTray: boolean;
  /** Check GitHub releases for a new version when the app starts. */
  autoCheckUpdates: boolean;
}

/** A newer release found on GitHub. */
export interface AvailableUpdate {
  version: string;
  currentVersion: string;
  notes: string | null;
}

export interface DesktopUpdates {
  /** The running version. */
  version(): Promise<string>;
  /** The newer release, or null when up to date. */
  check(): Promise<AvailableUpdate | null>;
  /** Downloads and runs the installer (the app quits). */
  install(): Promise<boolean>;
  /** Fires when the startup check finds a release. */
  onAvailable?(callback: (update: AvailableUpdate) => void): () => void;
}

export interface SavedPlayback {
  accountId: string | null;
  track: Track;
  positionSec: number;
  durationSec: number;
  source: QueueSource | null;
  savedAt: number;
}

interface WindowControls {
  minimize(): void;
  maximize(): void;
  close(): void;
}

interface DesktopWindow {
  state(): Promise<{ maximized: boolean; fullscreen: boolean }>;
  setFullScreen(on: boolean): Promise<boolean>;
  onStateChange?(callback: (state: { maximized: boolean; fullscreen: boolean }) => void): () => void;
}

export type ThumbarAction = 'toggleShuffle' | 'previous' | 'togglePlay' | 'next' | 'cycleRepeat';

export interface ThumbarState {
  hasTrack: boolean;
  playing: boolean;
  hasNext: boolean;
  shuffle: boolean;
  repeat: 'off' | 'all' | 'one';
}

/** A saved song in Music/Spooty/downloads, as the Downloads page lists it. */
export interface DownloadedListing {
  name: string;
  size: number;
  /** File-modified time, in milliseconds. */
  mtime: number;
  path: string;
  /** The song's own details, when the file was saved with them. */
  meta: DownloadMeta | null;
}

/** What is known about a saved song, kept beside the file (the Downloads page's rows). */
export interface DownloadMeta {
  videoId: string;
  title: string;
  artists: string;
  album: string | null;
  artwork: string | null;
  durationSec: number | null;
}

interface DesktopApi {
  platform: string;
  settings: {
    get(): Promise<DesktopSettings>;
    set(change: Partial<DesktopSettings>): Promise<DesktopSettings>;
  };
  paths?: {
    root(): Promise<string>;
  };
  downloads?: {
    /** Saves into Music/Spooty/downloads; the full path, or null when refused. */
    save(name: string, extension: string, bytes: Uint8Array): Promise<string | null>;
    /** Shows a saved file in the file manager (the folder, given null). */
    reveal(path: string | null): Promise<boolean>;
    /** Every saved song, newest first, for the Downloads page. */
    list(): Promise<DownloadedListing[]>;
    /** Deletes one saved song; true when it went. */
    remove(path: string): Promise<boolean>;
    /** Writes the song's details beside its file, so the Downloads page can show them. */
    saveMeta(path: string, meta: DownloadMeta): Promise<boolean>;
    /** The saved song's bytes, for playing it; null when it isn't there. */
    read(path: string): Promise<Uint8Array | null>;
  };
  config?: {
    get(): Promise<Record<string, unknown>>;
    set(patch: Record<string, unknown>): Promise<Record<string, unknown>>;
  };
  playback?: {
    get(): Promise<SavedPlayback | null>;
    set(state: SavedPlayback): Promise<SavedPlayback | null>;
    saveNow(state: SavedPlayback): void;
    updateThumbar?(state: ThumbarState): void;
    onThumbarAction?(callback: (action: ThumbarAction) => void): () => void;
  };
  windowControls?: WindowControls;
  window?: DesktopWindow;
  updates?: DesktopUpdates;
}

export const desktop: DesktopApi | null =
  typeof window !== 'undefined' ? ((window as { spotyhiDesktop?: DesktopApi }).spotyhiDesktop ?? null) : null;

const settingsKey = ['desktop', 'settings'] as const;

export function useDesktopSettings() {
  return useQuery({ queryKey: settingsKey, queryFn: () => desktop!.settings.get(), enabled: !!desktop, staleTime: Infinity });
}

export function useSetDesktopSettings() {
  return useMutation({
    mutationFn: (change: Partial<DesktopSettings>) => desktop!.settings.set(change),
    onMutate: (change) => {
      const before = queryClient.getQueryData<DesktopSettings>(settingsKey);
      if (before) queryClient.setQueryData(settingsKey, { ...before, ...change });
      return before;
    },
    onSuccess: (settings) => queryClient.setQueryData(settingsKey, settings),
    onError: (_error, _change, before) => before && queryClient.setQueryData(settingsKey, before),
  });
}
