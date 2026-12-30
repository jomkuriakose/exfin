/** The offline worker (vite.config.ts), run here with a cache that can lose its files. */
import { expect, test } from 'vitest';
import config from '../vite.config';

const SITE = 'https://exfin.test/',
  PAGE = '<script src="./assets/index-1.js">',
  RULES = { 'Content-Security-Policy': "default-src 'self'" };
/** The text of sw.js, as a build makes it. */
const source = () => {
  const plugin: any = (config as any).plugins.flat().find((p: any) => p?.name === 'exfin-sw'),
    out: Record<string, string> = {};
  plugin.generateBundle.call(
    { emitFile: (f: { fileName: string; source: string }) => (out[f.fileName] = f.source) },
    {},
    { 'assets/index-1.js': { isEntry: true, fileName: 'assets/index-1.js', code: 'one' } },
  );
  return out['sw.js']!;
};
const CHROME = 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36',
  SAFARI = 'Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.3 Mobile/15E148 Safari/604.1';
/** Starts the worker. `server` answers what is not in the cache. */
function worker(server: (path: string) => Response | Promise<Response>, userAgent = CHROME) {
  const store = new Map<string, Map<string, Response>>(),
    heard: Record<string, (e: any) => void> = {},
    key = (r: any) => new URL(typeof r === 'string' ? r : r.url, SITE).pathname,
    asked: string[] = [],
    now = { started: 0 },
    ask = async (r: any) => {
      asked.push(key(r));
      return server(key(r));
    },
    open = async (name: string) => {
      if (!store.has(name)) store.set(name, new Map());
      const files = store.get(name)!;
      return {
        match: async (r: any) => files.get(key(r))?.clone(),
        put: async (r: any, x: Response) => void files.set(key(r), x),
        add: async (r: any) => {
          const x = await ask(r);
          if (!x.ok) throw new TypeError('not ok');
          files.set(key(r), x);
        },
      };
    },
    caches = {
      open,
      keys: async () => [...store.keys()],
      delete: async (name: string) => store.delete(name),
      match: async (r: any) => {
        for (const files of store.values()) if (files.has(key(r))) return files.get(key(r))!.clone();
      },
    },
    self = {
      addEventListener: (name: string, f: (e: any) => void) => (heard[name] = f),
      clients: { claim: async () => {} },
      skipWaiting: () => now.started++,
    };
  class Ask {
    url: string;
    constructor(path: string) {
      this.url = new URL(path, SITE).href;
    }
  }
  new Function('self', 'caches', 'fetch', 'Request', 'location', 'navigator', source())(
    ...[self, caches, ask, Ask, new URL(SITE), { userAgent }],
  );
  /** Tells the worker of something, and gives its answer. `after` is done when all it waits for is. */
  const tell = (name: string, more: object = {}) => {
    const waits: Promise<unknown>[] = [];
    let answer: Promise<Response> | undefined;
    heard[name]!({
      ...more,
      waitUntil: (p: Promise<unknown>) => waits.push(p),
      respondWith: (p: Promise<Response>) => (answer = p),
    });
    return { answer, after: async () => void (await Promise.all(waits)) };
  };
  return {
    asked,
    now,
    files: () => [...store.entries()].find(([k]) => k.startsWith('exfin-'))?.[1],
    /** The addresses that the browser does not leave to the worker alone, and where it gets them instead. */
    direct: [] as {
      condition: { requestMode: string; urlPattern: URLPattern };
      source: string | { cacheName: string };
    }[],
    async start() {
      await tell('install', { addRoutes: async (r: any) => void this.direct.push(...r) }).after();
      await tell('activate').after();
    },
    /** A page says which version it is. The worker answers whether it is the same. */
    async page(name: string) {
      let same: unknown;
      await tell('message', { data: { page: name }, ports: [{ postMessage: (x: unknown) => (same = x) }] }).after();
      return same;
    },
    visit: (path = '') => tell('fetch', { request: { url: SITE + path, method: 'GET', mode: 'navigate' } }),
  };
}
const online = (path: string) => new Response(path === '/' ? PAGE : path, { headers: RULES }),
  offline = () => Promise.reject(new TypeError('no connection'));
test('the page comes from the device, with its rules', async () => {
  const w = worker(online);
  await w.start();
  const before = w.asked.length,
    r = await w.visit().answer!;
  expect(await r.text()).toBe(PAGE);
  expect(r.headers.get('Content-Security-Policy')).toBe("default-src 'self'");
  expect(w.asked.length).toBe(before);
});
test('Chrome is told where the page is, so it needs no worker for it', async () => {
  const w = worker(online);
  await w.start();
  const [r] = w.direct;
  expect(w.direct).toHaveLength(1);
  expect(r!.condition.requestMode).toBe('navigate');
  expect(r!.source).toEqual({ cacheName: expect.stringMatching(/^exfin-/) });
  const handled = ['', '#/accounts', '?from=google#/account', '?x=1', 'assets/index-1.js', 'api/me'];
  expect(handled.map(p => r!.condition.urlPattern.test(SITE + p))).toEqual([true, true, false, false, false, false]);
});
test('Safari asks the server and the worker, never only the place where the page is kept', async () => {
  // Once it was closed completely, Safari finds nothing there. ExFin then did not open without a connection.
  const w = worker(online, SAFARI);
  await w.start();
  expect(w.direct.map(r => r.source)).toEqual(['race-network-and-fetch-handler']);
});
test('a version starts without being asked only for a page that is this version already', async () => {
  const w = worker(online);
  await w.start();
  expect(await w.page('index-0.js')).toBe(false);
  expect(await w.page('1.js')).toBe(false);
  expect(w.now.started).toBe(0);
  expect(await w.page('index-1.js')).toBe(true);
  expect(w.now.started).toBe(1);
});
test('back from Google, the server answers', async () => {
  // Safari stops the worker when memory is low, even while it hands over the page. That page would never come.
  const w = worker(online);
  await w.start();
  expect(w.visit('?from=google').answer).toBeUndefined();
  expect(w.visit('?other=1').answer).toBeDefined();
});
test('files that the browser has thrown away come from the server, and are kept again', async () => {
  let connected = true;
  const w = worker(p => (connected ? online(p) : offline()));
  await w.start();
  const all = [...w.files()!.keys()].sort();
  expect(all).toContain('/since');
  w.files()!.clear();
  const v = w.visit();
  expect(await (await v.answer!).text()).toBe(PAGE);
  await v.after();
  expect([...w.files()!.keys()].sort()).toEqual(all);
  connected = false;
  expect(await (await w.visit().answer!).text()).toBe(PAGE);
});
test('files of another version are not mixed in', async () => {
  let page = PAGE;
  const w = worker(p => (p === '/' ? new Response(page) : online(p)));
  await w.start();
  w.files()!.clear();
  page = '<script src="./assets/index-2.js">';
  const v = w.visit();
  expect(await (await v.answer!).text()).toBe(page);
  await v.after();
  expect(w.files()?.size ?? 0).toBe(0);
});
