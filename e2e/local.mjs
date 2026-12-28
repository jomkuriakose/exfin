/**
 * Runs ExFin with its server on this computer, at http://localhost:5197. Build first (`npm run local` does both).
 * Google is replaced by a page where you type any address, so no Google account or setup is needed.
 * Data is kept in .wrangler/local. With --fresh it starts empty. With --node it uses the server for hosting ExFin
 * yourself (`npm run build:server` first) in place of Cloudflare's.
 */
import { spawn, spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';

const fresh = process.argv.includes('--fresh'),
  own = process.argv.includes('--node'), // the server for hosting ExFin yourself, in place of Cloudflare's
  store = fresh ? '.wrangler/test' : '.wrangler/local',
  wrangler = ['--yes', 'wrangler@4.173.1'];
if (fresh) for (const s of [store, `${store}-node`]) rmSync(s, { recursive: true, force: true });

const people = new Map(),
  pushed = new Map();
createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost:5196'),
    q = url.searchParams;
  if (url.pathname === '/auth') {
    const hidden = ['redirect_uri', 'state', 'nonce', 'scope'].map(
      k => `<input type="hidden" name="${k}" value="${encodeURI(q.get(k) ?? '')}">`,
    );
    res.setHeader('Content-Type', 'text/html');
    res.end(`<!doctype html><meta name="viewport" content="width=device-width"><h1>Stand-in for Google</h1>
      <form action="/yes">${hidden.join('')}<label>Email <input name="email" value="me@example.com"></label>
      <button>Continue</button></form><a href="${encodeURI(q.get('redirect_uri'))}?error=access_denied&state=${encodeURI(q.get('state'))}">Cancel</a>`);
  } else if (url.pathname === '/yes') {
    const code = crypto.randomUUID();
    people.set(code, { email: q.get('email'), nonce: q.get('nonce'), scope: q.get('scope') });
    res.writeHead(302, { Location: `${q.get('redirect_uri')}?code=${code}&state=${q.get('state')}` }).end();
  } else if (url.pathname === '/token') {
    let body = '';
    for await (const c of req) body += c;
    const ask = new URLSearchParams(body),
      who = people.get(ask.get('code')),
      drive = { access_token: 'tok', expires_in: 3599 };
    res.setHeader('Content-Type', 'application/json');
    if (ask.get('refresh_token') === 'lasting') return res.end(JSON.stringify(drive));
    if (ask.get('refresh_token') === 'ended') return res.writeHead(400).end(JSON.stringify({ error: 'invalid_grant' }));
    if (who?.scope.includes('drive'))
      return res.end(JSON.stringify({ ...drive, refresh_token: 'lasting', scope: who.scope }));
    if (!who) return res.writeHead(400).end();
    const claims = {
      iss: 'https://accounts.google.com',
      aud: 'local',
      exp: Date.now() / 1000 + 300,
      sub: who.email,
      email_verified: true,
      ...who,
    };
    res.end(JSON.stringify({ id_token: `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.x` }));
  } else if (url.pathname.startsWith('/push/')) {
    // A stand-in for the service that delivers notifications. GET says what arrived.
    const id = url.pathname.slice(6);
    if (req.method === 'POST') {
      let size = 0;
      for await (const c of req) size += c.length;
      pushed.set(id, [
        ...(pushed.get(id) ?? []),
        { size, signed: /^vapid t=.+, k=.+/.test(req.headers.authorization ?? '') },
      ]);
      res.writeHead(201).end();
    } else res.end(JSON.stringify(pushed.get(id) ?? []));
  } else res.writeHead(404).end();
}).listen(5196, 'localhost');

const made = own
  ? {}
  : spawnSync('npx', [...wrangler, 'd1', 'migrations', 'apply', 'exfin', '--local', '--persist-to', store], {
      stdio: 'inherit',
      env: { ...process.env, CI: '1' },
    });
if (made.status) process.exit(made.status);
const bind = {
  GOOGLE_CLIENT_ID: 'local',
  GOOGLE_CLIENT_SECRET: 'local',
  AUTH_SECRET: 'only-for-this-computer-'.repeat(2),
  ADMIN_EMAILS: 'admin@example.com',
  COFFEE: 'exfin',
  // One run of all browser tests on four kinds of screen signs up more people than the 100 that are the default.
  MAX_USERS: '1000',
  GOOGLE_STANDIN: 'http://localhost:5196',
};
// Most tests are not about asking for access, so in them new people are in at once.
const OPEN = "INSERT OR REPLACE INTO state (k, v) VALUES ('open', '1')";
if (fresh && !own)
  spawnSync('npx', [...wrangler, 'd1', 'execute', 'exfin', '--local', '--persist-to', store, '--command', OPEN], {
    stdio: 'inherit',
    env: { ...process.env, CI: '1' },
  });
const child = own
  ? spawn('node', ['build/server.mjs'], {
      stdio: 'inherit',
      env: { ...process.env, ...bind, PORT: '5197', DATA: `${store}-node`, ADDRESS: 'http://localhost:5197' },
    })
  : spawn(
      'npx',
      [
        ...wrangler,
        ...['pages', 'dev', '--port', '5197', '--persist-to', store],
        ...Object.entries(bind).flatMap(([k, v]) => ['--binding', `${k}=${v}`]),
      ],
      { stdio: 'inherit' },
    );
if (fresh && own) {
  const open = setInterval(() => {
    try {
      const db = new DatabaseSync(`${store}-node/exfin.db`);
      db.exec(OPEN);
      db.close();
      clearInterval(open);
    } catch {
      // The server has not made its tables yet.
    }
  }, 200);
}
child.on('exit', c => process.exit(c ?? 0));
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => child.kill(s));
