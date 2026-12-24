/**
 * What came with each version of ExFin. It imports nothing, because the build uses it too (vite.config.ts).
 * @module
 */

/** What came with one version, from CHANGELOG.md. */
export interface Release {
  /** The same when only the heading changes, as it does when a date is put in. */
  id: string;
  name: string;
  points: string[];
}
/** Reads the newest versions out of the text of CHANGELOG.md. The build does this (vite.config.ts). */
export function releases(text: string, most = 12): Release[] {
  return text
    .split(/^## /m)
    .slice(1)
    .filter(s => !s.startsWith('Not released'))
    .slice(0, most)
    .map(s => {
      const points = [...s.matchAll(/^- (.+)$/gm)].map(m => m[1].replace(/[`*]/g, ''));
      return { id: (points[0] ?? '').slice(0, 60), name: s.split('\n')[0].trim(), points };
    })
    .filter(r => r.points.length);
}
/** What a version brings that this one does not have. */
export const notesBetween = (mine: Release[], next: Release[]): Release[] =>
  next.filter(r => !mine.some(m => m.id === r.id));
/** The versions that came after the one seen last. All of them count as seen if that one is not in the list any more. */
export function newReleases(all: Release[], seen: string): Release[] {
  const i = all.findIndex(r => r.id === seen);
  return i < 0 ? all.slice(0, 1) : all.slice(0, i);
}
