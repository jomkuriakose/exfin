/**
 * Makes the phone's Back button (or back swipe) close an open dialog instead of changing the page behind it.
 * Each open dialog owns one history entry. Back removes the entry and closes the dialog; closing the
 * dialog any other way removes its entry, so Back never needs an extra press.
 */
interface Entry {
  id: string;
  close: () => void;
  closed: boolean;
}
let entries: Entry[] = [],
  own = false,
  next: (() => void) | null = null;

addEventListener('popstate', () => {
  if (own) {
    own = false;
    const f = next;
    next = null;
    f?.();
    return;
  }
  const top = entries.at(-1);
  if (top && history.state?.dialog !== top.id) {
    entries.pop();
    top.closed = true;
    top.close();
    setTimeout(settle);
  }
});
function settle() {
  if (own) return;
  let n = 0;
  if (history.state?.dialog === entries.at(-1)?.id)
    while (entries.at(-1)?.closed) {
      entries.pop();
      n++;
    }
  else entries = entries.filter(e => !e.closed); // someone moved to another page with the dialog open
  if (n) {
    own = true;
    history.go(-n);
  } else if (next) {
    const f = next;
    next = null;
    f();
  }
}
export function dialogOpened(close: () => void): () => void {
  const e: Entry = { id: crypto.randomUUID(), close, closed: false };
  history.pushState({ dialog: e.id }, '');
  entries.push(e);
  return () => {
    if (!e.closed) {
      e.closed = true;
      setTimeout(settle);
    }
  };
}
/** Goes to a page, after any dialog that is closing has taken its history entry away. */
export function go(to: string, replace = false) {
  const move = () => {
    if (replace) location.replace(`#/${to}`);
    else location.hash = `/${to}`;
  };
  if (!entries.length && !own) return move();
  next = move;
  setTimeout(settle);
}
