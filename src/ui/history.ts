/**
 * Makes the phone's Back button (or back swipe) close an open dialog instead of changing the page behind it.
 * Each open dialog owns history entries. Back removes one and asks the dialog to close; closing the dialog any
 * other way removes its entries, so Back never needs an extra press.
 *
 * A dialog that may refuse, to ask first, needs an entry for each Back it answers. Chrome skips entries added
 * without a tap or a key press, and would leave the app, so they are added while someone fills in the form.
 *
 * In the installed app on an Android phone, Back on Home closes ExFin, as people know it from other apps.
 * @module
 */
import { ANDROID_APP } from './device';

interface Entry {
  id: string;
  /** False: it stays open. With `force` it has to close. */
  close: (force: boolean) => boolean;
  url: string;
  closed: boolean;
  /** How many history entries it has now. */
  depth: number;
}
/** One to show the question, one to take it away again, and one to close. */
const SPARE = 3;
let entries: Entry[] = [],
  own = false,
  leaving = false,
  homing = false,
  trips = 0,
  next: (() => void) | null = null;

const push = (e: Entry) => history.pushState({ dialog: e.id, n: ++e.depth }, '');
/** Whether the last move was forward. Browsers without this always say no. */
let forward = false;
type Moves = EventTarget & {
  currentEntry: { index: number } | null;
  entries(): { sameDocument: boolean }[];
};
const moves = (globalThis as { navigation?: Moves }).navigation;
moves?.addEventListener('currententrychange', e => {
  forward = ((e as Event & { from?: { index: number } }).from?.index ?? 0) < (moves.currentEntry?.index ?? 0);
});
addEventListener('popstate', () => {
  if (own) {
    own = false;
    if (homing) return arrived();
    if (skip()) return;
    const f = next;
    next = null;
    f?.();
    return;
  }
  const top = entries.at(-1);
  if (!top) return void (forward || skip());
  if (history.state?.dialog === top.id) {
    const back = history.state.n < top.depth;
    top.depth = history.state.n;
    if (back) top.close(false);
    return;
  }
  top.depth = 0;
  // At another address the app itself moved on, for example after saving. Only Back may be refused.
  if (!top.close(location.href !== top.url)) return push(top);
  entries.pop();
  top.closed = true;
  setTimeout(settle);
});
/**
 * Goes past the history entries of a dialog that is not there any more. They stay behind when the page is loaded
 * again with a dialog open, or when someone moves to another page with one open.
 * @returns whether there were any. Then a popstate event follows
 */
function skip(): boolean {
  const s = history.state;
  if (own || leaving || entries.length || !s?.dialog) return false;
  own = true;
  history.go(-(s.n || 1));
  // A browser that has thrown away the oldest entries has nowhere to go, and says nothing. Buttons must not wait for it.
  setTimeout(() => {
    if (!own || history.state?.dialog !== s.dialog) return;
    history.replaceState(null, '');
    dispatchEvent(new PopStateEvent('popstate'));
  }, 1000);
  return true;
}
/** Before the app is shown: takes away what the dialogs of the page before it left in the history. */
export const tidyHistory = () =>
  new Promise<void>(done => {
    if (!skip()) return done();
    next = done;
  });
function settle() {
  if (own || leaving) return;
  let n = 0;
  if (history.state?.dialog === entries.at(-1)?.id) while (entries.at(-1)?.closed) n += entries.pop()!.depth;
  else entries = entries.filter(e => !e.closed); // someone moved to another page with the dialog open
  if (n) {
    own = true;
    history.go(-n);
  } else if (next) {
    const f = next;
    next = null;
    f();
  } else endAtHome();
}
const atHome = () => /^(#\/?(home)?)?$/.test(location.hash);
/**
 * Coming to Home ends the way back: Back would go through the pages seen before, one by one, and closes the app only
 * after the last of them. Nothing on a page can close the app, but Back on the first page does. So this goes back to the
 * first page and makes that one Home. Nothing of it can be seen.
 */
function endAtHome() {
  if (own || leaving || entries.length || !atHome()) return;
  const all = moves?.entries() ?? [],
    at = moves?.currentEntry?.index ?? 0;
  let first = at;
  // A page from before a visit to Google would load ExFin anew.
  while (all[first - 1]?.sameDocument) first--;
  if (first === at) return;
  own = homing = true;
  const mine = ++trips;
  history.go(first - at);
  // If the browser goes nowhere, it says nothing. Buttons must not wait for it.
  setTimeout(() => homing && mine === trips && arrived(), 1000);
}
/** The first page is there. The address changes before anyone is told of a new page, so that page is never shown. */
function arrived() {
  own = homing = false;
  history.replaceState(null, '', '#/home');
  history.scrollRestoration = 'manual';
  scrollTo(0, 0);
  // A form that was opened in this moment needs its place in the history again.
  entries = entries.filter(e => !e.closed);
  for (const e of entries) {
    e.depth = 0;
    push(e);
  }
  const f = next;
  next = null;
  f?.();
}
/** Makes Back on Home close the app, where ExFin is an app on an Android phone. Returns how to stop. */
export function homeCloses(): () => void {
  if (!ANDROID_APP) return () => {};
  const later = () => {
    // Going back to the first page, the browser would also scroll to where that page was left. Home opens at its top.
    history.scrollRestoration = atHome() ? 'manual' : 'auto';
    setTimeout(endAtHome); // after those who show the new page
  };
  later();
  addEventListener('hashchange', later);
  return () => removeEventListener('hashchange', later);
}
/**
 * Tells the Back button about a dialog that has just opened.
 * @param close closes the dialog. It returns false if the person still has to confirm; `force` skips that.
 */
export function dialogOpened(close: (force: boolean) => boolean): {
  /** Call on a tap or key press, once the dialog has something to lose. */
  keep: () => void;
  /** Call when the dialog has closed. */
  gone: () => void;
} {
  const e: Entry = { id: crypto.randomUUID(), close, url: location.href, closed: false, depth: 0 };
  push(e);
  entries.push(e);
  return {
    keep: () => {
      if (!own && !e.closed && entries.at(-1) === e && history.state?.dialog === e.id) while (e.depth < SPARE) push(e);
    },
    gone: () => {
      if (!e.closed) {
        e.closed = true;
        setTimeout(settle);
      }
    },
  };
}
/** Goes to a page, after any dialog that is closing has taken its history entry away. */
export function go(to: string, replace = false) {
  const move = () => {
    if (replace) return location.replace(`#/${to}`);
    if (location.hash === `#/${to}`) return;
    // Setting location.hash right after a step back sometimes replaces the page in Safari, and Back then skips it.
    history.pushState(null, '', `#/${to}`);
    dispatchEvent(new HashChangeEvent('hashchange'));
  };
  if (!entries.length && !own) return move();
  next = move;
  setTimeout(settle);
}
/**
 * Makes links to ExFin's own pages work like buttons.
 * - A hand that moves a little while pressing starts to drag a link, and the browser then forgets the click.
 * - Just after a dialog has closed, its step back in the history is still to come and would undo the click.
 * @returns stops it
 */
export function steadyLinks(): () => void {
  const link = (e: Event) => (e.target as Element | null)?.closest?.<HTMLAnchorElement>('a[href^="#/"]'),
    drag = (e: Event) => void (link(e) && e.preventDefault()),
    click = (e: MouseEvent) => {
      const a = link(e);
      if (!a || e.defaultPrevented || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      if (!own && !entries.length) return; // nothing is closing: the browser does it best
      if (entries.some(x => !x.closed)) return; // a link in an open dialog closes that dialog
      e.preventDefault();
      go(a.getAttribute('href')!.slice(2));
    };
  document.addEventListener('dragstart', drag);
  document.addEventListener('click', click);
  return () => {
    document.removeEventListener('dragstart', drag);
    document.removeEventListener('click', click);
  };
}
/** Before the page is loaded again from elsewhere: a dialog that closes now no longer steps back, which would stop that. */
export const holdHistory = () => void (leaving = true);
/**
 * Loads ExFin again, from any dialog. A dialog that closes meanwhile would step back in the history, and that makes
 * the browser forget the loading, so from here on none does.
 *
 * The page is gone at once. Otherwise the next screen would show for a moment, for example the first one after
 * everything was erased, and a press on it would lead nowhere.
 * @param to the page to open, or the same one
 * @returns never finishes: the page is on its way out
 */
export function startOver(to?: string): Promise<never> {
  document.getElementById('root')!.style.display = 'none';
  const move = () => {
    leaving = true;
    if (to) location.hash = `/${to}`;
    location.reload();
  };
  if (own) next = move;
  else move();
  return new Promise<never>(() => {});
}
