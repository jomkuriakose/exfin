/**
 * Puts the design, the colours, light or dark and the logo in place. The last look is kept on the
 * device, so that the lock screen has it too.
 * @module
 */
import { keepLook, lastLook } from '../data/look';
import { seeing, stays, strip, type Design, type Mode, type Seen } from '../lib/designs';
import { today } from '../lib/dates';
import { ANDROID_APP } from './device';
import { moves } from './moves';

/** Everything about how ExFin looks. */
export interface Look {
  theme: 'auto' | Mode;
  design: Design;
  /** With the design's own colours. */
  own: boolean;
  /** Values for variables in styles.css; none for ExFin's own. */
  vars: Record<string, string>;
}
/** What the device remembers for the next start; `public/look.js` reads it too. */
interface Kept extends Look {
  /** The colour of the bar at the top of the screen. */
  bars: Partial<Record<Mode, string>>;
  seen: Seen | null;
}
const VARS = ['--deep', '--beside', '--accent-dark', '--third'],
  PLAIN: Look = { theme: 'auto', design: 'exfin', own: true, vars: {} },
  root = document.documentElement,
  dark = matchMedia('(prefers-color-scheme: dark)');
const listeners = new Set<() => void>();
let now = PLAIN,
  /** What was asked for last. It can be a moment ahead of what is shown. */
  wanted = PLAIN,
  bars: Kept['bars'] = {},
  seen: Seen | null = null;
const device = (): Mode => (dark.matches ? 'dark' : 'light'),
  mode = (): Mode => (now.theme === 'auto' ? device() : now.theme);

/** The system has a strip of its own behind the swipe handle there. */
if (ANDROID_APP) root.dataset.strip = '';

/** The coin and its slice. `Logo` in common.tsx and index.html draw the same. */
export const COIN = 'M256 256V116a140 140 0 1 0 140 140z',
  SLICE = 'M286 226V112a118 118 0 0 1 114 114z';
/** The logo as a file, in the given colours. */
export const logoFile = (back: string, coin: string, slice: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="112" fill="${back}"/><path d="${COIN}" fill="${coin}"/><path d="${SLICE}" fill="${slice}"/></svg>`;
/** The logo in the colours in use, as an address for a link or picture. In dark, coin and slice change places. */
export const logoNow = () => {
  const s = getComputedStyle(root),
    [deep, beside] = ['--deep', '--beside'].map(n => s.getPropertyValue(n).trim());
  return `data:image/svg+xml,${encodeURIComponent(mode() === 'dark' ? logoFile(deep, beside, '#fff') : logoFile(deep, '#f2f7f5', beside))}`;
};

/**
 * What an iPhone shows while the app on its Home screen starts. Without it, the screen goes black, then white, and only
 * then ExFin comes. The iPhone takes one picture when ExFin is added, in exactly the size of its screen, and keeps it.
 * So it is drawn here, and it is the icon's green, which suits a phone in the light and in the dark. The coin is where
 * the opening screen has it.
 */
function startPicture() {
  const s = getComputedStyle(root),
    canvas = document.createElement('canvas'),
    c = canvas.getContext('2d'),
    [w, h] = [Math.min(screen.width, screen.height), Math.max(screen.width, screen.height)];
  if (!c) return;
  canvas.width = w * devicePixelRatio;
  canvas.height = h * devicePixelRatio;
  c.scale(devicePixelRatio, devicePixelRatio);
  c.fillStyle = s.getPropertyValue('--deep').trim();
  c.fillRect(0, 0, w, h);
  c.translate(w / 2 - 36, h / 2 - 56);
  c.scale(72 / 512, 72 / 512);
  c.fillStyle = '#f2f7f5';
  c.fill(new Path2D(COIN));
  c.fillStyle = s.getPropertyValue('--beside').trim();
  c.fill(new Path2D(SLICE));
  const rel = 'apple-touch-startup-image',
    link = document.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`) ?? document.createElement('link');
  Object.assign(link, { rel, media: '(orientation: portrait)', href: canvas.toDataURL('image/png') });
  if (!link.isConnected) document.head.append(link);
}

/** The start picture that is about to be drawn. */
let drawing: ReturnType<typeof setTimeout> | undefined;
/** What is around the page: the small picture in the tab, the bar at the top, and the strip below the installed app. */
function around() {
  document.querySelector('link[rel="icon"]')?.setAttribute('href', logoNow());
  const edge = strip(now.design, mode(), now.own);
  root.style.setProperty('--strip', edge.colour);
  seen = seeing(seen, device(), today());
  document
    .querySelector('link[rel="manifest"]')
    ?.setAttribute('href', './' + (now.theme !== 'auto' || stays(seen) ? edge.file : 'manifest.webmanifest'));
  const c = getComputedStyle(document.body).backgroundColor;
  document.querySelectorAll('meta[name="theme-color"]').forEach(m => m.setAttribute('content', c));
  bars = { ...bars, [mode()]: c };
  keepLook({ ...now, bars, seen } satisfies Kept);
  // Not while the page starts: drawing it takes a moment.
  clearTimeout(drawing);
  if ('standalone' in navigator && !navigator.standalone) drawing = setTimeout(startPicture, 1000);
  listeners.forEach(f => f());
}
dark.addEventListener('change', around);
/** Calls `f` when the look may have changed; returns how to stop. */
export const onLook = (f: () => void) => {
  listeners.add(f);
  return () => void listeners.delete(f);
};

/** Shows a look, and keeps it for the next start. */
function show(look: Look) {
  if (look.design !== now.design || JSON.stringify(look.vars) !== JSON.stringify(now.vars)) bars = {}; // of other colours
  now = look;
  if (look.theme === 'auto') delete root.dataset.theme;
  else root.dataset.theme = look.theme;
  root.dataset.design = look.design;
  for (const v of VARS) {
    if (look.vars[v]) root.style.setProperty(v, look.vars[v]);
    else root.style.removeProperty(v);
  }
  around();
}
/** Changes the look. The old one fades into the new one, where the browser can do that. */
export function wear(look: Look) {
  if (JSON.stringify(look) === JSON.stringify(wanted)) return;
  wanted = look;
  if (!document.startViewTransition || !moves() || document.visibilityState !== 'visible') return show(look);
  // When the next change comes before this one is over, the browser drops the movement, not the change. Whoever tries
  // several quickly gets the last one, also when that is the one they began with.
  document.startViewTransition(() => show(wanted)).ready.catch(() => {});
}
/** Shows the look of the last time, before anything else is known. */
export function wearLast() {
  const l = lastLook() as Partial<Kept> | null;
  if (!l || typeof l !== 'object') return show(now);
  const { theme, design, own, vars } = { ...PLAIN, ...l };
  seen = l.seen ?? null;
  bars = { ...l.bars };
  now = wanted = { theme, design, own, vars: { ...vars } };
  show(now);
}
