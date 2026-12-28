/**
 * The search in the menu: finds pages and what is on them. While something is typed, the answers take the menu's place.
 * @module
 */
import { useId, useState, type KeyboardEvent, type ReactNode } from 'react';
import { findPlaces, type Found, type MenuPage, type Need, type Place } from '../lib/places';
import { canUseFolder } from '../backup/folder';
import { getData } from '../data/store';
import { go, Icon, mouseMoved } from './common';

/** Where the side menu is there; the same width as in styles.css. */
const WIDE = '(min-width: 821px)';
/** What this device has, of what some parts of ExFin need. */
export const has = (): Need[] => [
  ...(matchMedia(WIDE).matches ? (['wide'] as Need[]) : []),
  ...(canUseFolder() || getData().device.folder ? (['folder'] as Need[]) : []),
];
const nameOf = (e: Element) => (e.textContent ?? '').replace(/\s+/g, ' ').trim();
/** Whatever has this name on the page now. A title comes before a button or a box with the same name. */
function find(name: string): HTMLElement | undefined {
  const main = document.getElementById('main');
  for (const kind of ['h2', 'summary', 'button', 'label, .field > span']) {
    const all = [...(main?.querySelectorAll<HTMLElement>(kind) ?? [])].filter(x => x.offsetParent),
      e = all.find(x => nameOf(x) === name) ?? all.find(x => kind !== 'button' && nameOf(x).startsWith(name));
    if (e) return e;
  }
  // A group of buttons has its name only for screen readers.
  return main?.querySelector<HTMLElement>(`[role="group"][aria-label="${CSS.escape(name)}"]`) ?? undefined;
}
/** Opens a page and shows where something is on it. If it is not there now, the page itself has to do. */
export function goTo(page: string, place?: Place) {
  const to = place?.to ?? page;
  go(to);
  if (!place) return;
  const until = Date.now() + 3000,
    // The page may still have to be drawn, and it starts at its top.
    look = () => {
      const e = location.hash.startsWith(`#/${to}`) && find(place.name);
      if (!e) return void (Date.now() < until && setTimeout(look, 60));
      const box = (e.matches('h2') && e.closest<HTMLElement>('.card')) || e;
      box.scrollIntoView({ block: e === box ? 'center' : 'start' });
      if (!e.matches('button, summary')) e.tabIndex = -1;
      e.focus({ preventScroll: true });
      box.classList.add('here');
      setTimeout(() => box.classList.remove('here'), 2500);
    };
  setTimeout(look, 60);
}

/**
 * The box, and below it the answers or, while nothing is typed, the menu.
 * @param props `menu` are the pages that can be found, `children` is the menu itself
 */
export function MenuSearch({ menu, children }: { menu: MenuPage[]; children: ReactNode }) {
  const [q, setQ] = useState(''),
    [at, setAt] = useState(0),
    id = useId(),
    text = q.trim(),
    found: (Found | null)[] = text ? [...findPlaces(menu, text, has()), null] : [], // null: look among the transactions
    here = Math.min(at, found.length - 1);
  const pick = (f: Found | null) => {
      setQ('');
      if (f) goTo(f.page[0], f.place);
      else go(`transactions?q=${encodeURIComponent(text)}`);
    },
    move = (i: number) => {
      setAt(i);
      document.getElementById(`${id}-${i}`)?.scrollIntoView({ block: 'nearest' });
    },
    key = (e: KeyboardEvent) => {
      if (e.nativeEvent.isComposing || !text) return;
      if (e.key === 'ArrowDown') move((here + 1) % found.length);
      else if (e.key === 'ArrowUp') move((here - 1 + found.length) % found.length);
      else if (e.key === 'Enter') pick(found[here]);
      else if (e.key === 'Escape') setQ('');
      else return;
      e.preventDefault();
    };
  return (
    <>
      <div className="menusearch">
        <Icon n="search" size={18} />
        <input
          type="search"
          role="combobox"
          aria-label="Search the menu"
          aria-expanded={!!text}
          aria-controls={id}
          aria-activedescendant={text ? `${id}-${here}` : undefined}
          autoComplete="off"
          enterKeyHint="go"
          placeholder="Search"
          value={q}
          onChange={e => {
            setQ(e.target.value);
            setAt(0);
          }}
          onKeyDown={key}
        />
      </div>
      {text ? (
        <ul className="found menufound" role="listbox" id={id} aria-label="Found">
          {found.map((f, i) => (
            <li
              key={f ? `${f.page[0]}/${f.place?.name ?? ''}` : 'transactions?'}
              id={`${id}-${i}`}
              role="option"
              aria-selected={i === here}
              className={f?.place ? 'part' : undefined}
              onPointerMove={() => mouseMoved() && i !== here && setAt(i)}
              onClick={() => pick(f)}
            >
              {!f?.place && <Icon n={f ? f.page[2] : 'list'} size={18} />}
              {f ? (f.place?.name ?? f.page[1]) : `Transactions with “${text}”`}
            </li>
          ))}
        </ul>
      ) : (
        children
      )}
    </>
  );
}
