import { useQuery } from '@tanstack/react-query';
import { desktop, type DownloadedListing } from '@/desktop';
import { DOWNLOADS_QUERY_KEY } from '@/playback/localFile';

/**
 * The songs saved on disk (Music/Spooty/downloads), read through the app:
 * the Downloads page in the sidebar, and Settings → Downloads. Refreshed when
 * a download finishes (playback/download.ts) or a file is removed here.
 */
export function useDownloadsList() {
  return useQuery({
    queryKey: DOWNLOADS_QUERY_KEY,
    queryFn: (): Promise<DownloadedListing[]> => desktop?.downloads?.list() ?? Promise.resolve([]),
    enabled: !!desktop?.downloads,
    staleTime: 30_000,
  });
}

/** "12.4 MB" from a byte count. */
export function formatSize(bytes: number): string {
  if (bytes >= 1048576) return `${(bytes / 1048576).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}
