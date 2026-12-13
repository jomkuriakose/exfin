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
