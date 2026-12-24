/**
 * Makes every tap on a button count on iPhone and iPad.
 * iOS turns a tap into a click by itself, but not while it is still busy with the tap before: then the page gets the
 * touch and no click ever follows, so the button seems dead until it is pressed again. Here the button is pressed
 * after all when no click has come. The clicks iOS does make stay its own, because only those may open the keyboard.
 * @module
 */
/** What a tap presses. Everything else, such as a text box, a list to choose from or a link to a website, stays with iOS. */
const PRESSED =
    'button, a[href^="#/"]:not([target]), [role="option"], input[type="checkbox"], input[type="radio"], label:has(input[type="checkbox"], input[type="radio"])',
  /** A finger that moved further than this many pixels was not tapping. */
  STILL = 10,
  /** Held longer than this many milliseconds, it is a long press. */
  LONG = 600,
  /** So soon after the page moved, a touch is there to stop it, not to press what happens to pass by. */
  SCROLLED = 150,
  /** How long iOS gets to make its click. */
  WAIT = 300,
  /** The same, once iOS has begun its press. It can still give that up, when the next touch comes. */
  BEGUN = 700,
  /** How long a click may still come after ExFin has pressed the button itself. It is then left out. */
  LATE = 1500;

interface Tap {
  el: HTMLElement;
  x: number;
  y: number;
  /** iOS has begun its own press. */
  begun: boolean;
  /** ExFin has pressed the button itself. */
  pressed: boolean;
  /** When it is up, ExFin presses. */
  timer?: ReturnType<typeof setTimeout>;
}

/**
 * Watches for taps that iOS makes no click of, and presses the button for them.
 * @returns stops it
 */
export function everyTap(): () => void {
  let from: { el: HTMLElement; x: number; y: number; at: number } | null = null,
    scrolled = -SCROLLED,
    taps: Tap[] = [];
  const near = (t: { x: number; y: number }, x: number, y: number) => Math.hypot(t.x - x, t.y - y) <= STILL,
    done = (t: Tap) => {
      clearTimeout(t.timer);
      taps = taps.filter(x => x !== t);
    },
    /** Taps count in the order they were made: the ones before this that still wait go first. */
    before = (t: Tap) => {
      for (const x of taps.slice(0, taps.indexOf(t))) if (!x.pressed) press(x);
    },
    press = (t: Tap) => {
      if (!taps.includes(t) || t.pressed) return;
      before(t);
      const { el, x, y } = t,
        there = document.elementFromPoint(x, y);
      // The page may have changed meanwhile: only what was under the finger is pressed.
      if (!el.isConnected || !there || !el.contains(there) || el.matches(':disabled')) return done(t);
      t.pressed = true;
      clearTimeout(t.timer);
      t.timer = setTimeout(done, LATE, t);
      const event = (type: string) =>
        new MouseEvent(type, { bubbles: true, cancelable: true, composed: true, detail: 1, clientX: x, clientY: y });
      // As a click does: the box being typed in is left, unless the button wants to keep it.
      const leave = !t.begun && there.dispatchEvent(event('mousedown')),
        now = document.activeElement;
      if (leave && now instanceof HTMLElement && now !== document.body && !el.contains(now)) now.blur();
      (there.isConnected ? there : el).dispatchEvent(event('click'));
    };
  const scroll = (e: Event) => {
      scrolled = e.timeStamp;
    },
    start = (e: TouchEvent) => {
      const t = e.touches[0],
        el = e.target instanceof Element ? e.target.closest<HTMLElement>(PRESSED) : null;
      from =
        el && t && e.touches.length === 1 && e.timeStamp - scrolled > SCROLLED
          ? { el, x: t.clientX, y: t.clientY, at: e.timeStamp }
          : null;
    },
    cancel = () => {
      from = null;
    },
    end = (e: TouchEvent) => {
      const was = from,
        t = e.changedTouches[0];
      from = null;
      if (!was || !t || e.touches.length || e.defaultPrevented) return;
      if (!near(was, t.clientX, t.clientY) || e.timeStamp - was.at > LONG) return;
      const tap: Tap = { el: was.el, x: t.clientX, y: t.clientY, begun: false, pressed: false };
      taps.push(tap);
      tap.timer = setTimeout(press, WAIT, tap);
    },
    /** iOS has begun its own press, so the click will most likely follow. */
    down = (e: MouseEvent) => {
      const t = e.isTrusted && taps.find(x => !x.pressed && near(x, e.clientX, e.clientY));
      if (!t) return;
      before(t);
      t.begun = true;
      clearTimeout(t.timer);
      t.timer = setTimeout(press, BEGUN, t);
    },
    click = (e: MouseEvent) => {
      const t = e.isTrusted && taps.find(x => near(x, e.clientX, e.clientY));
      if (!t) return;
      if (!t.pressed) before(t);
      done(t);
      if (!t.pressed) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
  const all: [string, (e: never) => void][] = [
    ['scroll', scroll],
    ['touchstart', start],
    ['touchend', end],
    ['touchcancel', cancel],
    ['mousedown', down],
    ['click', click],
  ];
  for (const [type, f] of all) addEventListener(type, f as EventListener, { capture: true, passive: type !== 'click' });
  return () => {
    taps = [];
    for (const [type, f] of all) removeEventListener(type, f as EventListener, { capture: true });
  };
}
