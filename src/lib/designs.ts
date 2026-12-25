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

/**
 * The colour at the bottom edge of the screen in each design, light and dark: the bottom bar's, or the page's where
 * that bar floats. Android paints the strip below an installed app in the colour that the app's install file names, and
 * nothing on the page can change it. So there is an install file for each (vite.config.ts), and `look.ts` picks one.
 */
export const STRIP: Record<Design, readonly [light: string, dark: string]> = {
  exfin: ['#ffffff', '#191f1d'],
  apple: ['#f2f2f7', '#000000'],
  material: ['#fcfcfd', '#26242a'],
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
/** The name of the install file for a design in light or dark. Without a fixed choice, the strip follows the phone. */
export const installFile = (design: Design, theme: 'auto' | 'light' | 'dark') =>
  theme === 'auto' ? 'manifest.webmanifest' : `manifest-${design}-${theme}.webmanifest`;
