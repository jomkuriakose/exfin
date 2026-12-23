/**
 * A box for a date, with ExFin's own calendar. The browser's calendar can't take ExFin's colours or design.
 * @module
 */
import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { addDays, addMonths, fmtDate, iso, parse, today } from '../lib/dates';
import { Icon, useData } from './common';

/**
 * Whether a date can also be typed. Only Chrome with a mouse leaves its own calendar closed when the box is pressed.
 * Elsewhere the box is read-only, and pressing it opens ExFin's calendar.
 */
const typed = () => /Chrome\//.test(navigator.userAgent) && matchMedia('(pointer: fine)').matches;
const LONG: Intl.DateTimeFormatOptions = { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' };
const FIRST = '1900-01-01',
  LAST = '2199-12-31';

/** The box. Takes and gives days such as 2026-12-31, or an empty text for none. */
export function DateBox({
  value,
  onChange,
  min,
  max,
  optional,
  ...rest
}: {
  value: string;
  onChange: (day: string) => void;
  min?: string;
  max?: string;
  /** Adds a button that empties the box. */
  optional?: boolean;
  'aria-label'?: string;
}) {
  const box = useRef<HTMLSpanElement>(null),
    [open, setOpen] = useState(false),
    [type] = useState(typed),
    was = useRef(false);
  return (
    <span
      className="datebox"
      ref={box}
      // Pressing anything outside closes the calendar first. Then the same press must not open it again.
      onPointerDown={() => (was.current = open)}
    >
      <input
        {...rest}
        type="date"
        value={value}
        min={min}
        max={max}
        readOnly={!type}
        onChange={e => onChange(e.target.value)}
        onClick={() => {
          if (!type && !was.current) setOpen(true);
          was.current = false;
        }}
        onKeyDown={e => {
          if (e.key === ' ' || e.key === 'F4' || (e.altKey && e.key === 'ArrowDown') || (!type && e.key === 'Enter')) {
            e.preventDefault();
            setOpen(true);
          }
        }}
      />
      <button
        type="button"
        className="icon"
        aria-label="Calendar"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          if (!was.current) setOpen(true);
          was.current = false;
        }}
      >
        <Icon n="calendar" size={18} />
      </button>
      {open &&
        createPortal(
          <Calendar
            at={box.current!}
            value={value}
            min={min || FIRST}
            max={max || LAST}
            optional={optional}
            onPick={onChange}
            onClose={() => setOpen(false)}
          />,
          // Inside the open dialog, because nothing outside it can be pressed.
          box.current!.closest('dialog') ?? document.body,
        )}
    </span>
  );
}

function Calendar({
  at,
  value,
  min,
  max,
  optional,
  onPick,
  onClose,
}: {
  at: HTMLElement;
  value: string;
  min: string;
  max: string;
  optional?: boolean;
  onPick: (day: string) => void;
  onClose: () => void;
}) {
  const { weekStart } = useData().settings,
    ref = useRef<HTMLDivElement>(null),
    now = today(),
    within = (s: string) => (s < min ? min : s > max ? max : s),
    [day, setDay] = useState(() => within(value || now));
  const first = day.slice(0, 8) + '01',
    lead = (parse(first).getDay() - weekStart + 7) % 7,
    days = Number(addDays(addMonths(first, 1), -1).slice(8));
  const focus = () => ref.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus();
  useLayoutEffect(() => {
    const p = ref.current!,
      place = () => {
        const b = at.getBoundingClientRect(),
          below = b.bottom + 4,
          top = below + p.offsetHeight > innerHeight - 8 ? b.top - 4 - p.offsetHeight : below;
        p.style.left = `${Math.max(8, Math.min(b.left, innerWidth - p.offsetWidth - 8))}px`;
        p.style.top = `${Math.max(8, Math.min(top, innerHeight - p.offsetHeight - 8))}px`;
      };
    p.showPopover();
    place();
    focus();
    addEventListener('resize', place);
    addEventListener('scroll', place, true);
    return () => {
      removeEventListener('resize', place);
      removeEventListener('scroll', place, true);
    };
  }, []);
  const close = () => ref.current?.hidePopover(), // the browser puts the focus back
    pick = (s: string) => {
      onPick(s);
      close();
    },
    step = (months: number) => setDay(within(addMonths(day, months)));
  const nav = (label: string, months: number, icon: string) => (
    <button
      type="button"
      className="icon"
      aria-label={label}
      disabled={months < 0 ? first <= min : addMonths(first, 1) > max}
      onClick={() => step(months)}
    >
      <Icon n={icon} size={18} />
    </button>
  );
  return (
    <div
      ref={ref}
      popover="auto"
      role="dialog"
      aria-label="Choose a day"
      className="pop daypick"
      onToggle={e => {
        if (e.newState === 'closed') onClose();
      }}
      onKeyDown={e => {
        if (e.key !== 'Escape') return;
        // Closes only this, not the form under it.
        e.preventDefault();
        e.stopPropagation();
        close();
      }}
    >
      <div className="daypick-head">
        {nav('Previous year', -12, 'left2')}
        {nav('Previous month', -1, 'left')}
        <b aria-live="polite">{parse(day).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</b>
        {nav('Next month', 1, 'right')}
        {nav('Next year', 12, 'right2')}
      </div>
      <div
        className="daypick-days"
        onKeyDown={e => {
          const col = (parse(day).getDay() - weekStart + 7) % 7;
          const to: Record<string, () => string> = {
            ArrowLeft: () => addDays(day, -1),
            ArrowRight: () => addDays(day, 1),
            ArrowUp: () => addDays(day, -7),
            ArrowDown: () => addDays(day, 7),
            Home: () => addDays(day, -col),
            End: () => addDays(day, 6 - col),
            PageUp: () => addMonths(day, e.shiftKey ? -12 : -1),
            PageDown: () => addMonths(day, e.shiftKey ? 12 : 1),
          };
          if (!to[e.key]) return;
          e.preventDefault();
          flushSync(() => setDay(within(to[e.key]())));
          focus();
        }}
      >
        {Array.from({ length: 7 }, (_, i) => (
          <small key={i} aria-hidden>
            {new Date(2023, 0, 1 + ((i + weekStart) % 7)).toLocaleDateString(undefined, { weekday: 'narrow' })}
          </small>
        ))}
        {Array.from({ length: lead }, (_, i) => (
          <span key={`l${i}`} />
        ))}
        {Array.from({ length: days }, (_, i) => {
          const s = iso(new Date(parse(first).getFullYear(), parse(first).getMonth(), i + 1));
          return (
            <button
              type="button"
              key={s}
              tabIndex={s === day ? 0 : -1}
              disabled={s < min || s > max}
              aria-label={fmtDate(s, LONG)}
              aria-pressed={s === value}
              aria-current={s === now ? 'date' : undefined}
              onClick={() => pick(s)}
            >
              {i + 1}
            </button>
          );
        })}
      </div>
      <div className="daypick-foot">
        {optional && value && (
          <button type="button" onClick={() => pick('')}>
            Clear
          </button>
        )}
        {now >= min && now <= max && (
          <button type="button" onClick={() => pick(now)}>
            Today
          </button>
        )}
      </div>
    </div>
  );
}
