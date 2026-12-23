/**
 * ExFin's app and server on your own computer or a rented one, in place of Cloudflare: Node, one database file and a
 * folder for receipts. It answers with the same code as the published ExFin (app.ts).
 * @module
 */
import { mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { handle, type Env } from './app';
import { wake } from './push';
import type { Database, FileStore, Statement } from './common';

/** SQLite with the requests of Cloudflare D1. */
export function database(sql: DatabaseSync): Database {
  type Step = Statement & { now(): unknown[] };
  const prepare = (q: string, args: unknown[] = []): Step => {
    const rows = () => sql.prepare(q).all(...(args as SQLInputValue[]));
    return {
      bind: (...a) => prepare(q, a),
      now: rows,
      first: async <T>() => (rows()[0] as T | undefined) ?? null,
      all: async <T>() => ({ results: rows() as T[] }),
      run: async () => rows(),
    };
  };
  return {
    prepare: q => prepare(q),
    // Nothing else can come between: SQLite answers at once, and there is one process.
    batch: async steps => {
      sql.exec('BEGIN IMMEDIATE');
      try {
        const out = steps.map(s => ({ results: (s as Step).now() }));
        sql.exec('COMMIT');
        const [p] = sql.prepare('SELECT page_count * page_size AS n FROM pragma_page_count, pragma_page_size').all();
        return out.map(o => ({ ...o, meta: { size_after: p.n as number } }));
      } catch (e) {
        sql.exec('ROLLBACK');
        throw e;
      }
    },
  };
}
/**
 * Brings the tables up to date. Each file in `folder` runs once, in order, and completely or not at all.
 * @returns the names of those that ran
 */
export function migrate(sql: DatabaseSync, folder: string): string[] {
  sql.exec('CREATE TABLE IF NOT EXISTS migrations_done (name TEXT PRIMARY KEY, at INTEGER NOT NULL)');
  const done = new Set(
      sql
        .prepare('SELECT name FROM migrations_done')
        .all()
        .map(r => r.name),
    ),
    todo = readdirSync(folder)
      .filter(f => f.endsWith('.sql') && !done.has(f))
      .sort();
  for (const f of todo) {
    sql.exec('BEGIN IMMEDIATE');
    try {
      sql.exec(readFileSync(join(folder, f), 'utf8'));
      sql.prepare('INSERT INTO migrations_done VALUES (?, ?)').run(f, Date.now());
      sql.exec('COMMIT');
    } catch (e) {
      sql.exec('ROLLBACK');
      throw e;
    }
  }
  return todo;
}
/** A folder with the requests of Cloudflare R2. Names are ACCOUNT/RECEIPT/PART, made by app.ts. */
export function folder(root: string): FileStore {
  const base = resolve(root),
    at = (key: string) => {
      const p = resolve(base, key);
      if (!p.startsWith(base + sep) || !/^[\w=/-]+$/.test(key)) throw new Error('Not a name for a receipt.');
      return p;
    },
    gone = (e: NodeJS.ErrnoException) => {
      if (e.code !== 'ENOENT') throw e;
    };
  return {
    // Written beside and then renamed, so that a power cut leaves no half file under the real name.
    put: async (key, value) => {
      const p = at(key);
      await mkdir(resolve(p, '..'), { recursive: true });
      const beside = `${p}.${crypto.randomUUID()}.new`;
      await writeFile(beside, value);
      await rename(beside, p);
    },
    get: async key => {
      const v = await readFile(at(key), 'utf8').catch(gone);
      return v === undefined ? null : { text: async () => v };
    },
    delete: async keys => {
      for (const k of [keys].flat()) await rm(at(k), { force: true });
    },
    list: async ({ prefix }) => {
      const dir = prefix.replace(/\/$/, ''),
        names = (await readdir(at(dir), { recursive: true, withFileTypes: true }).catch(gone)) ?? [];
      return {
        objects: names
          .filter(f => f.isFile() && !f.name.endsWith('.new'))
          .map(f => ({
            key: `${dir}/${join(f.parentPath, f.name)
              .slice(at(dir).length + 1)
              .split(sep)
              .join('/')}`,
          })),
        truncated: false,
      };
    },
  };
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain; charset=utf-8',
};
interface Page {
  body: Buffer;
  headers: Record<string, string>;
}
/** The app's files, read once at the start. Only these can be asked for, so no address can reach another file. */
export function pages(root: string): Map<string, Page> {
  // The same rules that Cloudflare follows: an address, then its headers, indented.
  const rules: { path: string; headers: [string, string][] }[] = [];
  for (const l of readFileSync(join(root, '_headers'), 'utf8').split('\n')) {
    if (/^\//.test(l)) rules.push({ path: l.trim(), headers: [] });
    else if (l.includes(':')) {
      const i = l.indexOf(':');
      rules.at(-1)?.headers.push([l.slice(0, i).trim(), l.slice(i + 1).trim()]);
    }
  }
  const out = new Map<string, Page>();
  for (const f of readdirSync(root, { recursive: true }) as string[]) {
    const full = join(root, f);
    if (!statSync(full).isFile() || f.startsWith('_') || /(^|\/)\./.test(f)) continue;
    const path = `/${f.split(sep).join('/')}`,
      headers = Object.fromEntries(
        rules
          .filter(r => (r.path.endsWith('*') ? path.startsWith(r.path.slice(0, -1)) : r.path === path))
          .flatMap(r => r.headers),
      );
    out.set(path, {
      body: readFileSync(full),
      headers: {
        'Cache-Control': 'no-cache',
        ...headers,
        'Content-Type': TYPES[extname(f)] ?? 'application/octet-stream',
      },
    });
  }
  const start = out.get('/index.html');
  if (!start) throw new Error(`There is no built app in ${root}. Run npm run build first.`);
  out.set('/', start);
  return out;
}

/** What the server needs to know. start.ts reads it from the environment. */
export interface Options {
  /** The built app. */
  app: string;
  migrations: string;
  /** Where the database and the receipts are kept. */
  data: string;
  port: number;
  /** The address people type, such as https://money.example.com. Google sends them back there. */
  address: string;
  /** Another program, such as Caddy, stands in front and says who is asking. Never set it without one. */
  proxy?: boolean;
  env: Omit<Env, 'DB' | 'FILES'>;
}
/** ExFin, while it runs. */
export interface Running {
  server: Server;
  /** Finishes what it is doing, then closes the database. */
  stop: () => Promise<void>;
  /** The changes to the database's tables that this start made. */
  updated: string[];
}
const MOST = 2_100_000; // a little above app.ts, which gives the better message
async function read(req: IncomingMessage): Promise<Buffer | null> {
  const parts: Buffer[] = [];
  let n = 0;
  for await (const p of req as AsyncIterable<Buffer>) {
    n += p.length;
    if (n > MOST) return null;
    parts.push(p);
  }
  return Buffer.concat(parts);
}
/**
 * Starts ExFin.
 * @returns the running server
 */
export async function serve(o: Options): Promise<Running> {
  const origin = new URL(o.address).origin,
    files = pages(o.app);
  mkdirSync(o.data, { recursive: true, mode: 0o700 });
  const sql = new DatabaseSync(join(o.data, 'exfin.db'));
  sql.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000');
  const updated = migrate(sql, o.migrations),
    env: Env = { ...o.env, DB: database(sql), FILES: folder(join(o.data, 'receipts')) };

  const server = createServer(async (req, res) => {
    try {
      // The address in the request is only a path here, whatever its Host header claims.
      const url = new URL((req.url ?? '/').replace(/^\/*/, '/'), origin);
      if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
        const headers = new Headers();
        for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v);
        // Caddy adds the address it saw at the end. What comes before could be invented by the sender.
        const seen = o.proxy ? headers.get('X-Forwarded-For')?.split(',').at(-1)?.trim() : req.socket.remoteAddress;
        headers.delete('CF-Connecting-IP');
        if (seen) headers.set('CF-Connecting-IP', seen);
        const get = req.method === 'GET' || req.method === 'HEAD',
          body = get ? undefined : await read(req);
        if (body === null) return void res.writeHead(413, { Connection: 'close' }).end();
        const a = await handle(
            new Request(url, { method: req.method, headers, body: body && new Uint8Array(body) }),
            env,
            () => {}, // it goes on by itself: this process stays awake
          ),
          out: Record<string, string | string[]> = Object.fromEntries(a.headers);
        if (a.headers.getSetCookie().length) out['set-cookie'] = a.headers.getSetCookie();
        return void res.writeHead(a.status, out).end(Buffer.from(await a.arrayBuffer()));
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') return void res.writeHead(405).end();
      const f = files.get(url.pathname);
      if (!f) return void res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
      res
        .writeHead(200, { ...f.headers, 'Content-Length': f.body.length })
        .end(req.method === 'HEAD' ? undefined : f.body);
    } catch (e) {
      console.error('request failed', (e as Error)?.name); // never the message: it may quote data
      if (!res.headersSent) res.writeHead(400);
      res.end();
    }
  });
  server.requestTimeout = 60_000;
  server.headersTimeout = 20_000;
  await new Promise<void>((ok, no) => server.once('error', no).listen(o.port, ok));
  // Reminders. On Cloudflare the small Worker in wake/ does this.
  const clock = setInterval(() => void wake(env.DB!, env, new URL(origin)).catch(() => {}), 5 * 60_000);
  clock.unref();
  return {
    server,
    updated,
    stop: async () => {
      server.closeIdleConnections();
      await new Promise(done => server.close(done));
      sql.close();
    },
  };
}
