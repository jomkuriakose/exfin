/**
 * Puts the design, the colours, light or dark and the logo in place. The last look is kept on the
 * device, so that the lock screen has it too.
 * @module
 */
import { keepLook, lastLook } from '../data/look';
import { installFile, type Design } from '../lib/designs';

/** Everything about how ExFin looks. */
export interface Look {
  theme: 'auto' | 'light' | 'dark';
  design: Design;
  /** Values for variables in styles.css; none for ExFin's own. */
  vars: Record<string, string>;
}
const VARS = ['--deep', '--beside', '--accent-dark', '--third'],
  PLAIN: Look = { theme: 'auto', design: 'exfin', vars: {} },
  dark = matchMedia('(prefers-color-scheme: dark)');
const listeners = new Set<() => void>();
let now: Look | null = null;

/** The coin and its slice. `Logo` in common.tsx and index.html draw the same. */
export const COIN = 'M256 256V116a140 140 0 1 0 140 140z',
  SLICE = 'M286 226V112a118 118 0 0 1 114 114z';
/** The logo as a file, in the given colours. */
export const logoFile = (back: string, coin: string, slice: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="112" fill="${back}"/><path d="${COIN}" fill="${coin}"/><path d="${SLICE}" fill="${slice}"/></svg>`;
/** The logo in the colours in use, as an address for a link or picture. In dark, coin and slice change places. */
export const logoNow = () => {
  const s = getComputedStyle(document.documentElement),
    [deep, beside] = ['--deep', '--beside'].map(n => s.getPropertyValue(n).trim()),
    isDark = (now?.theme ?? 'auto') === 'auto' ? dark.matches : now!.theme === 'dark';
  return `data:image/svg+xml,${encodeURIComponent(isDark ? logoFile(deep, beside, '#fff') : logoFile(deep, '#f2f7f5', beside))}`;
};

/** What is around the page: the small picture in the tab, the colour of the bars, and the strip below the installed app. */
function around() {
  document.querySelector('link[rel="icon"]')?.setAttribute('href', logoNow());
  document
    .querySelector('link[rel="manifest"]')
    ?.setAttribute('href', './' + installFile(now?.design ?? 'exfin', now?.theme ?? 'auto'));
  const c = getComputedStyle(document.body).backgroundColor;
  document.querySelectorAll('meta[name="theme-color"]').forEach(m => m.setAttribute('content', c));
  listeners.forEach(f => f());
}
dark.addEventListener('change', around);
/** Calls `f` when the look may have changed; returns how to stop. */
export const onLook = (f: () => void) => {
  listeners.add(f);
  return () => void listeners.delete(f);
};

/** Shows a look. */
function show(look: Look) {
  now = look;
  const root = document.documentElement;
  if (look.theme === 'auto') delete root.dataset.theme;
  else root.dataset.theme = look.theme;
  root.dataset.design = look.design;
  for (const v of VARS) {
    if (look.vars[v]) root.style.setProperty(v, look.vars[v]);
    else root.style.removeProperty(v);
  }
  around();
}
/** Shows a look, and keeps it for the next start. */
export function wear(look: Look) {
  if (JSON.stringify(look) === JSON.stringify(now)) return around(); // the design's file may have just arrived
  show(look);
  keepLook(look);
}
/** Shows the look of the last time, before anything else is known. */
export function wearLast() {
  const l = lastLook() as Partial<Look> | null;
  if (l && typeof l === 'object') show({ ...PLAIN, ...l, vars: { ...l.vars } });
}
