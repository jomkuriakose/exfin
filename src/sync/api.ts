/** Talks to ExFin's server. Only encrypted data and scrambled names go in. */
export class Offline extends Error {}
export class ServerError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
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
