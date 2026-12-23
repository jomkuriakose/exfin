/**
 * ExFin for AI apps, over MCP (Model Context Protocol). An AI app on this computer starts this program and asks it
 * questions. It reads the newest backup in a folder, never changes anything, and does not use the network.
 *
 * `setup` asks for the folder and the recovery words, `check` shows what an AI app would get, `forget` removes the key.
 * @module
 */
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, delimiter, isAbsolute, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { version } from '../package.json';
import { forget, keepFolder, keptFolder, safe } from './keep';
import { keyFor, Problem, reader } from './open';
import { build, overview } from './tools';

const say = (s = '') => process.stderr.write(`${s}\n`);
/** Asks in the terminal. A hidden answer is not shown while typing. */
function ask(question: string, hidden = false): Promise<string> {
  return new Promise(done => {
    process.stderr.write(question);
    const io = createInterface({
      input: process.stdin,
      output: hidden ? undefined : process.stderr,
      terminal: true,
      historySize: 0,
    });
    if (hidden) process.stdin.setRawMode(true);
    io.on('SIGINT', () => {
      say();
      process.exit(130);
    });
    io.once('line', a => {
      io.close();
      if (hidden) say();
      done(a.trim());
    });
  });
}
/** Node's address without a version number in it, if there is one, so that updating Node breaks nothing. */
const node = () =>
  (process.env.PATH ?? '')
    .split(delimiter)
    .map(p => join(p, basename(process.execPath)))
    .find(p => {
      try {
        return isAbsolute(p) && realpathSync(p) === realpathSync(process.execPath);
      } catch {
        return false;
      }
    }) ?? process.execPath;
const folderFrom = (typed: string) => resolve(typed.replace(/^~(?=$|[\\/])/, homedir()));

async function setup() {
  if (!process.stdin.isTTY) throw new Problem('Run "setup" yourself in a terminal. It asks for your recovery words.');
  say('This lets AI apps on this computer read your ExFin backups. They can never change your data.');
  say('What an AI app reads is sent to the company behind it, such as Anthropic for Claude.\n');
  const usual = (await keptFolder()) ?? join(homedir(), 'Downloads'),
    folder = folderFrom((await ask(`Folder with your ExFin backups [${usual}]: `)) || usual),
    words = await ask('Your 12 recovery words (not shown while you type): ', true),
    { key, file } = await keyFor(folder, words),
    s = safe();
  await s.put(key);
  await keepFolder(folder);
  say(`\nOpened ${file}.`);
  say(`The key is kept in ${s.name}. Your words are not kept.\n`);
  const me = resolve(process.argv[1]);
  say('For Claude Code, run:');
  say(`  claude mcp add --scope user exfin -- "${node()}" "${me}"\n`);
  say('For Claude Desktop and other apps, add this to their MCP settings:');
  say(JSON.stringify({ mcpServers: { exfin: { command: node(), args: [me] } } }, null, 2));
}
const source = async () => {
  const folder = await keptFolder();
  if (!folder) throw new Problem('ExFin is not set up for AI apps yet. Run this program with "setup" in a terminal.');
  return reader(folder, async () => {
    const key = await safe().get();
    if (!key) throw new Problem('The key to your backups is missing. Run this program with "setup" in a terminal.');
    return key;
  });
};
/** Reads the choices again until setup is done, so the AI app need not be started again. */
function serve() {
  let read: Awaited<ReturnType<typeof source>> | undefined;
  serveStdio(() => build(async () => (read ??= await source())(), version));
}
async function check() {
  const o = await (await source())(),
    v = overview(o.data);
  say(`Newest backup: ${o.file}`);
  say(`Made: ${o.made.toLocaleString()}`);
  say(`${v.accounts.length} accounts and ${v.transactions} transactions can be read.`);
}
const run: Record<string, () => Promise<void> | void> = {
  '': serve,
  setup,
  check,
  forget: async () => {
    await forget();
    say('The key and the folder are forgotten. Remove ExFin from your AI app’s settings too.');
  },
};
const todo = run[process.argv[2] ?? ''];
if (!todo) {
  say('Use: setup, check or forget. An AI app starts it without any of these.');
  process.exitCode = 1;
} else
  Promise.resolve()
    .then(todo)
    .catch(e => {
      say(e instanceof Error ? e.message : String(e));
      process.exitCode = 1;
    });
