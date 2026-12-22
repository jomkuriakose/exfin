/**
 * The colours to choose from. Each set is one combination from Sanzo Wada's "A Dictionary of Color Combinations"
 * (Japan, 1933). The values are in styles.css too, under the same names.
 * @module
 */

/** A colour from the book. */
export interface Colour {
  name: string;
  hex: string;
}
/** The sets on offer. */
export type ColourSet = 'green' | 'blue' | 'russet' | 'plum';
/** Each set: its name on screen, the number of the combination in the book, the main colour and the one beside it. */
export const COLOURS: Record<ColourSet, { label: string; number: number; main: Colour; beside: Colour }> = {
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
