/**
 * What the MCP program remembers between starts: the folder with the backups, and the key that opens them. On a Mac
 * the key is in the Keychain. Elsewhere it is in a file that only this user of the computer can read.
 * @module
 */
import { spawn } from 'node:child_process';
import { chmod, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { b64, unb64, type Bytes } from '../src/crypto/box';
import { Problem } from './open';

/** Where the key goes. */
export interface Safe {
  /** Said to the person after setup. */
  name: string;
  /** Keeps the key, in place of an earlier one. */
  put(key: Bytes): Promise<void>;
  /** The key, or null when there is none. */
  get(): Promise<Bytes | null>;
  /** Forgets the key. */
  drop(): Promise<void>;
}
/** The file with the choices made in setup. */
export const CONFIG = process.env.EXFIN_MCP_HOME
  ? join(process.env.EXFIN_MCP_HOME, 'mcp.json')
  : join(homedir(), '.exfin', 'mcp.json');

const read = async (file: string): Promise<Record<string, unknown>> => {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return {};
  }
};
async function write(file: string, change: Record<string, unknown>) {
  await mkdir(dirname(file), { recursive: true, mode: 0o700 });
  await writeFile(file, JSON.stringify({ ...(await read(file)), ...change }, null, 2), { mode: 0o600 });
  await chmod(file, 0o600); // the mode above counts only for a new file
}
/** A safe in the file itself. */
export const fileSafe = (file = CONFIG): Safe => ({
  name: `${file}, which only you can read on this computer`,
  put: key => write(file, { key: b64(key) }),
  get: async () => {
    const { key } = await read(file);
    return typeof key === 'string' ? unb64(key) : null;
  },
  drop: () => write(file, { key: undefined }),
});
const ITEM = ['-s', 'ExFin MCP', '-a', 'backup key'];
/** Runs macOS's Keychain tool. `input` is not visible to other programs, unlike an argument. */
const security = (args: string[], input = '') =>
  new Promise<{ code: number | null; out: string }>((done, fail) => {
    const p = spawn('/usr/bin/security', args, { stdio: ['pipe', 'pipe', 'ignore'] });
    let out = '';
    p.stdout.on('data', x => (out += x));
    p.on('error', fail);
    p.on('close', code => done({ code, out }));
    p.stdin.end(input);
  });
const keychain: Safe = {
  name: 'your Mac’s Keychain, as “ExFin MCP”',
  async put(key) {
    await security(['-i'], `add-generic-password -U -s "ExFin MCP" -a "backup key" -w "${b64(key)}"\n`);
    if (b64((await this.get()) ?? new Uint8Array()) !== b64(key))
      throw new Problem('The key could not be saved in the Keychain. Unlock your Mac’s login keychain and try again.');
  },
  async get() {
    const { code, out } = await security(['find-generic-password', ...ITEM, '-w']);
    return code === 0 && out.trim() ? unb64(out.trim()) : null;
  },
  async drop() {
    await security(['delete-generic-password', ...ITEM]);
  },
};
/** The safe for this computer. */
export const safe = (): Safe => (process.platform === 'darwin' && !process.env.EXFIN_MCP_HOME ? keychain : fileSafe());

/** Remembers the folder. */
export const keepFolder = (folder: string) => write(CONFIG, { folder });
/** The folder chosen in setup. */
export const keptFolder = async (): Promise<string | undefined> => {
  const { folder } = await read(CONFIG);
  return typeof folder === 'string' ? folder : undefined;
};
/** Forgets everything. */
export async function forget() {
  await safe().drop();
  await rm(CONFIG, { force: true });
}
