/** Shared by the parts of the server. */
export interface Statement {
  bind(...v: unknown[]): Statement;
  first<T>(): Promise<T | null>;
  all<T>(): Promise<{ results: T[] }>;
  run(): Promise<unknown>;
}
export interface Database {
  prepare(sql: string): Statement;
  batch(s: Statement[]): Promise<{ results: any[] }[]>;
}
/** The part of Cloudflare R2 that ExFin uses: a private store for receipts, which are encrypted on the device. */
export interface FileStore {
  put(key: string, value: string): Promise<unknown>;
  get(key: string): Promise<{ text(): Promise<string> } | null>;
  delete(keys: string | string[]): Promise<unknown>;
  list(o: { prefix: string; cursor?: string; limit?: number }): Promise<{
    objects: { key: string }[];
    truncated: boolean;
    cursor?: string;
  }>;
}
/** How many of the keys in ?2 are not in the table yet. Reads only those keys, however much the owner ?1 has. */
export const newKeys = (table: 'records' | 'shared', owner: 'user' | 'space') =>
  `(SELECT count(DISTINCT value) FROM json_each(?2)
    WHERE NOT EXISTS (SELECT 1 FROM ${table} WHERE ${owner} = ?1 AND k = value))`;
/** Rows in one reply. */
export const PAGE = 300;

export class Refused extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
/** Base64 of at most `max` characters. */
export const coded = (v: unknown, max: number): string => {
  if (typeof v !== 'string' || !v || v.length > max || !/^[A-Za-z0-9+/]+={0,2}$/.test(v))
    throw new Refused(400, 'Not understood.');
  return v;
};
export const whole = (v: unknown, max = Number.MAX_SAFE_INTEGER): number => {
  if (!Number.isSafeInteger(v) || (v as number) < 0 || (v as number) > max) throw new Refused(400, 'Not understood.');
  return v as number;
};
