// The page's half of the Tauri shell, injected before the site loads.
//
// It defines window.spotyhiDesktop with the same shape preload.ts exposed
// under Electron (so web/app's desktop code is unchanged), now over Tauri's
// IPC, and relays the page <-> extension bridge messages.
//
// The bridge worker itself (the extension's lib code) is not bundled here yet:
// requests get an "unsupported" answer unless a worker installs itself as
// window.__SPOTYHI_BRIDGE__.

(() => {
  const internals = () => window.__TAURI_INTERNALS__;
  const invoke = (command, args) => internals().invoke(command, args);

  const platform = (() => {
    const ua = navigator.userAgent;
    if (/Windows/i.test(ua)) return 'win32';
    if (/Mac OS X|Macintosh/i.test(ua)) return 'darwin';
    return 'linux';
  })();

  /** Subscribes to a Tauri event; returns a stop function. */
  const listen = (event, handler) => {
    let stopped = false;
    let unlisten = null;
    internals()
      .invoke('plugin:event|listen', {
        event,
        target: { kind: 'Any' },
        handler: internals().transformCallback((payload) => {
          if (!stopped) handler(payload);
        }),
      })
      .then((eventId) => {
        unlisten = () => internals().invoke('plugin:event|unlisten', { event, eventId });
        if (stopped) unlisten();
      })
      .catch(() => {});
    return () => {
      stopped = true;
      if (unlisten) unlisten();
    };
  };

  window.spotyhiDesktop = {
    platform,
    settings: {
      get: () => invoke('settings_get'),
      set: (change) => invoke('settings_set', { change }),
    },
    paths: {
      root: () => invoke('get_root'),
    },
    downloads: {
      save: (name, extension, bytes) =>
        invoke('save_download', {
          name,
          extension,
          bytes: Array.from(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)),
        }),
      reveal: (path) => invoke('reveal_download', { path }),
    },
    config: {
      get: () => invoke('config_get'),
      set: (patch) => invoke('config_set', { patch }),
    },
    playback: {
      get: () => invoke('playback_get'),
      set: (value) => invoke('playback_set', { value }),
      saveNow: (value) => invoke('playback_save_now', { value }),
      updateThumbar: (value) => invoke('thumbar_update', { value }),
      onThumbarAction: (callback) =>
        listen('spotyhi-playback:thumbar-action', (event) => callback(event.payload)),
    },
    windowControls: {
      minimize: () => invoke('window_minimize'),
      maximize: () => invoke('window_maximize'),
      close: () => invoke('window_close'),
    },
    window: {
      state: () => invoke('window_state'),
      setFullScreen: (on) => invoke('window_set_fullscreen', { on }),
      onStateChange: (callback) =>
        listen('spotyhi-desktop:window-state', (event) => callback(event.payload)),
    },
    updates: {
      version: () => invoke('app_version'),
      check: () => invoke('update_check'),
      install: () => invoke('update_install'),
      restart: () => invoke('update_restart'),
      onAvailable: (callback) =>
        listen('spotyhi-updates:available', (event) => callback(event.payload)),
    },
  };

  // Links: sign-ins stay in the app, everything else goes to the system
  // browser (main.ts's setWindowOpenHandler). The Rust side decides which.
  const nativeOpen = window.open;
  window.open = (url, ...rest) => {
    if (typeof url === 'string' && /^(https?|mailto):/i.test(url)) {
      invoke('open_link', { url }).catch(() => {});
      return null;
    }
    return nativeOpen.call(window, url, ...rest);
  };

  // The bridge relay: the page's window messages to the worker (and back),
  // the same transport preload.ts provided over Electron IPC. Requests that
  // arrive before the worker bundle has loaded are queued.
  const CHANNEL = 'spotyhi-bridge';
  const respond = (response) => {
    if (response) window.postMessage(response, location.origin);
  };
  let worker = null;
  const pending = [];

  const handle = (request) => {
    // The desktop shell is the extension host: answer detection itself, even
    // before (or without) the worker bundle, so the site never asks to
    // install an extension here.
    if (request.method === 'ping') {
      respond({
        channel: CHANNEL,
        protocol: request.protocol,
        direction: 'to-page',
        id: request.id,
        ok: true,
        result: {
          version: '__SPOTYHI_VERSION__',
          protocol: request.protocol,
          browser: 'chromium',
          capabilities: ['yt', 'yt.auth', 'yt.stats', 'addon', 'lyrics', 'spotify', 'discord'],
        },
      });
      return;
    }
    Promise.resolve(worker(request))
      .then(respond)
      .catch((error) => {
        respond({
          channel: CHANNEL,
          protocol: request.protocol,
          direction: 'to-page',
          id: request.id,
          ok: false,
          error: { code: 'internal', message: String(error) },
        });
      });
  };

  window.__SPOTYHI_SET_BRIDGE__ = (fn) => {
    worker = fn;
    while (pending.length) handle(pending.shift());
  };

  window.addEventListener('message', (event) => {
    if (event.source !== window || event.origin !== location.origin) return;
    const request = event.data;
    if (
      !request ||
      typeof request !== 'object' ||
      request.channel !== CHANNEL ||
      request.direction !== 'to-extension' ||
      typeof request.id !== 'string' ||
      typeof request.method !== 'string'
    ) {
      return;
    }
    if (!worker) {
      pending.push(request);
      return;
    }
    handle(request);
  });

  // Loads the bundled worker (built from tauri/bridge-worker.ts beside the
  // site). It installs itself through __SPOTYHI_SET_BRIDGE__. The URL is from
  // the origin's root: the page may be on a deep route.
  fetch(new URL('/bridge-worker.js', location.origin).toString())
    .then((response) => (response.ok ? response.text() : ''))
    .then((code) => {
      if (code) (0, eval)(code);
    })
    .catch(() => {});

  /** Pushes a bridge event to the page, as the Electron main process did. */
  window.__SPOTYHI_EMIT_BRIDGE_EVENT__ = (payload) => {
    window.postMessage({ channel: CHANNEL, direction: 'event', payload }, location.origin);
  };
})();
