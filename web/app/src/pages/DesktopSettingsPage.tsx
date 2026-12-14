import { useEffect, useState } from 'react';
import { Monitor, RefreshCw } from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';
import { desktop, useDesktopSettings, useSetDesktopSettings, type AvailableUpdate } from '@/desktop';
import { Toggle } from './IntegrationSettings';
import { settingsUi } from './settingsStyles';

/** Desktop app window behaviour and updates. */
export default function DesktopSettingsPage() {
  const settings = useDesktopSettings();
  const set = useSetDesktopSettings();
  const mac = desktop?.platform === 'darwin';
  const updates = desktop?.updates;

  const [version, setVersion] = useState<string | null>(null);
  const [available, setAvailable] = useState<AvailableUpdate | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!updates) return;
    void updates
      .version()
      .then(setVersion)
      .catch(() => {});
    return updates.onAvailable?.((update) => {
      setAvailable(update);
      setStatus(`Spooty ${update.version} is available.`);
    });
  }, [updates]);

  const check = async () => {
    if (!updates) return;
    setBusy(true);
    setStatus('Checking for updates...');
    try {
      const found = await updates.check();
      setAvailable(found);
      setStatus(found ? `Spooty ${found.version} is available.` : 'Spooty is up to date.');
    } catch (error) {
      setStatus(`Could not check for updates: ${String(error)}`);
    } finally {
      setBusy(false);
    }
  };

  const install = async () => {
    if (!updates) return;
    setBusy(true);
    setStatus('Downloading the update...');
    try {
      const started = await updates.install();
      if (started) {
        setStatus('Installing - Spooty will close and reopen when the installer finishes.');
      } else {
        setStatus('Could not start the update.');
        setBusy(false);
      }
    } catch (error) {
      setStatus(`Could not install the update: ${String(error)}`);
      setBusy(false);
    }
  };

  return (
    <div className={settingsUi.centered}>
      <PageHeader title="Desktop" back fallback="/settings" />
      <div className={settingsUi.body}>
        <section className={settingsUi.group}>
          <Toggle
            label={mac ? 'Keep in Menu Bar When Closed' : 'Keep in System Tray When Closed'}
            detail={
              mac
                ? 'Closing the window keeps the music playing. Quit from the menu bar icon or with ⌘Q.'
                : 'Closing the window keeps the music playing. Quit from the tray icon.'
            }
            icon={<Monitor size={18} />}
            checked={settings.data?.closeToTray ?? true}
            onChange={(on) => set.mutate({ closeToTray: on })}
          />
        </section>

        {updates && (
          <>
            <h2 className={settingsUi.sectionHeader}>Updates</h2>
            <section className={settingsUi.group}>
              <Toggle
                label="Automatically Check for Updates"
                detail="Looks for a newer release on GitHub when Spooty starts."
                icon={<RefreshCw size={18} />}
                checked={settings.data?.autoCheckUpdates ?? true}
                onChange={(on) => set.mutate({ autoCheckUpdates: on })}
              />
              <div className={settingsUi.row}>
                <div className={settingsUi.rowText}>
                  <span className={settingsUi.rowLabel}>Version</span>
                  <span className={settingsUi.rowDetail}>
                    {version ?? '...'}
                    {available ? ` - ${available.version} is available` : ''}
                  </span>
                </div>
                <div className="flex flex-none items-center gap-2">
                  <button
                    className={settingsUi.secondaryButton}
                    disabled={busy}
                    onClick={() => void check()}
                  >
                    Check Now
                  </button>
                  {available && (
                    <button
                      className={settingsUi.primaryButton}
                      disabled={busy}
                      onClick={() => void install()}
                    >
                      Update
                    </button>
                  )}
                </div>
              </div>
              {status && (
                <div className="px-4 pb-5 type-callout text-secondary">{status}</div>
              )}
            </section>
          </>
        )}
      </div>
    </div>
  );
}
