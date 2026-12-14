import { useEffect, useState } from 'react';
import { create } from 'zustand';
import { Dialog, DialogButton, dialogField } from '@/components/Dialog';
import { useCreatePlaylist, useRenamePlaylist } from '@/data/music/queries';
import { toast } from '@/state/toast';

/**
 * Asking for a playlist's name: creating one, or renaming one the account owns.
 * Electron blocks window.prompt, so this is the app's Dialog with a field.
 * Opened from anywhere (the track menu, All Playlists, the playlist header)
 * through openNewPlaylist / openRenamePlaylist; mounted once in AppShell.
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

  if (!request) return null;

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

  return (
    <Dialog
      title={request.mode === 'create' ? 'New playlist' : 'Rename playlist'}
      description={
        request.mode === 'create'
          ? 'It is saved to your YouTube Music account, so it is on every device you sign in on.'
          : undefined
      }
      onClose={close}
      onSubmit={submit}
      actions={
        <>
          <DialogButton onClick={close}>Cancel</DialogButton>
          <DialogButton tone="primary" type="submit" disabled={!title.trim() || pending}>
            {pending ? 'Working…' : request.mode === 'create' ? 'Create' : 'Rename'}
          </DialogButton>
        </>
      }
    >
      <input
        className={dialogField}
        placeholder="Playlist name"
        value={title}
        maxLength={100}
        autoFocus
        spellCheck={false}
        autoComplete="off"
        onChange={(e) => setTitle(e.currentTarget.value)}
        aria-label="Playlist name"
      />
    </Dialog>
  );
}
