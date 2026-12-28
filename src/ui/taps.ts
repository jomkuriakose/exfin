/**
 * Makes every press on a button count.
 *
 * Everywhere: a form can move while the finger or the mouse button is down, for example because the keyboard opens or
 * closes. The press then ends beside the button, and the browser gives the click to what lies around it. Here the
 * button that was pressed gets it.
 *
 * On Android: Chrome answers a finger that rests a little longer on a link with a menu for websites (open in Chrome,
 * copy the address), and makes no click when it is lifted, for buttons too. In an app, holding a button and letting go
 * is a press like any other, so that is what it is here. On an iPhone `-webkit-touch-callout` in styles.css keeps
 * Safari's preview away.
 *
 * On iPhone and iPad: iOS turns a tap into a click by itself, but not while it is still busy with the tap before: then the page gets the
 * touch and no click ever follows, so the button seems dead until it is pressed again. Here the button is pressed
 * after all when no click has come. The clicks iOS does make stay its own, because only those may open the keyboard.
 * It also makes none when the finger rested for longer than about a second. That is a press here as well.
 * @module
 */
/** What a tap presses. Everything else, such as a text box, a list to choose from or a link to a website, stays with iOS. */
const PRESSED =
    'button, a[href^="#/"]:not([target]), [role="option"], input[type="checkbox"], input[type="radio"], label:has(input[type="checkbox"], input[type="radio"])',
  /** A finger that moved further than this many pixels was not tapping. */
  STILL = 10,
  /** So soon after the page moved, a touch is there to stop it, not to press what happens to pass by. */
  SCROLLED = 150,
  /** How long iOS gets to make its click. */
  WAIT = 300,
  /** The same, once iOS has begun its press. It can still give that up, when the next touch comes. */
  BEGUN = 700,
  /** How long a click may still come after ExFin has pressed the button itself. It is then left out. */
  LATE = 1500;

/** What a press began on, and where that was then. */
interface Aim {
  el: HTMLElement;
  /** Where the finger or the mouse is. */
  x: number;
  y: number;
  /** Where the button was, and what it said. */
  top: number;
  left: number;
  text: string | null;
}
const pressable = (t: EventTarget | null) => (t instanceof Element ? t.closest<HTMLElement>(PRESSED) : null),
  aim = (el: HTMLElement, x: number, y: number): Aim => {
    const { top, left } = el.getBoundingClientRect();
    return { el, x, y, top, left, text: el.textContent };
  },
  near = (t: { x: number; y: number }, x: number, y: number) => Math.hypot(t.x - x, t.y - y) <= STILL,
  /** The finger rested on words to mark them. That is no press. */
  marked = (el: HTMLElement) => {
    const s = getSelection();
    return !!s && !s.isCollapsed && s.containsNode(el, true);
  },
  /** The button has moved since, is still the same one, and nothing covers it. */
  slid = ({ el, top, left, text }: Aim) => {
    const b = el.getBoundingClientRect();
    return (
      el.isConnected &&
      Math.hypot(b.top - top, b.left - left) > 1 &&
      el.textContent === text &&
      !el.matches(':disabled') &&
      el.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2))
    );
  };

/**
 * Watches for clicks that miss their button because it moved during the press, and gives them to the button. A finger
 * that rests on a button and lets go presses it as well.
 * Not for iPhone and iPad, where {@link everyTap} does this too.
 * @returns stops it
 */
export function everyPress(): () => void {
  let from: Aim | null = null,
    held = false,
    lifted = false;
  /** For a press the browser makes no click of. Should it ever do, then that click comes first and counts. */
  const press = (was: Aim) =>
    setTimeout(() => {
      if (from !== was) return;
      from = null;
      if (was.el.isConnected) was.el.click();
    });
  const down = (e: PointerEvent) => {
      held = lifted = false;
      const el = e.isPrimary && !e.button ? pressable(e.target) : null;
      from = el && aim(el, e.clientX, e.clientY);
    },
    // Letting go somewhere else is how a person changes their mind.
    up = (e: PointerEvent) => {
      if (from && !near(from, e.clientX, e.clientY)) from = null;
      lifted = true;
      if (held && from) press(from);
    },
    cancel = () => {
      from = null;
    },
    /**
     * The finger has rested on a button for long enough to bring up the menu. Windows brings it up only once the finger
     * is lifted. A mouse keeps its menu.
     */
    menu = (e: MouseEvent) => {
      if (!from || (e as PointerEvent).pointerType !== 'touch' || pressable(e.target) !== from.el) return;
      e.preventDefault();
      held = true;
      if (lifted) press(from);
    },
    click = (e: MouseEvent) => {
      const was = from,
        t = e.target;
      if (!e.isTrusted || !was) return;
      from = null;
      // After a press that ends elsewhere, the browser clicks what holds both places.
      if (!(t instanceof Element) || was.el.contains(t) || !t.contains(was.el) || !slid(was)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      was.el.click();
    };
  const all: [string, (e: never) => void][] = [
    ['pointerdown', down],
    ['pointerup', up],
    ['pointercancel', cancel],
    ['contextmenu', menu],
    ['click', click],
  ];
  for (const [type, f] of all) addEventListener(type, f as EventListener, { capture: true });
  return () => {
    for (const [type, f] of all) removeEventListener(type, f as EventListener, { capture: true });
  };
}

interface Tap extends Aim {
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
  let from: Aim | null = null,
    scrolled = -SCROLLED,
    taps: Tap[] = [];
  const done = (t: Tap) => {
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
        under = document.elementFromPoint(x, y),
        there = under && el.contains(under) ? under : slid(t) ? el : null;
      // The page may have changed meanwhile: only what was under the finger is pressed, also when it has moved.
      if (!el.isConnected || !there || el.matches(':disabled')) return done(t);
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
        el = pressable(e.target);
      from =
        el && t && e.touches.length === 1 && e.timeStamp - scrolled > SCROLLED ? aim(el, t.clientX, t.clientY) : null;
    },
    cancel = () => {
      from = null;
    },
    end = (e: TouchEvent) => {
      const was = from,
        t = e.changedTouches[0];
      from = null;
      if (!was || !t || e.touches.length || e.defaultPrevented) return;
      if (!near(was, t.clientX, t.clientY) || marked(was.el)) return;
      const tap: Tap = { ...was, x: t.clientX, y: t.clientY, begun: false, pressed: false };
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
      // iOS clicks what is under the finger now. If the button has moved away from there, that is something else.
      const missed = !t.pressed && e.target instanceof Node && !t.el.contains(e.target) && slid(t);
      if (!t.pressed && !missed) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (missed) t.el.click();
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
