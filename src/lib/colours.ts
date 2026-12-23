/**
 * The colours to choose from: four sets with a name, or any combination of the book they come from, Sanzo Wada's
 * "A Dictionary of Color Combinations" (Japan, 1933). `wada.ts` has the whole book, `looks.ts` puts the colours to use.
 * @module
 */

/** A colour from the book. */
export interface Colour {
  name: string;
  hex: string;
}
/** The sets with a name. */
export type NamedSet = 'green' | 'blue' | 'russet' | 'plum';
/** A set with a name, or the number of a combination in the book. */
export type ColourSet = NamedSet | `${number}`;
/** How many combinations the book has. */
export const BOOK_SIZE = 348;
/** Each set: its name on screen, the number of the combination in the book, the main colour and the one beside it. */
export const COLOURS: Record<NamedSet, { label: string; number: number; main: Colour; beside: Colour }> = {
  green: {
    label: 'Green',
    number: 278,
    main: { name: 'Dusky Green', hex: '#004f46' },
    beside: { name: 'Cream Yellow', hex: '#fdbf68' },
  },
  blue: {
    label: 'Blue',
    number: 119,
    main: { name: 'Dark Tyrian Blue', hex: '#12354e' },
    beside: { name: 'Light Glaucous Blue', hex: '#a5c8d1' },
  },
  russet: {
    label: 'Russet',
    number: 186,
    main: { name: 'Hay’s Russet', hex: '#793327' },
    beside: { name: 'Ochraceous Salmon', hex: '#d8a37b' },
  },
  plum: {
    label: 'Plum',
    number: 157,
    main: { name: 'Pansy Purple', hex: '#7d133a' },
    beside: { name: 'Olive Ocher', hex: '#d6b43e' },
  },
};
/** Whether these are colours this version knows. */
export const isColours = (v: unknown): v is ColourSet =>
  typeof v === 'string' && (Object.hasOwn(COLOURS, v) || (/^[1-9]\d{0,2}$/.test(v) && Number(v) <= BOOK_SIZE));
