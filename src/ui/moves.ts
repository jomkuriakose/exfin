/**
 * Movement that styles alone can't do: something that is taken off the page leaves softly, instead of being gone from
 * one picture to the next. Nothing waits for it, and it takes no taps.
 * @module
 */

/** Whether movement is wanted: devices have a setting for less of it. */
export const moves = () => !matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Removes it when its movement is over, or a moment later where the browser doesn't say so. */
function gone(el: HTMLElement) {
  const end = () => el.remove();
  el.addEventListener('animationend', e => e.target === el && end());
  setTimeout(end, 500);
}
/**
 * Call it just before a dialog is taken off the page. The same dialog comes back for a moment, above everything, only
 * to be seen.
 */
export function leaves(d: HTMLDialogElement) {
  if (!d.open || !d.showPopover || !moves()) return;
  const { left, top, width, height } = d.getBoundingClientRect(),
    down = [...d.querySelectorAll('*')].filter(x => x.scrollTop).map(x => [x, x.scrollTop] as const);
  // By then it has been taken off, and nothing has been drawn yet.
  queueMicrotask(() => {
    if (d.isConnected) return;
    d.close();
    d.inert = true;
    d.ariaHidden = 'true';
    d.popover = 'manual';
    d.classList.add('leaving');
    Object.assign(d.style, {
      inset: 'auto',
      left: `${left}px`,
      top: `${top}px`,
      width: `${width}px`,
      height: `${height}px`,
      maxWidth: 'none',
      maxHeight: 'none',
      margin: '0',
    });
    document.body.append(d);
    d.showPopover();
    for (const [x, by] of down) x.scrollTop = by;
    gone(d);
  });
}

/* ---------- The first sight ---------- */
let began = 0,
  left = 0,
  shown = 0;
/**
 * How far the opening screen has come, in milliseconds. It is drawn by index.html, then by Root, then by App. They all
 * go on with one movement, so that it does not start over each time.
 */
export function splashAge(): number {
  const now = performance.now();
  if (!shown && left && now - left > 100) began = now;
  return now - began;
}
/**
 * Call it when an opening screen is put on the page; returns what to do when it is taken off. If it could be seen by
 * then, it fades over what comes after it.
 */
export function splash(el: HTMLElement): () => void {
  shown++;
  return () => {
    shown--;
    left = performance.now();
    const seen = Number(getComputedStyle(el).opacity) > 0.05;
    queueMicrotask(() => {
      if (shown || el.isConnected || !seen || !moves()) return;
      el.classList.add('leaving');
      el.ariaHidden = 'true';
      el.removeAttribute('role');
      document.body.append(el);
      gone(el);
    });
  };
}

/* ---------- Pages ---------- */
/** When something was pressed last. The start of the page counts as well. */
let pressed = 0;
/** Call it when the app or the lock screen is about to show: it comes up softly, also without a press. */
export function appears() {
  pressed = performance.now();
  document.documentElement.removeAttribute('data-still');
}
/**
 * A new page comes up softly after a press. After Back or a swipe it is simply there: phones then move a picture of
 * the page themselves, and a second movement after that one would look like a flicker.
 */
export function followPresses() {
  const press = () => {
    pressed = performance.now();
  };
  for (const type of ['click', 'keydown']) addEventListener(type, press, { capture: true, passive: true });
  addEventListener('hashchange', () =>
    document.documentElement.toggleAttribute('data-still', performance.now() - pressed > 1000),
  );
}
