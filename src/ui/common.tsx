/**
 * Parts that many screens use: navigation, messages, dialogs, fields and icons.
 * @module
 */
import { isNews } from '../lib/notices';
import { lockAll } from '../data/lock';
import { useHeld, useStore, type Snapshot } from '../data/store';
import { flushSync } from 'react-dom';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { coffeePage } from '../lib/links';
import type { Account, Data, ID } from '../lib/types';
import { ME } from '../lib/types';
import { digits, fmt, numberLocale, parseAmount, tidyAmount, toInput } from '../lib/money';
import { tagPath } from '../lib/ledger';
import { groupOf, jointOf } from '../lib/joint';
import { tagIcon } from '../lib/tagicons';
import { ensureCategory, ensureTag, normalCategory, normalTag } from '../data/actions';
import { dialogOpened, go } from './history';
import { COIN, SLICE } from './look';
import { leaves, splash, splashAge } from './moves';

/** All data, for the screens. Provided by App. */
export const DataCtx = createContext<Data>(null!);
/** The data from {@link DataCtx}. */
export const useData = () => useContext(DataCtx);
/** A person's name, or "You". A joint group can stand in a person's place, and has its own name. */
export const personName = (d: Pick<Data, 'people' | 'groups'>, id: ID) =>
  id === ME ? 'You' : (jointOf(d.groups).get(id)?.name ?? d.people.find(p => p.id === id)?.name ?? 'Someone');
/** Names in one line, from A to Z, after "You". */
export const namesOf = (d: Pick<Data, 'people' | 'groups'>, people: ID[]) =>
  [
    ...people.filter(p => p === ME),
    ...people.filter(p => p !== ME).sort((a, b) => personName(d, a).localeCompare(personName(d, b))),
  ]
    .map(p => personName(d, p))
    .join(', ');

/* ---------- Routing: #/page/id?query ---------- */
const sub = (f: () => void) => {
  addEventListener('hashchange', f);
  return () => removeEventListener('hashchange', f);
};
/** The page to show, from the part of the address after the #. */
export function useRoute() {
  const hash = useSyncExternalStore(sub, () => location.hash);
  const [path, q = ''] = hash.replace(/^#\/?/, '').split('?');
  const [page = '', id] = path.split('/');
  return { page: page || 'home', id, query: new URLSearchParams(q) };
}
let mouseAt = '',
  moved = false;
addEventListener(
  'pointermove',
  e => {
    const now = `${e.screenX} ${e.screenY}`;
    moved = !!mouseAt && now !== mouseAt;
    mouseAt = now;
  },
  true,
);
/**
 * For a list where the entry below the mouse is the chosen one: whether the mouse has really moved. Safari also reports a
 * move when the list has just appeared below a mouse that rests, and Enter would then open something else.
 */
export const mouseMoved = () => moved;
export { go };

/* ---------- Icons ---------- */
const P: Record<string, string> = {
  home: 'M3 11l9-8 9 8M5 9.5V21h14V9.5M10 21v-6h4v6',
  list: 'M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01',
  people:
    'M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2M9 11a4 4 0 100-8 4 4 0 000 8M22 21v-2a4 4 0 00-3-3.9M16 3.1a4 4 0 010 7.8',
  more: 'M4 6h16M4 12h16M4 18h16',
  plus: 'M12 5v14M5 12h14',
  up: 'M12 19V5M5 12l7-7 7 7',
  x: 'M6 6l12 12M18 6L6 18',
  left: 'M15 5l-7 7 7 7',
  right: 'M9 5l7 7-7 7',
  left2: 'M12 5l-7 7 7 7M19 5l-7 7 7 7',
  right2: 'M5 5l7 7-7 7M12 5l7 7-7 7',
  calendar: 'M4 5h16v16H4zM4 10h16M8 3v4M16 3v4',
  card: 'M3 6h18v12H3zM3 10h18M7 15h3',
  budget: 'M12 3a9 9 0 109 9h-9zM15 3.5A9 9 0 0120.5 9H15z',
  chart: 'M4 20V10M10 20V4M16 20v-7M21 20H3',
  repeat: 'M17 2l4 4-4 4M3 11V9a3 3 0 013-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 01-3 3H3',
  trend: 'M3 17l6-6 4 4 8-9M15 6h6v6',
  info: 'M12 21a9 9 0 100-18 9 9 0 000 18M12 11v5M12 8h.01',
  help: 'M12 21a9 9 0 100-18 9 9 0 000 18M9.500 9.500a2.500 2.500 0 114 2c-1 .7-1.500 1.200-1.500 2.200M12 17h.01',
  coins:
    'M12 8c4.4 0 8-1.3 8-3s-3.6-3-8-3-8 1.3-8 3 3.6 3 8 3zM4 5v7c0 1.700 3.600 3 8 3s8-1.300 8-3V5M4 12v7c0 1.700 3.600 3 8 3s8-1.300 8-3v-7',
  target: 'M12 21a9 9 0 100-18 9 9 0 000 18M12 16a4 4 0 100-8 4 4 0 000 8M12 12h.01',
  bolt: 'M13 2L4 14h7l-1 8 9-12h-7z',
  tag: 'M20 13l-7 7a2 2 0 01-3 0l-7-7V3h10l7 7a2 2 0 010 3zM7.500 7.500h.01',
  file: 'M14 3H6v18h12V7zM14 3v4h4M12 11v6M9 14l3 3 3-3',
  cloud: 'M7 18a5 5 0 01-.5-10A6 6 0 0118 9a4.500 4.500 0 010 9M12 12v8M9 15l3-3 3 3',
  gear: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 9.500a2.500 2.500 0 100-5 2.500 2.500 0 000 5M8 19.500a2.500 2.500 0 100-5 2.500 2.500 0 000 5',
  bell: 'M6 9a6 6 0 0112 0c0 6 2.500 7.500 2.500 7.500h-17S6 15 6 9M10 20a2.200 2.200 0 004 0',
  search: 'M11 18a7 7 0 100-14 7 7 0 000 14M21 21l-5-5',
  alert: 'M12 3l10 18H2zM12 10v5M12 18h.01',
  check: 'M4 12l6 6L20 6',
  contacts:
    'M5 3h15v18H5zM5 8H3M5 12H3M5 16H3M12.5 11.500a2.500 2.500 0 100-5 2.500 2.500 0 000 5M8.500 17a4 4 0 018 0',
  user: 'M12 12a4 4 0 100-8 4 4 0 000 8M4 21v-1a6 6 0 016-6h4a6 6 0 016 6v1',
  lock: 'M6 11h12v10H6zM8.5 11V7.500a3.500 3.500 0 017 0V11M12 15v2',
  share: 'M12 15V3M8 7l4-4 4 4M5 12v9h14v-9',
};
/**
 * A line icon.
 * @param n its name in the list of drawings
 */
export const Icon = ({ n, size = 20 }: { n: string; size?: number }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden
  >
    <path d={P[n]} />
  </svg>
);

/* ---------- Toasts ---------- */
type Toast = {
  id: number;
  text: string;
  bad?: boolean;
  action?: { label: string; run: () => void };
  /** It is on its way out. */
  leaving?: boolean;
};
let toasts: Toast[] = [];
const subs = new Set<() => void>();
let tid = 0;
const emit = (t: Toast[]) => {
  toasts = t;
  subs.forEach(f => f());
};
/** Lets a message go: it fades first. */
const drop = (id: number) => {
  emit(toasts.map(t => (t.id === id ? { ...t, leaving: true } : t)));
  setTimeout(() => emit(toasts.filter(t => t.id !== id)), 180);
};
/**
 * Shows a short message at the bottom.
 * @param opts bad: an error, shown longer. action: a button, such as Undo
 */
export function toast(text: string, opts: Omit<Toast, 'id' | 'text'> = {}) {
  const id = ++tid;
  emit([...toasts.slice(-2), { id, text, ...opts }]);
  setTimeout(drop, opts.action || opts.bad ? 8000 : 3500, id);
}
/** Shows what went wrong. */
export const fail = (e: unknown) =>
  toast(e instanceof Error ? e.message : 'Something went wrong. Try again.', { bad: true });
/** Says why nothing seems to be saved: another tab keeps the storage to itself. Lies above an open form too. */
function Held() {
  const held = useHeld(),
    box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (held) box.current?.showPopover?.();
  }, [held]);
  return held ? (
    <div className="held" role="status" popover="manual" ref={box}>
      Waiting for another ExFin tab or window. Close the others, and this one goes on by itself. Nothing you entered is
      lost while it stays open.
    </div>
  ) : null;
}
/** The messages now on screen. */
export function Toasts() {
  const list = useSyncExternalStore(
    f => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => toasts,
  );
  return (
    <>
      <Held />
      <div className="toasts" role="status">
        {list.map(t => (
          <div key={t.id} className={`toast ${t.bad ? 'bad' : ''} ${t.leaving ? 'leaving' : ''}`}>
            {t.text}
            {t.action && (
              <button
                disabled={t.leaving}
                onClick={() => {
                  t.action!.run();
                  drop(t.id);
                }}
              >
                {t.action.label}
              </button>
            )}
          </div>
        ))}
      </div>
    </>
  );
}

/* ---------- Layout pieces ---------- */
/** The number pad on iPhone and iPad has no minus key. An iPad calls itself a Mac, but has touch. */
export const IOS =
  /iP(hone|ad|od)/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
/**
 * From iOS 26, the bar with the arrows and tick floats above the keyboard. When Safari moves the page to show
 * the box being typed in, it counts the bar as covered. When the box was already visible, it doesn't, and the
 * bar hides the buttons. Keyboards alone cover up to about 350px of the screen, so less than 365px means the
 * bar was not counted. A wrong guess only leaves a gap. An installed app may not state its version. Its page
 * starts below the clock, so there the page's own height counts, not the screen's.
 */
const FLOATING_BAR = IOS && Number(/Version\/(\d+)/.exec(navigator.userAgent)?.[1] ?? 26) >= 26;
/** The height of the page without a keyboard, for the width it has now. */
let tall = 0,
  wide = 0;
const measure = () => {
  const { clientWidth, clientHeight } = document.documentElement;
  if (clientWidth !== wide) [wide, tall] = [clientWidth, 0];
  // Newer iPhones make the page itself smaller for the keyboard, so its height then says nothing about a keyboard.
  tall = IOS ? Math.max(tall, clientHeight) : clientHeight;
};
measure();
addEventListener('resize', measure);
/** Older iPhones slide the keyboard over the page without resizing it, so lift the dialog above the keyboard. Android resizes the page itself. */
function fitAboveKeyboard(d: HTMLElement): () => void {
  const v = window.visualViewport;
  if (!v) return () => {};
  const fit = () => {
    measure();
    const below = Math.round(document.documentElement.clientHeight - v.height - v.offsetTop),
      up = v.scale < 1.05 && tall - v.height > 120;
    up ? d.style.setProperty('--safe', '0px') : d.style.removeProperty('--safe'); // the keyboard covers the home bar
    d.style.maxHeight = up ? `${Math.round(v.height - 8)}px` : '';
    d.style.marginBottom = up ? `${Math.max(0, below)}px` : '';
    d.style.paddingBottom =
      up &&
      FLOATING_BAR &&
      ((navigator as { standalone?: boolean }).standalone ? tall : screen.height - 60) - v.height < 365
        ? '56px'
        : '';
  };
  const resized = () => {
    fit();
    const box = document.activeElement;
    if (box && box !== d && d.contains(box)) box.scrollIntoView({ block: 'nearest' });
  }; // the letter keyboard is taller than the number pad
  fit();
  v.addEventListener('resize', resized);
  v.addEventListener('scroll', fit);
  return () => {
    v.removeEventListener('resize', resized);
    v.removeEventListener('scroll', fit);
  };
}
/** Typing needs a keyboard on the screen here, which covers half of it. */
export const TOUCH = () => matchMedia('(pointer: coarse)').matches;
/** What a form holds now, to tell whether closing it would lose anything. */
const contents = (d: HTMLElement) =>
  [...d.querySelectorAll<HTMLInputElement>('input, select, textarea')]
    .map(x => (x.type === 'checkbox' ? x.checked : x.value))
    .join('\n') + d.querySelector('form')?.textContent;
/** Choosing from a list and removing a choice. The type buttons do not count: nothing is lost with them. */
const CHOICE = '.pop button, [aria-label^="Remove "], [aria-label^="Change "]';
/**
 * Where a dialog starts. On a phone or tablet not in a box to type in: its keyboard would cover half the form before
 * anyone has looked at it. It opens when the box is tapped. Only a search starts typing at once: it was just asked for.
 */
const first = (d: HTMLElement): HTMLElement => {
  const el = d.querySelector<HTMLElement>('[data-focus]'),
    types = el?.matches('textarea, input:not([role="combobox"])');
  // What can't be pressed yet can't be focused either. The browser would then take the X, with a frame around it.
  return el && !el.matches(':disabled') && !(types && TOUCH()) ? el : d;
};
/** A dialog. If it has a form with something new in it, closing it asks first. */
export function Sheet({
  title,
  onClose,
  children,
  wide,
  question,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
  /** Asked by the dialog under it, which answers Back for both. */
  question?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null),
    id = useId(),
    touched = useRef(false),
    before = useRef(''),
    [ask, setAsk] = useState(false);
  /** Says whether it closes now. */
  const close = (force = false) => {
    const d = ref.current;
    if (!force && ask) {
      setAsk(false);
      return false;
    }
    if (!force && d && touched.current && d.querySelector('form') && contents(d) !== before.current) {
      setAsk(true);
      return false;
    }
    onClose();
    return true;
  };
  const latest = useRef(close);
  latest.current = close;
  // Before the dialog is taken off the page, because it has no place on the screen afterwards.
  useLayoutEffect(() => {
    const d = ref.current!;
    return () => leaves(d);
  }, []);
  const keep = useRef<(() => void) | null>(null);
  const touch = () => {
    touched.current = true;
    keep.current?.();
  };
  useEffect(() => {
    const d = ref.current!;
    before.current = contents(d);
    if (!d.open) d.showModal();
    first(d).focus();
    const back = question ? null : dialogOpened(force => latest.current(force)),
      stop = fitAboveKeyboard(d);
    keep.current = back && back.keep;
    return () => {
      stop();
      d.close();
      back?.gone();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      tabIndex={-1}
      className={wide ? 'sheet wide' : 'sheet'}
      aria-labelledby={id}
      onCancel={e => {
        if (e.target !== ref.current) return;
        e.preventDefault();
        close();
      }}
      onClose={e => {
        // After many presses of Escape the browser closes it without listening. Nothing may get lost that way.
        if (e.target !== ref.current || ref.current.open) return;
        setAsk(false);
        ref.current.showModal();
      }}
    >
      <header>
        <h2 id={id}>{title}</h2>
        <button type="button" className="icon" onClick={() => close()} aria-label="Close">
          <Icon n="x" />
        </button>
      </header>
      <div
        className="sheet-body"
        onInput={touch}
        onClickCapture={e => {
          if (touched.current || (e.target as Element).closest(CHOICE)) touch();
        }}
      >
        {children}
      </div>
      {ask && (
        <Confirm
          question
          title="Discard what you entered?"
          text="It has not been saved."
          label="Discard"
          cancel="Keep editing"
          onClose={() => setAsk(false)}
          onYes={onClose}
        />
      )}
    </dialog>
  );
}
/** Asks before something that can't easily be undone. */
export function Confirm({
  title,
  text,
  label,
  cancel = 'Cancel',
  question,
  onYes,
  onClose,
}: {
  title: string;
  text: ReactNode;
  label: string;
  cancel?: string;
  question?: boolean;
  onYes: () => unknown;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <Sheet title={title} onClose={onClose} question={question}>
      <p>{text}</p>
      <div className="actions">
        <button
          className="danger"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await onYes();
              onClose();
            } catch (e) {
              fail(e);
              setBusy(false);
            }
          }}
        >
          {busy ? <Wait>{label}</Wait> : label}
        </button>
        <button onClick={onClose}>{cancel}</button>
      </div>
    </Sheet>
  );
}
/** On every page, if whoever runs the server has one: their Buy Me a Coffee page. */
function Coffee() {
  const { ready, device } = useStore();
  if (!ready || !device.coffee) return null;
  return (
    <a
      className="coffee"
      href={coffeePage(device.coffee)}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Buy me a coffee"
      title="Buy me a coffee"
    >
      <img src="./coffee.svg" alt="" width="18" height="26" />
    </a>
  );
}
/** On every page: locks ExFin at once, for someone who leaves the screen as it is. */
function LockButton() {
  if (!useStore().ready) return null;
  return (
    <button
      className="icon lock"
      aria-label="Lock ExFin"
      title="Lock ExFin"
      onClick={() =>
        void lockAll().then(done => {
          if (done) return;
          go('security');
          toast('Turn on app lock first. After that, this button locks ExFin.');
        }, fail)
      }
    >
      <Icon n="lock" />
    </button>
  );
}
/** On every page: the way to the notifications, and how many are new. */
function Bell() {
  const d = useStore(),
    here = useRoute().page === 'notices',
    fresh = d.ready ? unseen(d).length : 0;
  if (!d.ready || here) return null;
  return (
    <a className="bell" href="#/notices" aria-label={fresh ? `Notifications, ${fresh} new` : 'Notifications'}>
      <Icon n="bell" />
      {fresh > 0 && <b aria-hidden>{fresh > 99 ? '99+' : fresh}</b>}
    </a>
  );
}
/** The notifications that came since the page was last open. */
export const unseen = (d: Snapshot) => d.notices.filter(n => isNews(n) && n.at > (d.device.noticesSeen ?? 0));
/** Where something used to be: goes on to its new place, and leaves no step for the Back button. */
export function Moved({ to }: { to: string }) {
  useEffect(() => location.replace(`${location.pathname}#/${to}`), [to]);
  return null;
}
/** The heading of a page with its buttons, and the content. */
export const Page = ({ title, actions, children }: { title: ReactNode; actions?: ReactNode; children: ReactNode }) => (
  <>
    <header className="page-head">
      <h1>{title}</h1>
      <div className="row">{actions}</div>
      <div className="corner">
        <Coffee />
        <LockButton />
        <Bell />
      </div>
    </header>
    {children}
  </>
);
/**
 * A small "i" that tells more: when a mouse is over it, or when it is pressed. What everyone needs to know, and any
 * warning, stays on the page itself.
 * @param about what it is about, for screen readers
 */
export function More({ about, children }: { about: string; children: ReactNode }) {
  const id = useId(),
    at = useRef<HTMLButtonElement>(null),
    box = useRef<HTMLDivElement>(null),
    leaving = useRef(0);
  const place = useCallback(() => {
    const b = at.current?.getBoundingClientRect(),
      p = box.current;
    if (!b || !p) return;
    const below = b.bottom + 4,
      top = below + p.offsetHeight > innerHeight - 8 ? b.top - 4 - p.offsetHeight : below;
    p.style.left = `${Math.max(8, Math.min(b.left - 12, innerWidth - p.offsetWidth - 8))}px`;
    p.style.top = `${Math.max(8, top)}px`;
  }, []);
  const enter = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    clearTimeout(leaving.current);
    // A click on what is open already must not close it.
    at.current!.popoverTargetAction = 'show';
    if (!box.current!.matches(':popover-open')) box.current!.showPopover();
  };
  const leave = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    at.current!.popoverTargetAction = 'toggle';
    // Long enough to move onto the text, for example to select some of it.
    leaving.current = window.setTimeout(() => box.current?.hidePopover(), 250);
  };
  useEffect(
    () => () => {
      clearTimeout(leaving.current);
      removeEventListener('scroll', place, true); // when the page closes while this is open
    },
    [place],
  );
  return (
    <>
      <button
        ref={at}
        type="button"
        className="icon info"
        aria-label={`More about ${about}`}
        popoverTarget={id}
        onPointerEnter={enter}
        onPointerLeave={leave}
      >
        <Icon n="info" size={18} />
      </button>
      <div
        ref={box}
        id={id}
        popover="auto"
        className="pop more"
        onBeforeToggle={e => {
          if (e.newState !== 'open') return removeEventListener('scroll', place, true);
          requestAnimationFrame(place); // it has no size before, and is not drawn before this
          addEventListener('scroll', place, true);
        }}
        onPointerEnter={enter}
        onPointerLeave={leave}
      >
        {children}
      </div>
    </>
  );
}
/** A box with a heading. `more` is what the small "i" beside the heading tells. */
export const Card = ({
  title,
  more,
  aside,
  children,
  className = '',
}: {
  title?: ReactNode;
  more?: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
}) => (
  <section className={`card ${className}`}>
    {(title || aside) && (
      <div className="card-head">
        <h2>{title}</h2>
        {more && <More about={String(title)}>{more}</More>}
        {aside}
      </div>
    )}
    {children}
  </section>
);
/** The logo, in the colours in use. In dark, coin and slice change places. */
export const Logo = ({ size, busy, label }: { size: number; busy?: boolean; label?: string }) => (
  <svg
    className={busy ? 'logo busy' : 'logo'}
    width={size}
    height={size}
    viewBox="0 0 512 512"
    {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
  >
    <rect width="512" height="512" />
    <path d={COIN} />
    <path d={SLICE} />
  </svg>
);
/** Shown while ExFin opens. index.html holds the same, for the time before this code has loaded. */
export function Splash() {
  const box = useRef<HTMLDivElement>(null),
    [age] = useState(splashAge);
  useLayoutEffect(() => splash(box.current!), []);
  return (
    <div className="splash" role="status" ref={box} style={{ '--age': `${-age}ms` } as CSSProperties}>
      <Logo size={72} />
      <p>Opening ExFin…</p>
    </div>
  );
}
/** Says that something is going on. If it takes longer than a moment, a small ring turns beside the words. */
export const Wait = ({ children }: { children: ReactNode }) => <span className="wait">{children}</span>;
/** Shown instead of an empty list. */
export const Empty = ({ text, action }: { text: string; action?: ReactNode }) => (
  <div className="empty">
    <p>{text}</p>
    {action}
  </div>
);
/** A field with its label, hint and error, linked for screen readers. */
export function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: ReactNode;
  error?: string;
  children: ReactNode;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {error ? <small className="err">{error}</small> : hint && <small>{hint}</small>}
    </label>
  );
}
/** Previous and next, such as for months. */
export const Stepper = ({ label, onStep }: { label: string; onStep: (n: number) => void }) => (
  <div className="stepper">
    <button className="icon" aria-label="Previous" onClick={() => onStep(-1)}>
      <Icon n="left" />
    </button>
    <span aria-live="polite">{label}</span>
    <button className="icon" aria-label="Next" onClick={() => onStep(1)}>
      <Icon n="right" />
    </button>
  </div>
);
/** A choice between a few options, side by side. */
export const Seg = <T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: [T, string][];
  onChange: (v: T) => void;
  label: string;
}) => (
  <div className="seg" role="group" aria-label={label}>
    {options.map(([v, l]) => (
      <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)}>
        {l}
      </button>
    ))}
  </div>
);
/**
 * An amount.
 * @param tone green for positive, red for negative
 */
export const Money = ({ v, cur, sign, tone }: { v: number; cur: string; sign?: boolean; tone?: boolean }) => (
  <span className={`num ${tone ? (v > 0 ? 'pos' : v < 0 ? 'neg' : '') : ''}`}>{fmt(v, cur, { sign })}</span>
);

/** Runs when a form's currency changes to one with a different number of decimals. */
export function useCurrencyChange(cur: string, change: (from: string, to: string) => void) {
  const last = useRef(cur);
  useEffect(() => {
    const from = last.current;
    last.current = cur;
    if (digits(from) !== digits(cur)) change(from, cur);
  }, [cur]);
}
/**
 * Adds the commas to an amount box after a key press, and keeps the cursor where it was.
 * @param shown what the box showed before
 * @returns what it shows now
 */
export function typedAmount(e: React.ChangeEvent<HTMLInputElement>, shown: string, signed?: boolean): string {
  const box = e.target,
    raw = box.value,
    { inputType: how = '', data } = e.nativeEvent as InputEvent,
    pasted = /Paste|Drop/.test(how) || !how || (how === 'insertText' && (data?.length ?? 0) > 1),
    tidy = tidyAmount(raw, { signed, pasted });
  if (tidy !== raw) {
    // The cursor stays behind the same digit, however many commas came or went before it.
    let left = raw.slice(0, box.selectionStart ?? raw.length).replace(/[^\d.-]/g, '').length,
      at = 0;
    while (at < tidy.length && left > 0) if (tidy[at++] !== ',') left--;
    // Delete was pressed in front of a comma: go past it, so that the next press has something to delete.
    if (how === 'deleteContentForward' && tidy === shown && tidy[at] === ',') at++;
    box.value = tidy;
    if (document.activeElement === box) box.setSelectionRange(at, at);
  }
  return tidy;
}
/** Text box for an amount. Adds the commas as you type, and reports minor units. */
export function Amount({
  value,
  cur,
  onChange,
  signed,
  ...rest
}: { value?: number; cur: string; onChange: (v: number | undefined) => void; signed?: boolean } & Omit<
  React.InputHTMLAttributes<HTMLInputElement>,
  'value' | 'onChange'
>) {
  const [text, setText] = useState(toInput(value, cur)),
    last = useRef(value);
  useEffect(() => {
    if (value !== last.current) {
      last.current = value;
      setText(toInput(value, cur));
    }
  }, [value, cur]);
  return (
    <input
      {...rest}
      className={`amount ${rest.className ?? ''}`}
      inputMode={signed && IOS ? 'text' : 'decimal'}
      autoComplete="off"
      value={text}
      onChange={e => {
        const tidy = typedAmount(e, text, signed);
        setText(tidy);
        let v: number | undefined = parseAmount(tidy, cur);
        if (Number.isNaN(v)) v = undefined;
        else if (!signed) v = Math.abs(v);
        last.current = v;
        onChange(v);
      }}
    />
  );
}
/** For a list under a box. Safari would move the focus, and the list would close before the press counts. */
export const keepFocus = (e: React.MouseEvent) => e.preventDefault();
/**
 * Chooses tags, or makes new ones: my own, or with `of` the categories of that joint group.
 * @param all offers both, for a filter, and makes no new ones
 */
export function TagPicker({
  value,
  onChange,
  single,
  label = 'Tags',
  of,
  all,
}: {
  value: ID[];
  onChange: (v: ID[]) => void;
  single?: boolean;
  label?: string;
  of?: ID;
  all?: boolean;
}) {
  const d = useData(),
    [q, setQ] = useState(''),
    [open, setOpen] = useState(false);
  const normal = of ? normalCategory : normalTag,
    group = (id: ID) => (all ? jointOf(d.groups).get(d.tags.find(t => t.id === id)?.groupId ?? '')?.name : undefined),
    name = (id: ID) => tagPath(d.tags, id) + (group(id) ? ` (${group(id)})` : ''),
    fits = (s: string) => s.toLowerCase().includes(q.trim().toLowerCase()),
    list = all ? d.tags : d.tags.filter(t => t.groupId === of),
    has = (s: string) => list.some(t => tagPath(d.tags, t.id).toLowerCase() === normal(s).toLowerCase());
  const opts = list
    .map(t => ({ id: t.id, path: name(t.id) }))
    .filter(t => !value.includes(t.id) && fits(t.path))
    .sort((a, b) => a.path.localeCompare(b.path));
  const exact = has(q),
    // A group starts without categories. The names I use myself save typing them again.
    mine = of
      ? [...new Map(d.tags.filter(t => !t.groupId && !has(t.name) && fits(t.name)).map(t => [t.name, t])).values()]
      : [];
  // Creating a tag takes a moment. Use the form as it is when that finishes, not as it was when it began.
  const now = useRef({ value, onChange });
  now.current = { value, onChange };
  const pick = (id: ID) => {
    const { value, onChange } = now.current;
    // Redrawn at once: a key pressed before that would put back the form without this tag.
    flushSync(() => onChange(single ? [id] : [...value.filter(x => x !== id), id]));
    setQ('');
    setOpen(false);
  };
  const create = (text = q, icon?: string) =>
    void (of ? ensureCategory(of, text, icon) : ensureTag(text)).then(pick).catch(fail);
  return (
    <div className="field">
      <span>{label}</span>
      <div
        className="tagbox"
        onBlur={e => {
          if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
        }}
      >
        {value.map(id => (
          <button
            type="button"
            key={id}
            className="chip on"
            onClick={() => onChange(value.filter(x => x !== id))}
            aria-label={`Remove ${name(id)}`}
          >
            <TagMark id={id} />
            {name(id)} <Icon n="x" size={12} />
          </button>
        ))}
        {!(single && value.length) && (
          <input
            aria-label={label}
            value={q}
            placeholder={value.length ? '' : all ? 'Any' : `Find or add, e.g. ${of ? 'Groceries' : 'Food / Lunch'}`}
            onFocus={() => setOpen(true)}
            onClick={() => setOpen(true)}
            onChange={e => {
              setQ(e.target.value);
              setOpen(true);
            }}
            onKeyDown={e => {
              if (e.key === 'Enter') {
                e.preventDefault();
                if (q.trim()) {
                  if (opts.length && (all || !exact)) pick(opts[0].id);
                  else if (!all) create();
                }
              } else if (e.key === 'Escape' && open) {
                e.preventDefault();
                e.stopPropagation();
                setOpen(false);
              } else if (e.key === 'Backspace' && !q && value.length) onChange(value.slice(0, -1));
            }}
          />
        )}
        {open && (opts.length > 0 || mine.length > 0 || (q.trim() && !all)) && (
          <div className="pop" onMouseDown={keepFocus}>
            {opts.slice(0, 40).map(o => (
              <button type="button" key={o.id} onClick={() => pick(o.id)}>
                <TagMark id={o.id} />
                {o.path}
              </button>
            ))}
            {mine.slice(0, 20).map(t => (
              <button type="button" key={t.id} onClick={() => create(t.name, t.icon)}>
                <TagMark id={t.id} />
                Add “{t.name}”
              </button>
            ))}
            {q.trim() &&
              !exact &&
              !all &&
              !mine.some(t => normal(t.name).toLowerCase() === normal(q).toLowerCase()) && (
                <button type="button" onClick={() => create()}>
                  Add “{normal(q)}”
                </button>
              )}
          </div>
        )}
      </div>
    </div>
  );
}
/** The symbol of a tag, before its name. Screen readers skip it, as the name says the same. */
export function TagMark({ id }: { id?: ID | null }) {
  const icon = tagIcon(useData().tags, id);
  return icon ? <span aria-hidden="true">{icon} </span> : null;
}
/** Chooses an account. Those of a joint group stand under its name. */
export const AccountSelect = ({
  value,
  onChange,
  none,
  filter,
  label,
}: {
  value?: ID;
  onChange: (id: ID | undefined) => void;
  none?: string;
  filter?: (id: ID) => boolean;
  /** Its name for screen readers, where no visible label belongs to it. */
  label?: string;
}) => {
  const d = useData(),
    list = d.accounts.filter(a => (!a.archived || a.id === value) && (!filter || filter(a.id))),
    option = (a: Account) => (
      <option key={a.id} value={a.id}>
        {a.name} ({a.currency})
      </option>
    );
  return (
    <select aria-label={label} value={value ?? ''} onChange={e => onChange(e.target.value || undefined)}>
      {none !== undefined && <option value="">{none}</option>}
      {list.filter(a => !groupOf(a, d.groups)).map(option)}
      {[...jointOf(d.groups).values()].map(g => {
        const theirs = list.filter(a => a.groupId === g.id);
        return (
          theirs.length > 0 && (
            <optgroup key={g.id} label={g.name}>
              {theirs.map(option)}
            </optgroup>
          )
        );
      })}
    </select>
  );
};
/** 1 account, 2 accounts. */
export const count = (n: number, one: string) => `${n.toLocaleString(numberLocale())} ${one}${n === 1 ? '' : 's'}`;
/**
 * An installed iPhone app only previews a downloaded file, and closing the preview loses it. The share sheet
 * there has Save to Files. If iOS refuses the share sheet, the preview still has a share button.
 */
export function download(blob: Blob, name: string) {
  const file = new File([blob], name, { type: blob.type });
  if (IOS && (navigator as { standalone?: boolean }).standalone && navigator.canShare?.({ files: [file] }))
    navigator.share({ files: [file] }).catch((e: Error) => {
      if (e.name === 'AbortError') toast('Not saved.', { bad: true });
      else link(blob, name);
    });
  else link(blob, name);
}
function link(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 600_000); // iPhones ask before saving, so leave time to answer
}
/** Sends a file to someone: the share sheet on phones, a download elsewhere. */
export async function shareFile(blob: Blob, name: string) {
  const file = new File([blob], name, { type: blob.type });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] }))
    try {
      return await navigator.share({ files: [file] });
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
    }
  link(blob, name);
}
/**
 * A backup in a form this device can hand to another app, or null. iPhones share any file. Chrome shares only kinds
 * it knows, so there it is called text. ExFin looks at what is in a file, not at its name, so it opens all the same.
 */
export function shareable(blob: Blob, name: string): File | null {
  for (const [n, type] of [
    [name, 'application/octet-stream'],
    [`${name}.txt`, 'text/plain'],
  ]) {
    const file = new File([blob], n, { type });
    try {
      if (navigator.canShare?.({ files: [file] })) return file;
    } catch {} // an older browser that knows text only
  }
  return null;
}
/** Opens the device's share sheet, or copies the text where there is none. */
export async function shareText(title: string, text: string, copied = 'Summary copied.') {
  try {
    if (navigator.share) await navigator.share({ title, text });
    else {
      await navigator.clipboard.writeText(text);
      toast(copied);
    }
  } catch (e) {
    if ((e as Error).name !== 'AbortError') toast('Could not share this.', { bad: true });
  }
}
