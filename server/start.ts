/**
 * Starts ExFin on your own computer, with settings from the environment. See "Host it yourself" in the README.
 * @module
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { serve } from './node';

const e = process.env,
  data = e.DATA || './data',
  port = Number(e.PORT || 8080),
  address = e.ADDRESS || `http://localhost:${port}`;
/** Made once and kept with the data. Without it, nobody's account would be found again. */
function secret() {
  if (e.AUTH_SECRET) return e.AUTH_SECRET;
  const f = join(data, 'auth-secret');
  mkdirSync(data, { recursive: true, mode: 0o700 });
  if (!existsSync(f))
    writeFileSync(f, Buffer.from(crypto.getRandomValues(new Uint8Array(48))).toString('base64'), { mode: 0o600 });
  return readFileSync(f, 'utf8').trim();
}
const { stop, updated } = await serve({
  app: e.APP || './dist',
  migrations: e.MIGRATIONS || './migrations',
  data,
  port,
  address,
  proxy: e.PROXY === '1',
  env: {
    GOOGLE_CLIENT_ID: e.GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET: e.GOOGLE_CLIENT_SECRET,
    AUTH_SECRET: secret(),
    MAX_USERS: e.MAX_USERS,
    ADMIN_EMAILS: e.ADMIN_EMAILS,
    OPERATOR: e.OPERATOR,
    COFFEE: e.COFFEE,
    GOOGLE_STANDIN: e.GOOGLE_STANDIN,
  },
});
if (updated.length) console.log(`Database updated: ${updated.join(', ')}`);
console.log(`ExFin is at ${address}${e.GOOGLE_CLIENT_ID ? '' : ', without login'}`);
for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, () => void stop().then(() => process.exit(0)));
