/**
 * Shared by the parts of the server.
 * @module
 */
/** A database request with its values. The same as Cloudflare D1's, so tests can use another database. */
export interface Statement {
  /** Fills in the values. They never become part of the SQL text. */
  bind(...v: unknown[]): Statement;
  /** The first row, or null. */
  first<T>(): Promise<T | null>;
  /** All rows. */
  all<T>(): Promise<{ results: T[] }>;
  /** Runs it, without rows. */
  run(): Promise<unknown>;
}
/** The part of Cloudflare D1 that ExFin uses. */
export interface Database {
  /** Prepares a request. */
  prepare(sql: string): Statement;
  /** Runs several requests as one: all succeed, or nothing changes. */
  batch(s: Statement[]): Promise<{ results: any[]; meta?: { size_after?: number } }[]>;
}
/** A file from the store. */
export interface StoredFile {
  /** What is in it. */
  text(): Promise<string>;
}
/** The part of Cloudflare R2 that ExFin uses: a private store for receipts, which are encrypted on the device. */
export interface FileStore {
  /** Saves a file, replacing one of the same name. */
  put(key: string, value: string): Promise<unknown>;
  /** Opens a file. Null when there is none. */
  get(key: string): Promise<StoredFile | null>;
  /** Deletes files. */
  delete(keys: string | string[]): Promise<unknown>;
  /** The files whose names start with `prefix`, up to 1,000 at a time. */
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

/**
 * Ends a request with an error that the app may show.
 * @param status the HTTP code
 */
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
/**
 * Checks a whole number from a request.
 * @param max the largest allowed
 */
export const whole = (v: unknown, max = Number.MAX_SAFE_INTEGER): number => {
  if (!Number.isSafeInteger(v) || (v as number) < 0 || (v as number) > max) throw new Refused(400, 'Not understood.');
  return v as number;
};
