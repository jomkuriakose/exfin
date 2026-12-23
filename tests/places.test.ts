/** The search in the menu: it knows every page, and finds pages and their parts. */
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { findPlaces, PLACES, type MenuPage } from '../src/lib/places';

const MENU = [
  ...readFileSync('src/App.tsx', 'utf8')
    .match(/const NAV[^=]*= \[([\s\S]*?)\n\];/)![1]
    .matchAll(/\['([^']+)', '([^']+)', '([^']+)'\]/g),
].map(m => m.slice(1) as MenuPage);
const say = (text: string, menu = MENU) =>
  findPlaces(menu, text).map(f => (f.place ? `${f.page[1]}: ${f.place.name}` : f.page[1]));

it('has a list for every page in the menu, and for no other', () => {
  expect(MENU.length).toBeGreaterThan(20);
  expect(Object.keys(PLACES).sort()).toEqual(MENU.map(m => m[0]).sort());
  for (const [page, list] of Object.entries(PLACES))
    expect(new Set(list.map(p => p.name)).size, page).toBe(list.length);
});
it('a page comes with everything on it, a part comes below its page', () => {
  expect(say('secur')).toEqual([
    'Security',
    'Security: Recovery words',
    'Security: App lock',
    'Security: What is protected',
  ]);
  expect(say('EXCHANGE rate')).toEqual(['Settings', 'Settings: Currency']);
  expect(say('fingerprint')).toEqual(['Security', 'Security: App lock']);
  expect(say('settings alerts')).toEqual(['Settings', 'Settings: Alerts']);
  expect(say('zebra')).toEqual([]);
});
it('puts a page with that name first, and leaves out pages that are not in the menu', () => {
  expect(say('back')[0]).toBe('Backup');
  expect(say('gst')[0]).toBe('GST');
  expect(
    say(
      'add rule',
      MENU.filter(m => m[0] !== 'rules'),
    ),
  ).toEqual([]);
  // Safari and Firefox can't save to a folder.
  expect(findPlaces(MENU, 'dropbox', ['wide'])).toEqual([]);
  // Phones have no button for adding several at once.
  expect(findPlaces(MENU, 'several')).toHaveLength(2);
  expect(findPlaces(MENU, 'several', ['folder'])).toEqual([]);
});
