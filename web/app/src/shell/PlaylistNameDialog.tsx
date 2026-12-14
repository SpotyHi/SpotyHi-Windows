import { useEffect, useState } from 'react';
import { create } from 'zustand';
import { createPortal } from 'react-dom';
import { useCreatePlaylist, useRenamePlaylist } from '@/data/music/queries';
import { toast } from '@/state/toast';

/**
 * Asking for a playlist's name: creating one, or renaming one the account owns.
 * Electron blocks window.prompt, so this asks in the app's own glass popup
 * (Song Info's shape: dim and blur behind a rounded card, buttons along the
 * bottom). Opened from anywhere (the track menu, All Playlists, the playlist
 * header) through openNewPlaylist / openRenamePlaylist; mounted once in AppShell.
 */
interface NameRequest {
  mode: 'create' | 'rename';
  /** Songs a new playlist starts with. */
  videoIds: string[];
  /** The playlist being renamed. */
  playlistId: string | null;
  initial: string;
}

const useNameRequest = create<NameRequest | null>(() => null);

/** The "New playlist" dialog, seeded with the songs it should hold. */
export function openNewPlaylist(videoIds: string[] = []): void {
  useNameRequest.setState({ mode: 'create', videoIds, playlistId: null, initial: '' });
}

/** The rename dialog, pre-filled with the playlist's current name. */
export function openRenamePlaylist(playlistId: string, initial: string): void {
  useNameRequest.setState({ mode: 'rename', videoIds: [], playlistId, initial });
}

const close = () => useNameRequest.setState(null);

/** Mounted once in AppShell. */
export function PlaylistNameDialog() {
  const request = useNameRequest();
  const [title, setTitle] = useState('');
  const create = useCreatePlaylist();
  const rename = useRenamePlaylist();
  const pending = create.isPending || rename.isPending;

  // Seed the field each time the dialog opens.
  useEffect(() => {
    setTitle(request?.initial ?? '');
    create.reset();
    rename.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset only when a request starts
  }, [request]);

  // Escape closes it, as the app's other popups do.
  useEffect(() => {
    if (!request) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [request]);

  if (!request) return null;

  const creating = request.mode === 'create';
  const submit = () => {
    const name = title.trim();
    if (!name || pending) return;
    if (request.mode === 'create') {
      create.mutate(
        { title: name, videoIds: request.videoIds },
        {
          onSuccess: () => {
            toast(`Created ${name}`);
            close();
          },
          onError: () => toast('Couldn’t create the playlist'),
        },
      );
    } else if (request.playlistId) {
      rename.mutate(
        { playlistId: request.playlistId, title: name },
        {
          onSuccess: () => {
            toast(`Renamed to ${name}`);
            close();
          },
          onError: () => toast('Couldn’t rename the playlist'),
        },
      );
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-(--z-modal) grid place-items-center p-4">
      {/* The dim and blur sit beside the card, not around it: an ancestor with a
          backdrop-filter would become the card's backdrop root, leaving it nothing to blur. */}
      <div className="absolute inset-0 animate-fade bg-black/32 backdrop-blur-[10px] backdrop-saturate-[120%]" onPointerDown={close} aria-hidden="true" />
      <form
        className="relative flex w-[min(360px,calc(100vw-32px))] animate-zoom flex-col overflow-hidden rounded-[26px] border border-white/22 bg-[rgba(24,24,28,0.58)] bg-[linear-gradient(180deg,rgba(255,255,255,0.10)_0%,rgba(255,255,255,0.02)_38%,rgba(0,0,0,0.06)_100%)] text-white shadow-[inset_0_0.5px_0_rgba(255,255,255,0.35),0_24px_64px_rgba(0,0,0,0.52)] [backdrop-filter:blur(28px)_saturate(180%)]"
        role="dialog"
        aria-modal="true"
        aria-labelledby="playlist-name-title"
        aria-describedby={creating ? 'playlist-name-hint' : undefined}
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="px-5 pt-4 pb-3 text-center">
          <h2 id="playlist-name-title" className="text-[17px] leading-[22px] font-bold tracking-[-0.01em] text-white">
            {creating ? 'New playlist' : 'Rename playlist'}
          </h2>
          {creating && (
            <p id="playlist-name-hint" className="mt-1 text-[13px] leading-[18px] text-white/75">
              It is saved to your YouTube Music account, so it is on every device you sign in on.
            </p>
          )}
        </div>
        <div className="px-5 pb-4">
          <input
            className="w-full rounded-[14px] border border-white/14 bg-white/10 px-3.5 py-2.5 text-[15px] leading-[20px] text-white shadow-[inset_0_1px_2px_rgba(0,0,0,0.24)] outline-none placeholder:text-white/45 focus-visible:border-white/35 focus-visible:ring-2 focus-visible:ring-key/70"
            placeholder="Playlist name"
            value={title}
            maxLength={100}
            autoFocus
            spellCheck={false}
            autoComplete="off"
            onChange={(e) => setTitle(e.currentTarget.value)}
            aria-label="Playlist name"
          />
        </div>
        <div className="flex gap-2 border-t border-white/12 p-2">
          <button
            type="button"
            onClick={close}
            className="flex-1 cursor-pointer rounded-[18px] py-2.5 text-[15px] leading-[20px] font-semibold text-white transition-colors hover:bg-white/10 focus-visible:bg-white/12 focus-visible:outline-none"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!title.trim() || pending}
            className="flex-1 cursor-pointer rounded-[18px] bg-key py-2.5 text-[15px] leading-[20px] font-semibold text-white transition-opacity duration-150 hover:opacity-90 disabled:cursor-default disabled:opacity-45"
          >
            {pending ? 'Working…' : creating ? 'Create' : 'Rename'}
          </button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
