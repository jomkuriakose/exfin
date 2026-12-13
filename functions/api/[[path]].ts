import { handle, type Env } from '../../server/app';

export const onRequest = (c: { request: Request; env: Env }) => handle(c.request, c.env);
