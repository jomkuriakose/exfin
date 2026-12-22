import { expect, it } from 'vitest';
import { fitWithin, moveCorner, moveCrop, SMALLEST, turnCrop, WHOLE } from '../src/lib/photo';

it('a corner moves alone, and never past the edge or the other corner', () => {
  expect(moveCorner(WHOLE, 'br', -0.25, -0.5)).toEqual({ x: 0, y: 0, w: 0.75, h: 0.5 });
  expect(moveCorner(WHOLE, 'tl', 0.25, 0.5)).toEqual({ x: 0.25, y: 0.5, w: 0.75, h: 0.5 });
  expect(moveCorner(WHOLE, 'tr', 9, -9)).toEqual(WHOLE);
  const tiny = moveCorner({ x: 0.25, y: 0.25, w: 0.5, h: 0.5 }, 'bl', 9, -9);
  expect(tiny.x).toBeCloseTo(0.75 - SMALLEST);
  expect([tiny.w, tiny.h].map(n => +n.toFixed(6))).toEqual([SMALLEST, SMALLEST]);
  expect(tiny.y).toBe(0.25);
});
it('the crop moves as a whole and stays inside the photo', () => {
  const c = { x: 0.25, y: 0.25, w: 0.5, h: 0.5 };
  expect(moveCrop(c, 0.125, -0.125)).toEqual({ ...c, x: 0.375, y: 0.125 });
  expect(moveCrop(c, 5, -5)).toEqual({ ...c, x: 0.5, y: 0 });
});
it('turning four times gives the same crop, and once puts the top left at the top right', () => {
  const c = { x: 0, y: 0, w: 0.25, h: 0.5 };
  expect(turnCrop(c)).toEqual({ x: 0.5, y: 0, w: 0.5, h: 0.25 });
  expect(turnCrop(turnCrop(turnCrop(turnCrop(c))))).toEqual(c);
});
it('a picture gets smaller, never larger, and keeps its shape', () => {
  expect(fitWithin(4000, 3000, 2000)).toEqual({ w: 2000, h: 1500 });
  expect(fitWithin(300, 200, 2000)).toEqual({ w: 300, h: 200 });
  expect(fitWithin(9000, 2, 1000)).toEqual({ w: 1000, h: 1 });
});
