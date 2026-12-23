/**
 * A clock. Cloudflare Pages can't start anything by itself, so this small Worker asks ExFin every few minutes to wake
 * the devices that have a reminder due. It has no access to the database and knows no secret.
 * @module
 */
interface Env {
  /** ExFin's address, such as https://exfin.pages.dev */
  APP: string;
}
/** Asks once, and again while there is more than one request can send. */
export async function ask(app: string, get: typeof fetch = fetch): Promise<number> {
  for (let n = 1; ; n++) {
    const r = await get(`${app}/api/wake`, { method: 'POST' });
    if (!r.ok) throw new Error(`ExFin answered ${r.status}.`);
    if (!((await r.json()) as { more: boolean }).more || n === 20) return n;
  }
}
/** What Cloudflare runs, as often as wake/wrangler.toml says. */
export default {
  /** Asks ExFin once. */
  scheduled: async (_: unknown, env: Env) => void (await ask(env.APP)),
};
