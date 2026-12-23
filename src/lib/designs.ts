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
