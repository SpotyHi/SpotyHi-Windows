// The bridge worker: the extension's own lib code, running inside the Tauri
// webview instead of Electron's main process. It installs window's
// `__SPOTYHI_BRIDGE__` (which bridge-shim.js relays window messages to) and
// pushes events back with `__SPOTYHI_EMIT_BRIDGE_EVENT__`.
//
// The Electron build served the same table from main.ts; this keeps the
// dispatch, auth, lyrics, Spotify and Discord code unchanged.

import { installBrowserGlobal, browser } from './browser-shim';

declare const __BRIDGE_VERSION__: string;

declare global {
  interface Window {
    __SPOTYHI_BRIDGE__?: (request: unknown) => Promise<unknown>;
    __SPOTYHI_SET_BRIDGE__?: (worker: (request: unknown) => Promise<unknown>) => void;
    __SPOTYHI_EMIT_BRIDGE_EVENT__?: (event: unknown) => void;
  }
}

// First: the `browser` global the extension's lib code expects.
installBrowserGlobal();

void (async () => {
  const [{ createDispatcher, createCookieWatcher }, discord, { installRules }] = await Promise.all([
    import('../../extension/lib/dispatch'),
    import('../../extension/lib/discord'),
    import('../../extension/lib/rules'),
  ]);

  const capabilities = [
    'yt',
    'yt.auth',
    'yt.stats',
    'addon',
    'lyrics',
    'spotify',
    ...(discord.AVAILABLE ? ['discord'] : []),
  ];

  const broadcast = (event: unknown) => window.__SPOTYHI_EMIT_BRIDGE_EVENT__?.(event);

  const dispatch = createDispatcher({
    version: __BRIDGE_VERSION__,
    browser: 'chromium',
    capabilities: capabilities as Parameters<typeof createDispatcher>[0]['capabilities'],
    broadcast,
  });

  window.__SPOTYHI_SET_BRIDGE__?.((request: unknown) =>
    dispatch(request as Parameters<typeof dispatch>[0]),
  );

  // The header rules the lib installs are applied by the shim to http_fetch.
  void installRules([location.origin]);

  const onCookie = createCookieWatcher(broadcast);
  browser.cookies.onChanged.addListener(({ cookie }: { cookie: unknown }) => onCookie(cookie as never));

  discord.onDiscordState((data) => broadcast({ event: 'discord.state', data }));
  browser.storage.onChanged.addListener((changes) => {
    if (!Object.keys(changes).some((key) => key.startsWith('discord.'))) return;
    void discord.discordState().then((data) => broadcast({ event: 'discord.state', data }));
  });
})();
