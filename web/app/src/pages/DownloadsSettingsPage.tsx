import { Download, FolderOpen, Trash2 } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { PageHeader } from '@/components/PageHeader';
import { formatSize, useDownloadsList } from '@/data/downloads';
import { desktop, type DownloadedListing } from '@/desktop';
import { setDownloadSettings, useDownloadSettings, type DownloadQuality } from '@/playback/download';
import { DOWNLOADS_QUERY_KEY } from '@/playback/localFile';
import { Select } from '@/components/Select';
import { toast } from '@/state/toast';
import { settingsUi } from './settingsStyles';

const QUALITIES = [
  { value: 'auto', label: 'Auto' },
  { value: 'high', label: 'High (YouTube)' },
  { value: 'lossless', label: 'Lossless (addons)' },
];

/** The date a file was saved, as the settings rows word dates. */
function formatWhen(mtime: number): string {
  return new Date(mtime).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

/** Downloads: the saved songs, then which copy a saved song is. */
export default function DownloadsSettingsPage() {
  const quality = useDownloadSettings((s) => s.quality);
  const queryClient = useQueryClient();
  const list = useDownloadsList();
  const files = list.data ?? [];
  const reveal = (path: string) => void desktop?.downloads?.reveal(path);
  const remove = (file: DownloadedListing) => {
    void desktop?.downloads?.remove(file.path).then((gone) => {
      if (gone) {
        toast(`Removed ${file.name}`);
        void queryClient.invalidateQueries({ queryKey: DOWNLOADS_QUERY_KEY });
      } else {
        toast('Couldn’t remove that file');
      }
    });
  };

  return (
    <div className={settingsUi.centered}>
      <PageHeader title="Downloads" back fallback="/settings" />
      <div className={settingsUi.body}>
        {desktop?.downloads && (
          <>
            <h2 className={settingsUi.sectionHeaderFirst}>Saved Songs</h2>
            <section className={settingsUi.group}>
              {files.length === 0 && (
                <p className="px-4 py-[14px] type-body text-secondary">
                  Nothing saved yet. Use a track menu’s Download row to keep a song offline.
                </p>
              )}
              {files.map((file) => (
                <div key={file.path} className={settingsUi.row}>
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="truncate type-title-3">{file.meta?.title ?? file.name}</span>
                    <span className="truncate type-callout text-secondary">
                      {[file.meta?.artists, formatSize(file.size), formatWhen(file.mtime)].filter(Boolean).join(' • ')}
                    </span>
                  </span>
                  <span className="flex flex-none items-center gap-1.5">
                    <button
                      className={settingsUi.secondaryButton}
                      onClick={() => reveal(file.path)}
                      title="Show in folder"
                    >
                      <FolderOpen size={14} />
                      <span className="sr-only">Show {file.name} in folder</span>
                      Show
                    </button>
                    <button
                      className={settingsUi.secondaryButton}
                      onClick={() => remove(file)}
                      title="Delete the file"
                    >
                      <Trash2 size={14} />
                      <span className="sr-only">Delete {file.name}</span>
                      Delete
                    </button>
                  </span>
                </div>
              ))}
            </section>
          </>
        )}
        <h2 className={settingsUi.sectionHeader}>Download Quality</h2>
        <section className={settingsUi.group}>
          <label className={settingsUi.controlRow}>
            <span className={settingsUi.rowIcon} aria-hidden="true">
              <Download size={18} />
            </span>
            <span className={settingsUi.rowLabel}>Download Quality</span>
            <Select label="Download Quality" value={quality} options={QUALITIES} onChange={(value) => setDownloadSettings({ quality: value as DownloadQuality })} />
          </label>
        </section>
      </div>
    </div>
  );
}
