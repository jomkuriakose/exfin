/**
 * Holds back anyone who sends far more requests than ExFin ever does. The counts are only in the memory of one server
 * process and last a minute: nothing is stored, and Cloudflare runs many of these at once, so the limits are rough.
 * They stop a broken or greedy program from using up the free plan. Cloudflare itself stops large attacks before them.
 * @module
 */
import { Refused } from './common';

/** Requests in a minute. A first sync with many receipts is the most ExFin itself needs. */
export const LIMITS = { login: 30, address: 1500, account: 600 };
const MAX_KEYS = 20_000;
let minute = 0,
  hits = new Map<string, number>();
/**
 * Counts a request, and refuses it if there were too many.
 * @param kind which limit
 * @param who an address or an account
 */
export function limit(kind: keyof typeof LIMITS, who: string, now = Date.now()) {
  const m = Math.floor(now / 60_000);
  if (m !== minute || hits.size > MAX_KEYS) {
    minute = m;
    hits = new Map();
  }
  const k = `${kind}/${who}`,
    n = (hits.get(k) ?? 0) + 1;
  hits.set(k, n);
  if (n > LIMITS[kind]) throw new Refused(429, 'Too many requests. ExFin tries again in a minute.');
}
