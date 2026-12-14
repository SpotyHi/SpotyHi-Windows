import { contextBridge, ipcRenderer } from 'electron';
import {
  BRIDGE_CHANNEL,
  errorResponse,
  isBridgeRequest,
  type BridgeEvent,
  type BridgeEventMessage,
} from '@spotyhi/shared/bridge';

/**
 * The desktop app's half of the bridge's relay transport, the one the
 * Firefox extension's content script (web/extension/entrypoints/relay.content.ts)
 * provides: the page's window messages go to the main process over IPC, and
 * the answers and pushes come back as window messages. The page's own code
 * (detectExtension, relayBridge) is unchanged.
 *
 * It runs in an isolated world, so the page can't reach ipcRenderer.
 */

/**
 * Tells the site it's the desktop app (web/app/src/config.ts), so it doesn't
 * ask for the extension, and gives its Settings page the app's own settings
 * (web/app/src/desktop.ts).
 */
contextBridge.exposeInMainWorld('spotyhiDesktop', {
  platform: process.platform,
  settings: {
    get: () => ipcRenderer.invoke('spotyhi-desktop:settings'),
    set: (change: unknown) => ipcRenderer.invoke('spotyhi-desktop:set-settings', change),
  },
  paths: {
    root: () => ipcRenderer.invoke('spotyhi-app:get-root'),
  },
  downloads: {
    save: (name: string, extension: string, bytes: Uint8Array) =>
      ipcRenderer.invoke('spotyhi-downloads:save', name, extension, bytes),
    reveal: (path: string | null) => ipcRenderer.invoke('spotyhi-downloads:reveal', path),
    list: () => ipcRenderer.invoke('spotyhi-downloads:list'),
    remove: (path: string) => ipcRenderer.invoke('spotyhi-downloads:remove', path),
    saveMeta: (path: string, meta: unknown) => ipcRenderer.invoke('spotyhi-downloads:save-meta', path, meta),
    read: (path: string) => ipcRenderer.invoke('spotyhi-downloads:read', path),
  },
  config: {
    get: () => ipcRenderer.invoke('spotyhi-config:get'),
    set: (patch: unknown) => ipcRenderer.invoke('spotyhi-config:set', patch),
  },
  playback: {
    get: () => ipcRenderer.invoke('spotyhi-playback:get'),
    set: (state: unknown) => ipcRenderer.invoke('spotyhi-playback:set', state),
    saveNow: (state: unknown) => ipcRenderer.send('spotyhi-playback:save-now', state),
    updateThumbar: (state: {
      hasTrack: boolean;
      playing: boolean;
      hasNext: boolean;
      shuffle: boolean;
      repeat: 'off' | 'all' | 'one';
    }) => ipcRenderer.send('spotyhi-playback:thumbar', state),
    onThumbarAction: (callback: (action: 'toggleShuffle' | 'previous' | 'togglePlay' | 'next' | 'cycleRepeat') => void) => {
      const handler = (_event: unknown, action: 'toggleShuffle' | 'previous' | 'togglePlay' | 'next' | 'cycleRepeat') =>
        callback(action);
      ipcRenderer.on('spotyhi-playback:thumbar-action', handler);
      return () => ipcRenderer.removeListener('spotyhi-playback:thumbar-action', handler);
    },
  },
  updates: {
    version: () => ipcRenderer.invoke('spotyhi-updates:version'),
    check: () => ipcRenderer.invoke('spotyhi-updates:check'),
    install: () => ipcRenderer.invoke('spotyhi-updates:install'),
    onAvailable: (callback: (update: unknown) => void) => {
      const handler = (_event: unknown, update: unknown) => callback(update);
      ipcRenderer.on('spotyhi-updates:available', handler);
      return () => ipcRenderer.removeListener('spotyhi-updates:available', handler);
    },
  },
  windowControls: {
    minimize: () => ipcRenderer.send('window:minimize'),
    maximize: () => ipcRenderer.send('window:maximize'),
    close: () => ipcRenderer.send('window:close'),
  },
  window: {
    state: () => ipcRenderer.invoke('spotyhi-window:state'),
    setFullScreen: (on: boolean) => ipcRenderer.invoke('spotyhi-window:set-fullscreen', on),
    onStateChange: (callback: (state: { maximized: boolean; fullscreen: boolean }) => void) => {
      const handler = (_event: unknown, value: { maximized: boolean; fullscreen: boolean }) => callback(value);
      ipcRenderer.on('spotyhi-desktop:window-state', handler);
      return () => ipcRenderer.removeListener('spotyhi-desktop:window-state', handler);
    },
  },
});

window.addEventListener('message', (event: MessageEvent) => {
  if (event.source !== window || event.origin !== location.origin) return;
  if (!isBridgeRequest(event.data)) return;
  const request = event.data;
  ipcRenderer
    .invoke('spotyhi-bridge:call', request)
    .then((response: unknown) => {
      if (response) window.postMessage(response, location.origin);
    })
    .catch((error: unknown) => window.postMessage(errorResponse(request.id, 'internal', String(error)), location.origin));
});

ipcRenderer.on('spotyhi-bridge:event', (_event, payload: BridgeEvent) => {
  const message: BridgeEventMessage = { channel: BRIDGE_CHANNEL, direction: 'event', payload };
  window.postMessage(message, location.origin);
});
