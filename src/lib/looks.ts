/**
 * The designs, and which colour goes where. A combination from the book was made for paper, so its colours are made
 * darker or lighter where that is needed to read the text on them.
 * @module
 */
import { COLOURS, type Colour, type ColourSet, type NamedSet } from './colours';
import type { Design } from './designs';
import type { Settings } from './types';
import { COMBINATIONS } from './wada';

/** What the person sees when choosing a design. */
export interface DesignInfo {
  name: string;
  /** Where the idea comes from. */
  from: string;
  /** The idea in one sentence. */
  idea: string;
  /** Its own colours, used unless others are chosen: a dark one, a light one, and a third for backgrounds. */
  own: [string, string, string?];
}
/** All designs. They are ExFin's own versions of these ideas. */
export const DESIGN_INFO: Record<Design, DesignInfo> = {
  exfin: {
    name: 'ExFin',
    from: 'The original',
    idea: 'Calm cards, with one strong colour for what matters most.',
    own: ['#004f46', '#fdbf68'],
  },
  apple: {
    name: 'Human Interface',
    from: 'Apple',
    idea: 'Clear and quiet. Frosted glass, large round corners and soft movement.',
    own: ['#0050b8', '#8ec5ff', '#a99bff'],
  },
  material: {
    name: 'Material',
    from: 'Google',
    idea: 'Paper and ink. Every surface takes a tint from your colours, and buttons are round.',
    own: ['#4f378a', '#d0bcff', '#efb8c8'],
  },
  fluent: {
    name: 'Fluent',
    from: 'Microsoft',
    idea: 'Light and compact, for getting a lot done on one screen.',
    own: ['#0f4c81', '#7cc0f5', '#9fd89f'],
  },
  ubuntu: {
    name: 'Yaru and Vanilla',
    from: 'Canonical, Ubuntu',
    idea: 'Practical and clear. A strict grid, aubergine and orange, nothing extra.',
    own: ['#5e2750', '#ff9a6e', '#e95420'],
  },
  rams: {
    name: 'Less, but better',
    from: 'Dieter Rams, Braun',
    idea: 'Only what is needed. No colour, except where it has a job.',
    own: ['#22221f', '#f39a3d'],
  },
  industrial: {
    name: 'Industrial',
    from: 'Teenage Engineering, Nothing',
    idea: 'A machine that shows how it is made. Screws, dotted figures and keys you press.',
    own: ['#1a1c1e', '#ff7a33'],
  },
  craft: {
    name: 'High craft',
    from: 'Linear and other new tools',
    idea: 'Fast and exact, with thin lines and the keyboard first. At its best in dark.',
    own: ['#3a3585', '#aaa6ff', '#7ad7f0'],
  },
  swiss: {
    name: 'Swiss',
    from: 'International Style, 1950s',
    idea: 'Large type, much space and a strict grid that is not symmetrical.',
    own: ['#a30d17', '#ffd3cc'],
  },
  skeuo: {
    name: 'Skeuomorphic',
    from: 'Phones around 2010',
    idea: 'Looks like real things: leather, brushed metal and glossy buttons.',
    own: ['#4a2a18', '#ecc47a'],
  },
  flat: {
    name: 'Flat',
    from: 'The 2010s',
    idea: 'Solid bright colours and bold type, without depth.',
    own: ['#2c3e50', '#f1c40f', '#1abc9c'],
  },
  raw: {
    name: 'Web brutalism',
    from: 'The early web',
    idea: 'A page with almost no styling. Links look like links.',
    own: ['#0000c8', '#ffff66'],
  },
  neo: {
    name: 'Neo-brutalism',
    from: 'Since the mid 2010s',
    idea: 'Loud and honest. Thick black borders, hard shadows and bold colours.',
    own: ['#4319b8', '#ffd93d', '#ff7bac'],
  },
  bento: {
    name: 'Bento',
    from: 'Since 2023',
    idea: 'Everything in its own round box, fitted together like a lunch box.',
    own: ['#28306e', '#ffb59e', '#b9e3c6'],
  },
  glass: {
    name: 'Glass',
    from: 'Spatial design, since 2020',
    idea: 'Clear layers that float over soft, bright colours.',
    own: ['#3b1d8f', '#7ee0ff', '#ff9ad5'],
  },
  garden: {
    name: 'Digital garden',
    from: 'The independent web',
    idea: 'A personal notebook with uneven edges, handwriting and a small leaf for a pointer.',
    own: ['#2f5233', '#f2c879', '#d98f7a'],
  },
};

type Rgb = [number, number, number];
const rgb = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)) as Rgb,
  hex = (c: Rgb) => `#${c.map(v => Math.round(v).toString(16).padStart(2, '0')).join('')}`,
  mix = (a: Rgb, b: Rgb, part: number) => a.map((v, i) => v * part + b[i] * (1 - part)) as Rgb,
  WHITE: Rgb = [255, 255, 255],
  BLACK: Rgb = [0, 0, 0];
const light = (c: Rgb) => {
  const [r, g, b] = c.map(v => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const between = (a: Rgb, b: Rgb) => {
  const [x, y] = [light(a), light(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
/** How well one colour can be read on the other, from 1 to 21. Text needs 4.5. */
export const contrast = (a: string, b: string) => between(rgb(a), rgb(b));
const strength = (c: Rgb) => Math.max(...c) - Math.min(...c);

/** Moves a colour towards black or white in small steps until it is good enough. */
function until(c: Rgb, to: Rgb, good: (c: Rgb) => boolean) {
  let steps = 0;
  for (let k = c; ; k = mix(to, c, ++steps / 50)) if (good(k) || steps === 50) return { c: k, steps };
}
/** The least changed colour, and of those the strongest. */
const best = (all: { c: Rgb; steps: number; i: number }[]) =>
  all.sort((a, b) => a.steps - b.steps || strength(b.c) - strength(a.c))[0];

/** White text, also the slightly clear kind on the tiles of the main card, can be read on it. */
const isDeep = (c: Rgb) => {
  const tile = mix(WHITE, c, 0.09);
  return between(mix(WHITE, tile, 0.82), tile) >= 4.6;
};
/** Stands out on the dark one, and black text can be read on it. */
const isBeside = (c: Rgb, deep: Rgb) => between(c, deep) >= 4.6 && between(c, [17, 17, 17]) >= 4.6;
/** The lightest surfaces that dark designs use. */
const DARK_SURFACE: Rgb = [46, 52, 54];
/** Links can be read on dark surfaces, also on those that take a tint from the same colour. */
const isLight = (c: Rgb) => between(c, mix(c, DARK_SURFACE, 0.2)) >= 4.6;

/** The jobs that colours have in ExFin. The names are those of the variables in styles.css. */
export interface Roles {
  /** Behind white text, and for links and buttons in light. */
  '--deep': string;
  /** On top of the dark one. */
  '--beside': string;
  /** Links and buttons in dark. */
  '--accent-dark': string;
  /** Only for backgrounds without text. */
  '--third': string;
}
/**
 * Gives the colours of a combination their jobs.
 * @param colours two or more, in any order
 * @param sorted they are in the order of their jobs already
 */
export function roles(colours: string[], sorted = false): Roles {
  const all = colours.map(rgb),
    pick = sorted ? <T>(x: T[]) => x[0] : best,
    deep = pick(all.map((c, i) => ({ ...until(c, BLACK, isDeep), i }))),
    rest = all.map((c, i) => ({ c, i })).filter(x => x.i !== deep.i),
    beside = pick(rest.map(({ c, i }) => ({ ...until(c, WHITE, k => isBeside(k, deep.c)), i }))),
    third = rest.find(x => x.i !== beside.i);
  return {
    '--deep': hex(deep.c),
    '--beside': hex(beside.c),
    '--accent-dark': hex(until(beside.c, WHITE, isLight).c),
    '--third': hex(third?.c ?? mix(deep.c, beside.c, 0.5)),
  };
}
/** The colours of a set: those with a name have two, a combination from the book up to four. */
export const coloursOf = (set: ColourSet): Colour[] =>
  Object.hasOwn(COLOURS, set)
    ? [COLOURS[set as NamedSet].main, COLOURS[set as NamedSet].beside]
    : (COMBINATIONS[Number(set) - 1] ?? coloursOf('green'));

/** The values that a design and a choice of colours give; null for ExFin's own, which are in styles.css. */
export function rolesFor({ design = 'exfin', colours }: Pick<Settings, 'design' | 'colours'>): Roles | null {
  if (colours === 'green') return null;
  if (colours && Object.hasOwn(COLOURS, colours)) {
    // Chosen by hand to be easy to read, so they stay as they are in the book.
    const [deep, beside] = coloursOf(colours).map(c => c.hex);
    return {
      '--deep': deep,
      '--beside': beside,
      '--accent-dark': beside,
      '--third': hex(mix(rgb(deep), rgb(beside), 0.5)),
    };
  }
  if (colours) return roles(coloursOf(colours).map(c => c.hex));
  return design === 'exfin'
    ? null
    : roles(
        DESIGN_INFO[design].own.filter(c => c !== undefined),
        true,
      );
}
