/**
 * The book of colours, the jobs its colours get, and the designs.
 * @module
 */
import { readdirSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { BOOK_SIZE, COLOURS, isColours, type ColourSet } from '../src/lib/colours';
import { DESIGNS, seeing, stays, strip, type Seen } from '../src/lib/designs';
import { coloursOf, contrast, DESIGN_INFO, roles, rolesFor } from '../src/lib/looks';
import { COMBINATIONS, WADA } from '../src/lib/wada';
import { clean } from '../src/data/check';

const text = (n: number) => COMBINATIONS[n - 1].map(c => `${c.name} ${c.hex}`).join(', ');

it('has the whole book: 348 combinations of 159 colours', () => {
  expect(COMBINATIONS).toHaveLength(BOOK_SIZE);
  expect(WADA).toHaveLength(159);
  expect(new Set(WADA.map(c => c.name)).size).toBe(159);
  for (const c of WADA) {
    expect(c.hex).toMatch(/^#[0-9a-f]{6}$/);
    expect(c.name).toMatch(/^[A-Z][A-Za-z’ ]+$/);
  }
  expect(new Set(COMBINATIONS.flat())).toEqual(new Set(WADA));
  const sizes = COMBINATIONS.map(c => c.length);
  expect(sizes).toEqual([...Array(120).fill(2), ...Array(120).fill(3), ...Array(108).fill(4)]);
});
it('has the combinations as they are printed', () => {
  expect(text(1)).toBe('English Red #d96629, Cerulian Blue #0093a5');
  expect(text(154)).toBe('Carmine #cc1236, Yellow #fff200, Blue #006eb8');
  expect(text(289)).toBe(
    'Dull Violet Black #1e0e3f, Lemon Yellow #f8ed43, Violet Blue #40456a, Light Green Yellow #c7d14f',
  );
  expect(text(348)).toBe('Cotinga Purple #501345, Cossack Green #437742, Deep Slate Olive #253122, Olive Buff #c1c494');
});
it('the sets with a name are in the book', () => {
  for (const { number, main, beside } of Object.values(COLOURS))
    expect(COMBINATIONS[number - 1]).toEqual(expect.arrayContaining([main, beside]));
});
it('text can be read in every combination, and in the colours of every design', () => {
  const all = [
    ...COMBINATIONS.map((c, i) => [`${i + 1}`, c.map(x => x.hex)] as const),
    ...DESIGNS.map(d => [d, DESIGN_INFO[d].own.filter(c => c !== undefined)] as const),
  ];
  for (const [name, colours] of all) {
    const r = roles([...colours], !/^\d/.test(name));
    for (const v of Object.values(r)) expect(v, name).toMatch(/^#[0-9a-f]{6}$/);
    expect(contrast('#ffffff', r['--deep']), name).toBeGreaterThan(6);
    expect(contrast(r['--beside'], r['--deep']), name).toBeGreaterThan(4.5);
    expect(contrast('#111111', r['--beside']), name).toBeGreaterThan(4.5);
    expect(contrast(r['--accent-dark'], '#2e3436'), name).toBeGreaterThan(4.5);
  }
});
it('a colour that is good enough already is not changed', () => {
  expect(roles(['#fdbf68', '#004f46'])).toMatchObject({ '--deep': '#004f46', '--beside': '#fdbf68' });
  expect(rolesFor({ colours: 'russet' })).toMatchObject({ '--deep': '#793327', '--beside': '#d8a37b' });
  expect(rolesFor({})).toBeNull();
  expect(rolesFor({ colours: 'green', design: 'neo' })).toBeNull();
  expect(rolesFor({ design: 'fluent' })).toMatchObject({ '--deep': '#0f4c81', '--third': '#9fd89f' });
  expect(rolesFor({ design: 'neo', colours: '119' })!['--deep']).toBe('#12354e');
});
it('only knows the colours and designs it has', () => {
  for (const v of ['green', '1', '348']) expect(isColours(v), v).toBe(true);
  for (const v of ['0', '349', '01', '1.5', 'pink', 'constructor', 7, null])
    expect(isColours(v), String(v)).toBe(false);
  const settings = (o: object) => clean({ settings: [{ id: 'main', ...o }] }).tables.settings;
  expect(settings({ design: 'neo', colours: '157' })).toEqual([{ id: 'main', design: 'neo', colours: '157' }]);
  expect(settings({ design: 'toString', colours: '999' })).toEqual([{ id: 'main' }]);
  expect(coloursOf('999' as ColourSet)).toEqual(coloursOf('green'));
});
it('the strip: its own file for each look, and another where other colours tint the bar', () => {
  expect(strip('exfin', 'dark', true)).toEqual({ colour: '#191f1d', file: 'manifest-exfin-dark.webmanifest' });
  expect(strip('exfin', 'dark', false)).toEqual(strip('exfin', 'dark', true));
  expect(strip('glass', 'light', false)).toEqual({ colour: '#f7f7fb', file: 'manifest-glass-light-other.webmanifest' });
});
it('knows a phone that stays dark from one that changes with the time of day', () => {
  let s: Seen | null = null;
  const see = (is: 'light' | 'dark', day: number) => {
    s = seeing(s, is, `2026-12-${day}`);
    return stays(s);
  };
  expect(stays(null)).toBe(false);
  // Once a day counts, however often it is opened.
  expect([1, 1, 1, 2, 2].map(d => see('dark', d + 10))).toEqual([false, false, false, false, false]);
  expect(see('dark', 15)).toBe(true);
  expect(see('light', 15)).toBe(false);
  expect([16, 16, 17, 17].map((d, i) => see(i % 2 ? 'dark' : 'light', d))).toEqual([false, false, false, false]);
});
it('every design has a style, and sets everything that the small pictures use', () => {
  const css = readFileSync('src/designs.css', 'utf8');
  for (const d of DESIGNS) {
    const own = css.match(new RegExp(`\\.mini\\)?\\[data-design='${d}'\\] \\{([^}]*)\\}`))?.[1] ?? '';
    for (const v of ['bg', 'surface', 'ink', 'line', 'strong', 'r', 'r-button', 'edge', 'lift', 'font', 'head'])
      expect(own, `${d} --${v}`).toContain(`--${v}:`);
  }
});
it('every value that the styles use exists: a browser leaves out the whole line if one is missing', () => {
  const css = (readFileSync('src/styles.css', 'utf8') + readFileSync('src/designs.css', 'utf8')).replace(
      /\/\*[^]*?\*\//g,
      '',
    ),
    // Some are set by the program: the colours of a combination, the strip, a chart.
    code = readdirSync('src', { recursive: true, encoding: 'utf8' })
      .filter(f => /\.tsx?$/.test(f))
      .map(f => readFileSync(`src/${f}`, 'utf8'))
      .join(),
    set = new Set([...css.matchAll(/(--[\w-]+)\s*:/g), ...code.matchAll(/(--[\w-]+)/g)].map(m => m[1]));
  expect([...css.matchAll(/var\((--[\w-]+)/g)].map(m => m[1]).filter(v => !set.has(v))).toEqual([]);
});
/** One colour laid over another, as color-mix does. */
const over = (a: string, b: string, part: number) =>
  '#' +
  [1, 3, 5]
    .map(i => Math.round(parseInt(a.slice(i, i + 2), 16) * part + parseInt(b.slice(i, i + 2), 16) * (1 - part)))
    .map(v => v.toString(16).padStart(2, '0'))
    .join('');
it('Glass: text can be read on the strongest part of its background, in every combination', () => {
  const css = readFileSync('src/designs.css', 'utf8');
  for (const part of ['beside) 38%, #fff', 'beside) 20%, #0b0c12', 'third) 20%, #fff', 'third) 20%, #0b0c12'])
    expect(css).toContain(`var(--${part})`);
  const low: string[] = [];
  COMBINATIONS.forEach((c, i) => {
    const r = roles(c.map(x => x.hex));
    for (const [back, texts] of [
      [over(r['--beside'], '#ffffff', 0.38), ['#454751', r['--deep']]],
      [over(r['--third'], '#ffffff', 0.2), ['#454751', r['--deep']]],
      [over(r['--deep'], '#ffffff', 0.14), ['#454751', r['--deep']]],
      [over(r['--beside'], '#0b0c12', 0.2), ['#c9cad6', r['--accent-dark']]],
      [over(r['--third'], '#0b0c12', 0.2), ['#c9cad6', r['--accent-dark']]],
      [over(r['--deep'], '#0b0c12', 0.4), ['#c9cad6', r['--accent-dark']]],
    ] as const)
      for (const t of texts) if (contrast(t, back) < 4.5) low.push(`${i + 1}: ${t} on ${back} ${contrast(t, back)}`);
  });
  expect(low).toEqual([]);
});
it('the calendar: a day can be read on its strongest colour, in every combination and design', () => {
  const css = readFileSync('src/styles.css', 'utf8') + readFileSync('src/designs.css', 'utf8'),
    share = Math.max(...[...css.matchAll(/var\(--hue\) (\d+)%/g)].map(m => +m[1])) / 100,
    // Every design's surface and text on it, light and dark.
    pairs = [...css.matchAll(/--surface: light-dark\((#\w+), (#\w+)\);[^}]*?--ink: light-dark\((#\w+), (#\w+)\)/g)],
    long = (c: string) => (c.length === 4 ? `#${[...c.slice(1)].map(x => x + x).join('')}` : c),
    low = new Set<string>();
  expect(share).toBe(0.31);
  expect(pairs.length).toBeGreaterThan(11);
  COMBINATIONS.forEach((c, i) => {
    const r = roles(c.map(x => x.hex));
    for (const [, light, dark, ink, inkDark] of pairs)
      for (const [hue, surface, t] of [
        [r['--deep'], light, ink],
        ['#f47230', light, ink],
        [r['--accent-dark'], dark, inkDark],
        ['#e76624', dark, inkDark],
      ]) {
        const v = contrast(long(t), over(hue, long(surface), share));
        if (v < 4.5) low.add(`${i + 1}: ${t} with ${hue} on ${surface}: ${v.toFixed(2)}`);
      }
  });
  expect([...low]).toEqual([]);
});
