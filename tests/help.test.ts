/** The Help page names buttons and pages. These tests notice when one of them is renamed. */
import { readdirSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { findHelp, HELP } from '../src/lib/help';

const topics = HELP.flatMap(h => h.topics),
  code = ['src/App.tsx', ...['pages', 'ui'].flatMap(d => readdirSync(`src/${d}`).map(f => `src/${d}/${f}`))]
    .filter(f => !f.endsWith('pages/help.tsx'))
    .map(f => readFileSync(f, 'utf8'))
    .join('\n')
    // How Prettier writes a space at the end of a line.
    .replaceAll("{' '}", ' ')
    .replace(/\s+/g, ' ');
it('help: every button and page it names exists, letter for letter', () => {
  const names = topics.flatMap(t => t.points.flatMap(p => p.split('**').filter((_, i) => i % 2)));
  expect(names.length).toBeGreaterThan(50);
  const missing = names.filter(n => {
    const at = (a: string, b: string) => code.includes(a + n + b);
    // As text between tags (perhaps after an icon or with spaces), or as a text in the code.
    return !(at('>', '<') || at('> ', ' <') || at('> ', '<') || at('"', '"') || at("'", "'") || at('/> ', ' <'));
  });
  expect(missing).toEqual([]);
});
it('help: every link goes to a page in the menu, under its own name', () => {
  const menu = readFileSync('src/App.tsx', 'utf8');
  for (const t of topics) if (t.to) expect(menu, t.id).toContain(`['${t.to[0]}', '${t.to[1]}', `);
  expect(new Set(topics.map(t => t.id)).size).toBe(topics.length);
  for (const t of topics) for (const p of t.points) expect(p.split('**').length % 2, p).toBe(1);
});
it('help: the search finds topics by all words, in any order', () => {
  const ids = (s: string) => findHelp(s).flatMap(h => h.topics.map(t => t.id));
  expect(ids('')).toHaveLength(topics.length);
  expect(ids('DRIVE google newest')).toEqual(['backup']);
  expect(ids('birthday')).toEqual(['activities']);
  expect(ids('zebra')).toEqual([]);
});
