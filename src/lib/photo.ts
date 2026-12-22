/**
 * Cropping, turning and shrinking a photo: the sums, without the picture. A crop is given in fractions of the photo,
 * so it does not depend on how large the photo is shown.
 * @module
 */

/** The part of a photo to keep. 0 to 1, from the top left. */
export interface Crop {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** The whole photo. */
export const WHOLE: Crop = { x: 0, y: 0, w: 1, h: 1 };
/** A corner of the crop: top or bottom, then left or right. */
export type Corner = 'tl' | 'tr' | 'bl' | 'br';
/** The crop never gets narrower or lower than this. */
export const SMALLEST = 0.08;

const between = (v: number, low: number, high: number) => Math.min(Math.max(v, low), high);
/**
 * Moves one corner. The opposite corner stays where it is.
 * @param c the crop before
 * @param corner the corner to move
 * @param dx how far to the right, in fractions of the photo
 * @param dy how far down
 * @returns the new crop, never outside the photo
 */
export function moveCorner(c: Crop, corner: Corner, dx: number, dy: number): Crop {
  const right = c.x + c.w,
    bottom = c.y + c.h,
    x = corner[1] === 'l' ? between(c.x + dx, 0, right - SMALLEST) : c.x,
    y = corner[0] === 't' ? between(c.y + dy, 0, bottom - SMALLEST) : c.y;
  return {
    x,
    y,
    w: corner[1] === 'l' ? right - x : between(c.w + dx, SMALLEST, 1 - c.x),
    h: corner[0] === 't' ? bottom - y : between(c.h + dy, SMALLEST, 1 - c.y),
  };
}
/** Moves the whole crop, as far as the photo goes. */
export const moveCrop = (c: Crop, dx: number, dy: number): Crop => ({
  ...c,
  x: between(c.x + dx, 0, 1 - c.w),
  y: between(c.y + dy, 0, 1 - c.h),
});
/** The same part of the photo after the photo is turned a quarter to the right. */
export const turnCrop = (c: Crop): Crop => ({ x: 1 - c.y - c.h, y: c.x, w: c.h, h: c.w });
/**
 * The size to save a picture in. It never gets larger.
 * @param longest the longest side allowed, in pixels
 */
export function fitWithin(w: number, h: number, longest: number): { w: number; h: number } {
  const by = Math.min(1, longest / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * by)), h: Math.max(1, Math.round(h * by)) };
}
