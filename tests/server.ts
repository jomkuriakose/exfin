/** The real server code on a local database, a stand-in for Google, and as many separate devices as a test needs. */
import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import Dexie from 'dexie';
import { IDBFactory } from 'fake-indexeddb';
import { expect, vi } from 'vitest';
import { handle, type Database, type Env, type Statement } from '../server/app';
import type { FileStore } from '../server/common';

export const ORIGIN = 'https://exfin.test';
export function makeServer() {
  const sql = new DatabaseSync(':memory:');
  for (const f of readdirSync('migrations').sort()) sql.exec(readFileSync(`migrations/${f}`, 'utf8'));
  // Most tests are not about asking for access, so new people are in at once.
  sql.exec("INSERT INTO state (k, v) VALUES ('open', '1')");
  const prepare = (q: string, args: any[] = []): Statement & { now(): any[] } => ({
    bind: (...a) => prepare(q, a),
    now: () => sql.prepare(q).all(...args),
    first: async () => (sql.prepare(q).get(...args) as any) ?? null,
    all: async () => ({ results: sql.prepare(q).all(...args) as any[] }),
    run: async () => sql.prepare(q).run(...args),
  });
  const DB: Database = {
    prepare: q => prepare(q),
    batch: async steps => {
      sql.exec('BEGIN');
      try {
        const out = steps.map(s => ({ results: (s as any).now() }));
        sql.exec('COMMIT');
        return out;
      } catch (e) {
        sql.exec('ROLLBACK');
        throw e;
      }
    },
  };
  /** A stand-in for Cloudflare R2, which lists keys in order, a page at a time. */
  const files = new Map<string, string>(),
    FILES: FileStore = {
      put: async (k, v) => files.set(k, v),
      get: async k => (files.has(k) ? { text: async () => files.get(k)! } : null),
      delete: async k => [k].flat().forEach(x => files.delete(x)),
      list: async ({ prefix, cursor, limit = 1000 }) => {
        const keys = [...files.keys()].filter(k => k.startsWith(prefix) && (!cursor || k > cursor)).sort(),
          page = keys.slice(0, limit);
        return { objects: page.map(key => ({ key })), truncated: keys.length > limit, cursor: page.at(-1) };
      },
    };
  const env: Env = {
    DB,
    FILES,
    GOOGLE_CLIENT_ID: 'cid',
    GOOGLE_CLIENT_SECRET: 'sec',
    AUTH_SECRET: 'x'.repeat(40),
    ADMIN_EMAILS: 'boss@example.com, me2@example.com',
  };
  return {
    sql,
    env,
    files,
    sent: [] as string[],
    /** What went to the services that deliver notifications, and what they answer. */
    pushed: [] as { to: string; init: RequestInit }[],
    pushAnswer: 201,
    google: { sub: 'g1', email: 'me@example.com', claims: {} as object },
  };
}
/** The running totals must always be what a full count gives. */
export const totalsAreRight = ({ sql }: Server) =>
  expect(
    sql
      .prepare(
        `SELECT 'user' AS what, entries, (SELECT count(*) FROM records WHERE user = id) AS counted FROM users
         UNION ALL SELECT 'space', entries, (SELECT count(*) FROM shared WHERE space = id) FROM spaces`,
      )
      .all()
      .filter(r => r.entries !== r.counted),
  ).toEqual([]);
/** Every part the database lists is in the file store, and the store holds nothing else. */
export const filesAreRight = ({ sql, files }: Server) => {
  const rows = sql.prepare('SELECT user, k, part, v FROM files').all() as {
      user: string;
      k: string;
      part: number;
      v: string;
    }[],
    key = (r: (typeof rows)[0]) => `${r.user}/${r.k.replace(/\//g, '_').replace(/\+/g, '-')}/${r.part}`;
  expect([...files.keys()].sort()).toEqual(
    rows
      .filter(r => !r.v)
      .map(key)
      .sort(),
  );
};
export type Server = ReturnType<typeof makeServer>;

/** A browser's cookies, and nothing else. */
export class Browser {
  jar = new Map<string, string>();
  online = true;
  constructor(readonly server: Server) {}
  async fetch(url: string, init: RequestInit = {}) {
    if (url.startsWith('https://fcm.googleapis.com/')) {
      this.server.pushed.push({ to: url, init });
      return new Response(null, { status: this.server.pushAnswer });
    }
    if (!this.online) throw new TypeError('Failed to fetch');
    const method = init.method ?? 'GET',
      headers = new Headers(init.headers);
    if (this.jar.size) headers.set('Cookie', [...this.jar].map(([k, v]) => `${k}=${v}`).join('; '));
    if (method !== 'GET' && !headers.has('Origin')) headers.set('Origin', ORIGIN);
    this.server.sent.push(`${url} ${init.body ?? ''}`);
    const res = await handle(
      new Request(new URL(url, ORIGIN), { ...init, headers, signal: undefined }),
      this.server.env,
    );
    for (const c of res.headers.getSetCookie()) {
      const [, k, v] = /^([^=]+)=([^;]*)/.exec(c)!;
      if (v) this.jar.set(k, v);
      else this.jar.delete(k);
    }
    return res;
  }
  /** The trip to Google and back. Returns where the browser ends up. */
  async signIn(change: (q: URLSearchParams) => void = () => {}) {
    const out = new URL((await this.fetch('/api/auth/google')).headers.get('Location')!),
      q = new URLSearchParams({ state: out.searchParams.get('state')!, code: 'abc' });
    vi.stubGlobal('fetch', async (u: string, init: RequestInit) => {
      // Whoever runs the server hears that someone asks.
      if (u.startsWith('https://fcm.googleapis.com/')) return this.fetch(u, init);
      expect(u).toBe('https://oauth2.googleapis.com/token');
      expect(String(init.body)).toContain('code_verifier=');
      const { sub, email, claims } = this.server.google,
        who = {
          iss: 'https://accounts.google.com',
          aud: 'cid',
          exp: Date.now() / 1000 + 60,
          nonce: out.searchParams.get('nonce'),
          sub,
          email,
          email_verified: true,
          ...claims,
        };
      return Response.json({ id_token: `x.${btoa(JSON.stringify(who))}.x` });
    });
    change(q);
    return (await this.fetch(`/api/auth/callback?${q}`)).headers.get('Location');
  }
}

/** One device: its own storage and its own copy of the app's code. Only one may act at a time. */
export async function makeDevice(server: Server) {
  const browser = new Browser(server),
    storage = new IDBFactory();
  const loadApp = async () => {
    vi.resetModules();
    Dexie.dependencies.indexedDB = storage; // read when the app makes its database
    const m = {
      store: await import('../src/data/store'),
      vault: await import('../src/data/vault'),
      outbox: await import('../src/data/outbox'),
      actions: await import('../src/data/actions'),
      engine: await import('../src/sync/engine'),
      account: await import('../src/sync/account'),
      api: await import('../src/sync/api'),
      file: await import('../src/backup/file'),
      drive: await import('../src/backup/drive'),
      newkey: await import('../src/sync/newkey'),
      share: await import('../src/sync/share'),
      shared: await import('../src/data/shared'),
    };
    await m.vault.start();
    await m.store.load();
    return m;
  };
  const dev = {
    browser,
    app: await loadApp(),
    /** As if the page was loaded again. */
    async reload() {
      dev.app = await loadApp();
    },
    use() {
      vi.stubGlobal('fetch', (u: string, i?: RequestInit) => browser.fetch(u, i));
      vi.stubGlobal('location', new URL(`${ORIGIN}/`));
    },
    async sync() {
      dev.use();
      await dev.app.engine.syncNow();
    },
    as(email: string) {
      server.google = { sub: email, email, claims: {} };
      return dev;
    },
    async signIn() {
      expect(await browser.signIn()).toBe('/?from=google#/account');
      dev.use();
      return dev.app.api.whoAmI();
    },
    txs: () =>
      Object.fromEntries(dev.app.store.getData().transactions.map(t => [t.id, t.amount])) as Record<string, number>,
    get data() {
      return dev.app.store.getData();
    },
  };
  return dev;
}
export type Device = Awaited<ReturnType<typeof makeDevice>>;
