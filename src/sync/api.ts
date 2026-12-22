/**
 * Talks to ExFin's server. Only encrypted data and scrambled names go in.
 * @module
 */
import { CHOSE_OFFLINE, network } from '../data/network';

/** The server could not be reached, or the person chose to work offline. */
export class Offline extends Error {}
/** The server refused. `status` is the HTTP code, and the message can be shown. */
export class ServerError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
/**
 * Sends a request to ExFin's server.
 * @param path without /api
 * @throws Offline or ServerError
 */
export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  if (network() === 'offline') throw new Offline(CHOSE_OFFLINE);
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: method === 'GET' ? {} : { 'X-ExFin': '1' },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    throw new Offline('Could not reach ExFin’s server.');
  }
  // A host without the server part answers with a page.
  const reply = res.headers.get('Content-Type')?.includes('json') ? await res.json().catch(() => null) : null;
  if (!reply) throw new ServerError(res.ok ? 404 : res.status, 'Login is not available at this address.');
  if (!res.ok) throw new ServerError(res.status, reply.error ?? 'The server had a problem. Try again later.');
  return reply as T;
}
/** Who is signed in on this device. */
export interface Me {
  ready: boolean;
  /** The account's random ID. Null when not signed in. */
  user: string | null;
  joined: boolean;
  /** Whether a first device has set the account up. */
  account: boolean;
  email?: string;
  /** Signed in with Google in the last few minutes. */
  fresh?: boolean;
}
/** Asks the server who is signed in. Also works on a host without the server part. */
export const whoAmI = () =>
  api<Me>('GET', '/me').catch((e): Me => {
    if (e instanceof ServerError && e.status === 404)
      return { ready: false, user: null, joined: false, account: false };
    throw e;
  });
/** Never finishes: the page is on its way out, and anything done after this, such as closing a dialog, could stop it. */
export const signInWithGoogle = () => {
  location.assign('/api/auth/google');
  return new Promise<never>(() => {});
};
