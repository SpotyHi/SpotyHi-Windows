// The `browser` global the extension's lib code (web/extension/lib) is
// written against, backed by the Tauri shell instead of Electron:
//
// - cookies and HTTP go through Rust (`cookies_get_all`, `http_fetch`), so the
//   app session's cookies are sent and no CORS applies - the Electron build
//   used the session's network stack for the same reason.
// - storage.local is the app's JSON file (Rust `storage_*` commands), with the
//   change listeners kept in this page.
// - tabs are the app's sign-in windows (Rust `open_browser_window`, ...).
// - declarativeNetRequest rules are kept here and applied to the headers of
//   `http_fetch` calls (Rust has no webRequest hook to apply them globally).
// - permissions are always granted: a desktop app has no per-host prompt.

type Invoke = (command: string, args?: Record<string, unknown>) => Promise<unknown>;

const invoke = <T>(command: string, args?: Record<string, unknown>): Promise<T> =>
  (window as unknown as { __TAURI_INTERNALS__: { invoke: Invoke } }).__TAURI_INTERNALS__.invoke(
    command,
    args,
  ) as Promise<T>;

export const EXTENSION_ORIGIN = 'spotyhi-extension://app';

export interface Cookie {
  name: string;
  value: string;
  domain: string;
  hostOnly: boolean;
  path: string;
  secure: boolean;
  httpOnly: boolean;
  sameSite: string;
  session: boolean;
  expirationDate?: number;
  storeId: string;
}

interface Rule {
  id: number;
  priority?: number;
  action?: {
    type?: string;
    requestHeaders?: { header: string; operation: string; value?: string }[];
    responseHeaders?: { header: string; operation: string; value?: string }[];
  };
  condition?: {
    urlFilter?: string;
    resourceTypes?: string[];
    tabIds?: number[];
    initiatorDomains?: string[];
  };
}

const rules: { session: Rule[]; dynamic: Rule[] } = { session: [], dynamic: [] };

/** `||host/path*part` -> a regex over the whole URL (DNR's urlFilter syntax). */
function compileUrlFilter(filter: string): RegExp {
  let source = '';
  let rest = filter;
  if (rest.startsWith('||')) {
    source = '^[a-z][a-z0-9+.-]*://(?:[^/?#]*\\.)?';
    rest = rest.slice(2);
  } else if (rest.startsWith('|')) {
    source = '^';
    rest = rest.slice(1);
  }
  const anchoredEnd = rest.endsWith('|');
  if (anchoredEnd) rest = rest.slice(0, -1);
  for (const char of rest) {
    if (char === '*') source += '.*';
    else if (char === '^') source += '(?:[^a-zA-Z0-9_.%-]|$)';
    else source += char.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
  }
  if (anchoredEnd) source += '$';
  return new RegExp(source, 'i');
}

const urlRegexes = new Map<string, RegExp>();
function urlRegex(filter: string): RegExp {
  let regex = urlRegexes.get(filter);
  if (!regex) {
    regex = compileUrlFilter(filter);
    urlRegexes.set(filter, regex);
  }
  return regex;
}

/**
 * Applies the modifyHeaders rules to an outgoing request's headers, highest
 * priority first, the first rule for a header winning (as DNR does). The
 * requests here are the extension's own (`tabIds: [-1]`), so rules that ask
 * for a page tab or an initiator domain don't match.
 */
function applyRequestRules(url: string, headers: Record<string, string>): void {
  const matched = [...rules.session, ...rules.dynamic]
    .filter((rule) => {
      if (rule.action?.type !== 'modifyHeaders') return false;
      const condition = rule.condition ?? {};
      if (condition.tabIds && !condition.tabIds.includes(-1)) return false;
      if (condition.initiatorDomains) return false;
      if (condition.urlFilter && !urlRegex(condition.urlFilter).test(url)) return false;
      return true;
    })
    .sort((a, b) => (b.priority ?? 1) - (a.priority ?? 1));
  const touched = new Set<string>();
  for (const rule of matched) {
    for (const info of rule.action?.requestHeaders ?? []) {
      const name = info.header.toLowerCase();
      if (touched.has(name)) continue;
      touched.add(name);
      for (const key of Object.keys(headers)) if (key.toLowerCase() === name) delete headers[key];
      if ((info.operation === 'set' || info.operation === 'append') && info.value !== undefined) {
        headers[info.header] = info.value;
      }
    }
  }
}

interface FetchResult {
  status: number;
  statusText: string;
  headers: Record<string, string>;
  body: string;
  bodyBase64: boolean;
  url: string;
}

/** The lib code's `fetch`: Rust's HTTP client with the app's cookies. */
async function sessionFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const request = input instanceof Request ? input : null;
  const url = request ? request.url : String(input);
  const method = (init?.method ?? request?.method ?? 'GET').toUpperCase();
  const headers: Record<string, string> = {};
  new Headers(init?.headers ?? request?.headers).forEach((value, key) => {
    headers[key] = value;
  });
  applyRequestRules(url, headers);
  let body: string | undefined;
  if (init?.body !== undefined && init.body !== null) {
    body = typeof init.body === 'string' ? init.body : String(init.body);
  }
  const result = await invoke<FetchResult>('http_fetch', { url, method, headers, body });
  const bytes = result.bodyBase64
    ? Uint8Array.from(atob(result.body), (char) => char.charCodeAt(0))
    : new TextEncoder().encode(result.body);
  const noBody = result.status === 204 || result.status === 205 || result.status === 304;
  const response = new Response(noBody ? null : bytes, {
    status: result.status,
    statusText: result.statusText,
    headers: result.headers,
  });
  // Electron left Response.url unset; the lib code reports it back to the page.
  Object.defineProperty(response, 'url', { value: result.url });
  return response;
}

// ---- storage.local -----------------------------------------------------------

type Changes = Record<string, { oldValue?: unknown; newValue?: unknown }>;
type ChangeListener = (changes: Changes, area: 'local') => void;

const changeListeners = new Set<ChangeListener>();

function notify(changes: Changes): void {
  for (const listener of changeListeners) {
    try {
      listener(changes, 'local');
    } catch (error) {
      console.error('SpotyHi: storage listener', error);
    }
  }
}

const storageLocal = {
  get: (keys?: unknown) => invoke<Record<string, unknown>>('storage_get', { keys: keys ?? null }),
  async set(items: Record<string, unknown>) {
    const before = await invoke<Record<string, unknown>>('storage_get', {
      keys: Object.keys(items),
    });
    await invoke('storage_set', { items });
    const changes: Changes = {};
    for (const [key, value] of Object.entries(items)) {
      changes[key] = { oldValue: before[key], newValue: value };
    }
    notify(changes);
  },
  async remove(keys: string | string[]) {
    const list = Array.isArray(keys) ? keys : [keys];
    await invoke('storage_remove', { keys: list });
    notify(Object.fromEntries(list.map((key) => [key, {}])));
  },
  async clear() {
    await invoke('storage_clear');
    notify({});
  },
};

// ---- tabs --------------------------------------------------------------------

function patternMatches(pattern: string, url: string): boolean {
  const regex = new RegExp(
    `^${pattern.replace(/[.+?^${}()|[\]\\/]/g, '\\$&').replace(/\*/g, '.*')}$`,
  );
  return regex.test(url);
}

const tabs = {
  async create({ url }: { url: string; active?: boolean }) {
    if (url.startsWith(EXTENSION_ORIGIN)) {
      // Extension pages are the desktop app's own (discord.html connects RPC).
      const path = url.slice(EXTENSION_ORIGIN.length);
      if (path.startsWith('/discord.html')) {
        const discord = await import('../../extension/lib/discord');
        discord.connectFromTab(() => {}).catch((error: unknown) => {
          console.warn('SpotyHi: connecting Discord failed', error);
        });
      } else {
        console.warn(`SpotyHi: no desktop page for ${url}`);
      }
      return { id: undefined, url };
    }
    const id = await invoke<number | null>('open_browser_window', { url });
    return { id: id ?? undefined, url };
  },
  async query({ url }: { url?: string | string[] } = {}) {
    const all = await invoke<{ id: number; url: string }[]>('browser_windows');
    const patterns = url === undefined ? null : Array.isArray(url) ? url : [url];
    return all.filter((tab) => !patterns || patterns.some((pattern) => patternMatches(pattern, tab.url)));
  },
  async remove(ids: number | number[]) {
    for (const id of Array.isArray(ids) ? ids : [ids]) {
      await invoke('close_browser_window', { id });
    }
  },
};

// ---- the global ----------------------------------------------------------------

function osName(): 'win' | 'mac' | 'linux' {
  const ua = navigator.userAgent;
  return /Windows/i.test(ua) ? 'win' : /Macintosh|Mac OS X/i.test(ua) ? 'mac' : 'linux';
}

export const browser = {
  runtime: {
    id: 'spotyhi-desktop',
    getURL: (path: string) => `${EXTENSION_ORIGIN}${path.startsWith('/') ? '' : '/'}${path}`,
    getManifest: () => ({ version: __BRIDGE_VERSION__, manifest_version: 3, name: 'SpotyHi' }),
    getPlatformInfo: async () => ({ os: osName(), arch: 'x86-64' }),
  },
  cookies: {
    async get({ url, name }: { url: string; name: string }) {
      const [cookie] = await invoke<Cookie[]>('cookies_get_all', { url, name });
      return cookie ?? null;
    },
    getAll: (filter: { url?: string; name?: string }) =>
      filter.url ? invoke<Cookie[]>('cookies_get_all', { url: filter.url, name: filter.name }) : Promise.resolve([]),
    onChanged: {
      // The webview can't watch the cookie store; sign-in changes are picked up
      // the next time the page asks for the auth state.
      addListener: (_listener: unknown) => {},
      removeListener: (_listener: unknown) => {},
    },
  },
  declarativeNetRequest: {
    async updateDynamicRules(options: { removeRuleIds?: number[]; addRules?: Rule[] }) {
      for (const id of options.removeRuleIds ?? []) {
        rules.dynamic = rules.dynamic.filter((rule) => rule.id !== id);
      }
      rules.dynamic.push(...(options.addRules ?? []));
    },
    async updateSessionRules(options: { removeRuleIds?: number[]; addRules?: Rule[] }) {
      for (const id of options.removeRuleIds ?? []) {
        rules.session = rules.session.filter((rule) => rule.id !== id);
      }
      rules.session.push(...(options.addRules ?? []));
    },
  },
  storage: {
    local: storageLocal,
    onChanged: {
      addListener: (listener: ChangeListener) => changeListeners.add(listener),
      removeListener: (listener: ChangeListener) => changeListeners.delete(listener),
    },
  },
  permissions: {
    contains: async () => true,
    request: async () => true,
  },
  tabs,
  scripting: {
    async executeScript({
      target,
      func,
      args = [],
    }: {
      target: { tabId: number };
      func: (...args: unknown[]) => unknown;
      args?: unknown[];
    }) {
      const source = `(${func.toString()})(...${JSON.stringify(args)})`;
      const result = await invoke<unknown>('tabs_execute', { tabId: target.tabId, source });
      return [{ frameId: 0, result }];
    },
  },
};

export function installBrowserGlobal(): void {
  const globals = globalThis as Record<string, unknown>;
  globals.browser = browser;
  globals.chrome = browser;
  globals.fetch = sessionFetch;
}
