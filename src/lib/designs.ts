/**
 * The names of the designs. What each one is comes from `looks.ts`, and how it looks from `designs.css`.
 * @module
 */

/** ExFin's own design, and one for each idea about design that can be chosen instead. */
export const DESIGNS = [
  'exfin',
  'apple',
  'material',
  'fluent',
  'ubuntu',
  'rams',
  'industrial',
  'craft',
  'swiss',
  'skeuo',
  'flat',
  'raw',
  'neo',
  'bento',
  'glass',
  'garden',
] as const;
/** The name of a design. */
export type Design = (typeof DESIGNS)[number];

/** Light and dark. */
type Pair = readonly [light: string, dark: string];
/**
 * The colour at the bottom edge of the screen in each design: the bottom bar's, or the page's where that bar floats.
 * Android paints the strip behind the swipe handle of an installed app in the colour that the app's install file names,
 * and nothing on the page can change it. So there is an install file for each (vite.config.ts), `ui/look.ts` picks one,
 * and the page ends in exactly this colour (`--strip` in designs.css).
 */
export const STRIP: Record<Design, Pair> = {
  exfin: ['#ffffff', '#191f1d'],
  apple: ['#f2f2f7', '#000000'],
  material: ['#fdfdfe', '#26242a'],
  fluent: ['#fdfdfd', '#272727'],
  ubuntu: ['#ffffff', '#272325'],
  rams: ['#f8f7f3', '#1d1d1b'],
  industrial: ['#f1f1ee', '#151515'],
  craft: ['#ffffff', '#0f1011'],
  swiss: ['#ffffff', '#101010'],
  skeuo: ['#ececec', '#2f2f2f'],
  flat: ['#ffffff', '#212b34'],
  raw: ['#ffffff', '#000000'],
  neo: ['#ffffff', '#1f1f1f'],
  bento: ['#e9e9ee', '#0b0b0e'],
  glass: ['#f0e6f3', '#1b123d'],
  garden: ['#fffdf5', '#20261f'],
};
/** Two designs tint their surfaces with the colours in use. With other colours than their own, their edge is without a tint. */
export const UNTINTED: Partial<Record<Design, Pair>> = {
  material: ['#fdfdfd', '#232324'],
  glass: ['#f7f7fb', '#0b0c12'],
};
/** The background of the page in each design. Android shows it while the installed app starts. */
export const PAGE: Record<Design, Pair> = {
  exfin: ['#f4f6f5', '#101413'],
  apple: ['#f2f2f7', '#000000'],
  material: ['#f6f5f9', '#1b1a1d'],
  fluent: ['#f3f3f3', '#1b1b1b'],
  ubuntu: ['#f7f7f7', '#1d1a1c'],
  rams: ['#efeee9', '#141413'],
  industrial: ['#dededb', '#070707'],
  craft: ['#fbfbfc', '#08090a'],
  swiss: ['#ffffff', '#101010'],
  skeuo: ['#d9d2c5', '#1c1815'],
  flat: ['#ecf0f1', '#161d23'],
  raw: ['#ffffff', '#000000'],
  neo: ['#fff6d0', '#131313'],
  bento: ['#e9e9ee', '#0b0b0e'],
  glass: ['#f8eaf6', '#191137'],
  garden: ['#f7f2e5', '#171b16'],
};
/** Light or dark, as it is now. */
export type Mode = 'light' | 'dark';
/** The colour of the strip for a look, and the install file that names it. `own`: with the design's own colours. */
export function strip(design: Design, mode: Mode, own: boolean) {
  const other = own ? undefined : UNTINTED[design];
  return {
    colour: (other ?? STRIP[design])[mode === 'light' ? 0 : 1],
    file: `manifest-${design}-${mode}${other ? '-other' : ''}.webmanifest`,
  };
}

/** What the device was the last times, light or dark, and on how many days in a row of using ExFin. */
export interface Seen {
  is: Mode;
  days: number;
  /** The last of those days. */
  day: string;
}
/** Adds what the device is today. A phone that changes with the time of day starts counting again each time. */
export const seeing = (before: Seen | null, is: Mode, day: string): Seen =>
  before?.is !== is ? { is, days: 1, day } : before.day === day ? before : { is, days: before.days + 1, day };
/**
 * Whether the device seems to stay light or dark. Then "Same as device" can have a strip in the exact colour too. For
 * a phone that changes, an install file without a colour is better: the strip is then plain, but changes with it.
 */
export const stays = (seen: Seen | null) => (seen?.days ?? 0) >= 3;
