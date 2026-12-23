import { handle, type Env } from '../../server/app';

export const onRequest = (c: { request: Request; env: Env; waitUntil: (work: Promise<unknown>) => void }) =>
  handle(c.request, c.env, work => c.waitUntil(work));
