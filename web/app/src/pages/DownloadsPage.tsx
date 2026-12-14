import { FolderOpen, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { PageHeader } from '@/components/PageHeader';
import { PauseIcon, PlayIcon } from '@/components/icons/Transport';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { Artwork } from '@/components/music/Artwork';
import { PlayingIndicator } from '@/components/music/PlayingIndicator';
import { EmptyState } from '@/components/music/States';
import { formatDuration } from '@/components/music/links';
import { isTrackRowCurrent } from '@/components/music/nowPlayingMatch';
import { playList, type ListContext } from '@/components/music/play';
import { config } from '@/config';
import { formatSize, useDownloadsList } from '@/data/downloads';
import { desktop, type DownloadedListing } from '@/desktop';
import { queryClient } from '@/lib/queryClient';
import { DOWNLOADS_QUERY_KEY, trackForDownload } from '@/playback/localFile';
import { usePlayer } from '@/state/player';
import { toast } from '@/state/toast';
import { PlainSkeleton } from '@/skeletons/PageSkeletons';

const row = [
  'group/row relative flex h-[54px] items-center rounded-[12px] transition-colors duration-150 hover:bg-tracklist-hover',
  'data-current:bg-[color-mix(in_srgb,var(--systemPrimary)_12%,transparent)]',
  // The hairline every track list draws, hidden while a row (or the next one) is hovered or playing.
  'before:pointer-events-none before:absolute before:inset-x-0 before:top-0 before:border-t-[0.5px] before:border-t-divider',
  'hover:before:border-t-transparent data-current:before:border-t-transparent [&:hover+&]:before:border-t-transparent [&[data-current]+&]:before:border-t-transparent',
].join(' ');
const iconButton =
  'grid size-8 flex-none place-items-center rounded-full text-secondary transition-colors duration-150 hover:bg-quinary hover:text-primary focus-visible:bg-quinary focus-visible:text-primary';

/**
 * Downloads (the sidebar's section): every song saved in Music/Spooty, as
 * Apple Music lists its own - artwork, who it is by, how long, how big. A row
 * plays from the file on disk; nothing here goes back to YouTube.
 */
export default function DownloadsPage() {
  const list = useDownloadsList();
  const files = list.data ?? [];
  const tracks = useMemo(() => files.map(trackForDownload), [files]);
  const context = useMemo<ListContext>(() => ({ source: { title: 'Downloads', type: 'other' } }), []);
  const [removing, setRemoving] = useState<DownloadedListing | null>(null);

  const nowPlaying = usePlayer((s) => s.nowPlaying);
  const activeSource = usePlayer((s) => (s.nowPlaying ? (s.queue[s.index]?.source ?? null) : null));
  const playing = usePlayer((s) => s.status === 'playing' || s.status === 'buffering');
  const togglePlay = usePlayer((s) => s.togglePlay);

  const totalBytes = files.reduce((sum, file) => sum + file.size, 0);
  const summary = `${files.length} ${files.length === 1 ? 'song' : 'songs'} • ${formatSize(totalBytes)}`;

  const remove = (file: DownloadedListing) => {
    void desktop?.downloads?.remove(file.path).then((gone) => {
      if (gone) {
        toast(`Removed ${file.meta?.title ?? file.name}`);
        void queryClient.invalidateQueries({ queryKey: DOWNLOADS_QUERY_KEY });
      } else {
        toast('Couldn’t remove that file');
      }
    });
  };

  const confirmRemove = () => {
    const file = removing;
    setRemoving(null);
    if (file) remove(file);
  };

  if (!config.desktop) {
    return (
      <>
        <PageHeader title="Downloads" />
        <EmptyState title="Downloads live in the desktop app" detail="Saved songs are kept on this computer, so they are listed in Spooty for Windows." />
      </>
    );
  }
  if (list.isLoading && !files.length) return <PlainSkeleton />;
  if (!files.length) {
    return (
      <>
        <PageHeader title="Downloads" />
        <EmptyState title="No downloads yet" detail="Use a track menu’s Download row to keep a song offline." />
      </>
    );
  }

  return (
    <>
      <PageHeader title="Downloads" />
      <p className="mx-(--body-gutter) mt-1.5 mb-3 type-callout text-secondary">{summary}</p>
      <div className="mx-(--body-gutter) flex flex-col pb-10">
        {files.map((file, index) => {
          const track = tracks[index]!;
          const current = isTrackRowCurrent(nowPlaying, activeSource, track, { source: context.source });
          const isPlayingRow = current && playing;
          const onPlay = () => (current ? togglePlay() : playList(tracks, index, context));
          const artist = track.artists.map((a) => a.name).join(', ');
          const duration = formatDuration(track.durationSec);
          return (
            <div key={file.path} className={row} data-current={current || undefined}>
              <button className="flex min-w-0 flex-1 items-center gap-3 px-2 text-start" onClick={onPlay} aria-label={`${isPlayingRow ? 'Pause' : 'Play'} ${track.title}`}>
                <span className="relative grid w-10 shrink-0 place-items-center">
                  <Artwork src={track.thumbnail} displayWidth={40} radius="var(--radius-artwork-small)" />
                  {current && (
                    <PlayingIndicator playing={playing} className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 group-hover/row:invisible" />
                  )}
                  <span
                    className="absolute inset-0 grid place-items-center rounded-artwork-sm bg-lockup-hover text-white opacity-0 transition-opacity duration-150 group-hover/row:opacity-100 focus-visible:opacity-100"
                    aria-hidden="true"
                  >
                    {isPlayingRow ? <PauseIcon size={18} /> : <PlayIcon size={18} />}
                  </span>
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="truncate type-body text-primary">{track.title}</span>
                  <span className="truncate type-callout text-secondary">{artist || 'Unknown artist'}</span>
                </span>
              </button>
              <span className="flex flex-none items-center gap-0.5 pe-1.5">
                <span className="me-1 type-callout tabular-nums text-secondary">{duration || formatSize(file.size)}</span>
                <button className={iconButton} onClick={() => void desktop?.downloads?.reveal(file.path)} title="Show in folder" aria-label={`Show ${track.title} in folder`}>
                  <FolderOpen size={15} />
                </button>
                <button className={iconButton} onClick={() => setRemoving(file)} title="Delete the file" aria-label={`Delete ${track.title}`}>
                  <Trash2 size={15} />
                </button>
              </span>
            </div>
          );
        })}
      </div>
      {removing && (
        <ConfirmDialog title="Delete download?" confirmLabel="Delete" onCancel={() => setRemoving(null)} onConfirm={confirmRemove}>
          “{removing.meta?.title ?? removing.name}” will be deleted from this computer. The song stays on YouTube Music.
        </ConfirmDialog>
      )}
    </>
  );
}
