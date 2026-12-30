import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { DESIGNS, PAGE, strip, UNTINTED } from './src/lib/designs.ts';
import { releases } from './src/lib/releases.ts';

/** Host settings, not app files. Hosts do not serve _headers, and one missing file would stop the whole offline install. */
const NOT_CACHED = ['_headers', '_routes.json', '404.html', '.DS_Store'];
const notes = releases(readFileSync('CHANGELOG.md', 'utf8')),
  NOTES = 'notes.json';
/** The message is empty, so what it is about comes from here. A device keeps the times it asked to be woken at in the cache
 *  'wake' (src/sync/push.ts): if one has passed, the message is a reminder. Otherwise a friend changed something.
 *  Browsers insist that every message from the server shows a notification, so one is shown and closed again if ExFin is open.
 *  ignoreVary matters: hosts that send "Vary: Origin" would otherwise miss the cache for module scripts.
 *  While a release spreads over the host's servers, one may still send the page of the version before. Keeping that
 *  would make the update do nothing, so it is tried again, and otherwise left for the next visit.
 *  Files in assets/ have a name made from their contents. One that the version before had too is taken from its cache,
 *  and one that the page has just loaded comes from the browser's. The server is asked about the icons and other small
 *  files, but sends only those that have changed ('no-cache'). The page itself is always loaded anew ('reload').
 *  A browser can empty the cache of a version that is in use, as Safari's engine does in a private window when memory is
 *  low. When the page is missing, the server is asked, and all files are taken in again.
 *  Low memory also makes Safari stop a worker that no open page uses yet, even while it hands over the page. That page then
 *  never comes. So in Safari the server is asked for the page at the same time as the worker, and the first answer counts
 *  (addRoutes). Without a connection that is the worker's. After a release, it can be the page of the new version, which
 *  then takes itself in (src/ui/update.ts). Chrome opens the page it has kept, without the worker. Safari can do that only
 *  while ExFin is open: otherwise it finds nothing there, and doesn't look for a new version either. The server marks the
 *  address people return to from Google with "from", and answers that one itself, also for older browsers.
 *  It also holds the keys while a page is refreshed. It must let go of them soon: a new version can't start while the
 *  worker of the one before is still waiting for something.
 *  Emits sw.js with the list of files this build needs, so the installed app opens offline. */
const serviceWorker = () => ({
  name: 'exfin-sw',
  apply: 'build' as const,
  generateBundle(this: any, _: unknown, bundle: Record<string, any>) {
    const files = [
      './',
      ...Object.keys(bundle).filter(f => !/\.map$|^index\.html$|^manifest-/.test(f)),
      ...readdirSync('public').filter(f => !NOT_CACHED.includes(f)),
      NOTES,
    ];
    // Kept with the version it belongs to, so it can be read before that version is started, also offline.
    this.emitFile({ type: 'asset', fileName: NOTES, source: JSON.stringify(notes) });
    // The file the page starts with. Its name changes with every version.
    const first = Object.values(bundle).find((b: any) => b.isEntry)!.fileName;
    const version = createHash('sha256')
      .update(
        Object.values(bundle)
          .map((b: any) => b.code ?? b.source ?? '')
          .join(),
      )
      .digest('hex')
      .slice(0, 12);
    this.emitFile({
      type: 'asset',
      fileName: 'sw.js',
      source: `
// What a message from the server was about, if it was an account. Reminders and shared bills are known without asking.
const WHY = {
  ask: ['Someone asks for an account on your ExFin server. Open it to decide.', 'admin'],
  yes: ['You were approved. Open ExFin to move everything online.', 'account'],
  no: ['Your request for an ExFin account was not approved. You can go on using ExFin offline.', 'account'],
};
const why = () => fetch('/api/push/why', { method: 'POST', headers: { 'X-ExFin': '1' }, signal: AbortSignal.timeout(4000) }).then(r => r.json()).then(r => WHY[r.why], () => undefined);
const CACHE = 'exfin-${version}', FILES = ${JSON.stringify(files)}, FIRST = '${first}';
const sleep = ms => new Promise(done => setTimeout(done, ms));
const stamp = async () => (await caches.open(CACHE)).put('./since', new Response(String(Date.now())));
// Takes in the files of this version: all of them, or none.
const fill = async () => {
  try {
    const c = await caches.open(CACHE);
    await Promise.all(FILES.map(async f => {
      const asset = f.startsWith('assets/'), had = asset && await caches.match(f, { ignoreVary: true });
      return had ? c.put(f, had) : c.add(new Request(f, asset ? {} : { cache: f === './' ? 'reload' : 'no-cache' }));
    }));
    if (!(await (await c.match('./')).text()).includes(FIRST)) throw new Error('The page is of another version.');
  } catch (e) {
    await caches.delete(CACHE);
    throw e;
  }
};
// The mark "from" and other questions in the address are left to 'fetch' below, and so is everything in an older browser.
const direct = async e => {
  try {
    const urlPattern = new URLPattern({ pathname: new URL('./', location).pathname, search: '' }), chrome = /Chrom(e|ium)/.test(navigator.userAgent);
    await e.addRoutes([{ condition: { requestMode: 'navigate', urlPattern }, source: chrome ? { cacheName: CACHE } : 'race-network-and-fetch-handler' }]);
  } catch {}
};
self.addEventListener('install', e => e.waitUntil((async () => {
  await direct(e);
  for (let left = 4; ; left--) {
    try {
      return await fill();
    } catch (e) {
      if (!left) throw e;
      await sleep(2000);
    }
  }
})()));
// What a page needs to stay open while it is refreshed, encrypted, for a few seconds and in memory only (src/data/lock.ts).
const kept = new Map();
const letGo = t => { const k = kept.get(t); kept.delete(t); k?.done(); return k; };
self.addEventListener('message', e => {
  const m = e.data;
  if (m === 'update') self.skipWaiting();
  else if (m?.page) {
    // The page on screen is this version already, so nobody has to agree to it.
    const same = FIRST.endsWith('/' + m.page);
    if (same) self.skipWaiting();
    e.ports[0].postMessage(same);
  } else if (m === 'locked') [...kept.keys()].forEach(letGo);
  else if (m?.keep) e.waitUntil(new Promise(done => { kept.set(m.keep, { box: m.box, used: m.used, done }); setTimeout(() => letGo(m.keep), 10000); }));
  else if (m?.drop) letGo(m.drop);
  else if (m?.take) e.waitUntil((async () => {
    for (let i = 0; i < 10 && !kept.has(m.take); i++) await sleep(100);
    const k = letGo(m.take);
    e.ports[0].postMessage(k ? { box: k.box, used: k.used } : null);
  })());
});
// The version in use before this one stays until the next. An iPhone can start this version while the installed app is
// still opening with the page of the one before, which then asks for its own files. The server has them no more.
self.addEventListener('activate', e => e.waitUntil((async () => {
  const old = (await caches.keys()).filter(k => k.startsWith('exfin-') && k !== CACHE);
  const used = await Promise.all(old.map(async k => Number(await (await (await caches.open(k)).match('./since'))?.text()) || 0)), last = Math.max(...used);
  await Promise.all(old.filter((_, i) => last && used[i] !== last).map(k => caches.delete(k)));
  await stamp();
  await self.clients.claim();
})()));
let filling;
// Takes in the files again if they are gone. Without a connection that fails, and the next visit tries it.
const refill = () => (filling ??= (async () => {
  if (await (await caches.open(CACHE)).match('./')) return;
  await fill();
  await stamp();
})().catch(() => {}).finally(() => (filling = undefined)));
const server = e => {
  // Not for long: a new version can't start while this one is waiting for something.
  e.waitUntil(Promise.race([refill(), sleep(10000)]));
  return fetch(e.request);
};
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/')) return;
  const page = e.request.mode === 'navigate';
  if (page && u.searchParams.has('from')) return;
  const how = { ignoreSearch: true, ignoreVary: true };
  e.respondWith((async () =>
    (await (await caches.open(CACHE)).match(page ? './' : e.request, how)) ||
    (u.pathname.includes('/assets/') && (await caches.match(e.request, how))) || // of the version before
    server(e))());
});
self.addEventListener('push', e => e.waitUntil((async () => {
  const open = (await self.clients.matchAll({ type: 'window' })).filter(c => c.visibilityState === 'visible'), inUse = open.some(c => c.focused);
  const c = await caches.open('wake'), now = Date.now(), at = (await (await c.match('./at'))?.json()) ?? [], due = at.some(t => t <= now);
  if (due) await c.put('./at', new Response(JSON.stringify(at.filter(t => t > now))));
  const asked = await why(), list = [
    ...(asked ? [['access', asked[0], asked[1]]] : []),
    ...(due ? [['reminder', 'You have a reminder. Open ExFin to see it.']] : []),
  ];
  if (!list.length) list.push(['news', 'There is something new in the bills you share.']);
  for (const [tag, body, data] of list) await self.registration.showNotification('ExFin', { body, tag, data, icon: './icon-192.png', silent: inUse, renotify: !inUse });
  for (const [tag] of list) open.forEach(c => c.postMessage(tag));
  if (!inUse) return;
  for (const [tag] of list) (await self.registration.getNotifications({ tag })).forEach(n => n.close());
})()));
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(cs => {
    const go = e.notification.data;
    if (!cs[0]) return self.clients.openWindow('./#/' + (go || 'notices'));
    if (go) cs[0].postMessage({ go });
    return cs[0].focus();
  }));
});`,
    });
  },
});
/** An install file for each look, so that the strip below the app on Android has its colour. The rest is the same. */
const installFiles = () => ({
  name: 'exfin-install-files',
  apply: 'build' as const,
  generateBundle(this: any) {
    const base = JSON.parse(readFileSync('public/manifest.webmanifest', 'utf8'));
    for (const d of DESIGNS)
      (['light', 'dark'] as const).forEach((mode, i) => {
        for (const own of UNTINTED[d] ? [true, false] : [true]) {
          const { file, colour } = strip(d, mode, own);
          this.emitFile({
            type: 'asset',
            fileName: file,
            source: JSON.stringify({
              ...base,
              theme_color: colour,
              background_color: PAGE[d][i],
              // Each file names itself: that is how ExFin learns which one the installed app has (ui/strip.ts).
              related_applications: [{ platform: 'webapp', url: `./${file}` }],
            }),
          });
        }
      });
  },
});
/** The local preview uses the same security policy as the published app. */
const policy = readFileSync('public/_headers', 'utf8').match(/Content-Security-Policy: (.*)/)![1];
/** The day of the last change, so that building the same code twice gives the same files. */
const changed = () => {
  try {
    return execSync('git log -1 --format=%cs', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
};
export default defineConfig({
  define: {
    __VERSION__: JSON.stringify(JSON.parse(readFileSync('package.json', 'utf8')).version),
    __DATE__: JSON.stringify(changed()),
    __RELEASES__: JSON.stringify(notes),
  },
  base: './',
  build: {
    rolldownOptions: {
      output: {
        // React and Dexie change a few times a year, ExFin often. In a file of their own, they are not loaded again
        // with every new version.
        codeSplitting: { groups: [{ name: 'libraries', test: /node_modules/ }] },
      },
    },
  },
  plugins: [react(), serviceWorker(), installFiles()],
  server: { port: 5199, strictPort: true },
  preview: {
    port: 5198,
    strictPort: true,
    headers: { 'Content-Security-Policy': policy, 'Cross-Origin-Opener-Policy': 'same-origin' },
  },
  // Much of what is tested encrypts on purpose slowly, and a busy computer takes several times as long.
  test: { environment: 'node', setupFiles: ['fake-indexeddb/auto'], testTimeout: 120_000, hookTimeout: 120_000 },
});
