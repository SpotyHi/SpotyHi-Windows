import { MoreHorizontal, Pencil, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { detailButton } from '@/components/music/DetailHeader';
import { Menu, MenuItem, MenuSeparator } from '@/components/Menu';
import { useDeletePlaylist } from '@/data/music/queries';
import { openRenamePlaylist } from '@/shell/PlaylistNameDialog';
import { toast } from '@/state/toast';

/**
 * The playlist header's ⋯ menu: Rename and Delete, only on playlists the
 * account owns (the page gates it on header.editable). Rename asks for the
 * name in the app's dialog; Delete confirms first, then leaves the page.
 */
export function PlaylistActions({ playlistId, title }: { playlistId: string; title: string }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [confirming, setConfirming] = useState(false);
  const remove = useDeletePlaylist();
  const navigate = useNavigate();
  const close = () => setAnchor(null);

  return (
    <>
      <button
        className={detailButton.circle}
        aria-label="Playlist options"
        aria-haspopup="menu"
        aria-expanded={anchor !== null}
        onClick={(event) => setAnchor(anchor ? null : event.currentTarget)}
      >
        <MoreHorizontal size={18} strokeWidth={2} />
      </button>
      {anchor && (
        <Menu anchor={anchor} onClose={close} label={title} placement="below-end">
          <MenuItem
            icon={<Pencil size={16} />}
            onSelect={() => {
              close();
              openRenamePlaylist(playlistId, title);
            }}
          >
            Rename
          </MenuItem>
          <MenuSeparator />
          <MenuItem
            destructive
            icon={<Trash2 size={16} />}
            onSelect={() => {
              close();
              setConfirming(true);
            }}
          >
            Delete playlist
          </MenuItem>
        </Menu>
      )}
      {confirming && (
        <ConfirmDialog
          title="Delete playlist?"
          confirmLabel="Delete"
          onCancel={() => setConfirming(false)}
          onConfirm={() => {
            setConfirming(false);
            remove.mutate(
              { playlistId },
              {
                onSuccess: () => {
                  toast(`Deleted ${title}`);
                  navigate('/library/playlists');
                },
                onError: () => toast('Couldn’t delete the playlist'),
              },
            );
          }}
        >
          “{title}” will be removed from your YouTube Music library. This cannot be undone.
        </ConfirmDialog>
      )}
    </>
  );
}
