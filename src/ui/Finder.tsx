/**
 * Goes anywhere with a few letters: pages, new entries, designs, and transactions. Opens with Ctrl or Command and K.
 * @module
 */
import { useId, useState, type KeyboardEvent } from 'react';
import { DESIGNS, type Design } from '../lib/designs';
import { DESIGN_INFO } from '../lib/looks';
import type { TxType } from '../lib/types';
import { change, DEFAULT_SETTINGS } from '../data/store';
import { fail, go, Icon, Sheet, mouseMoved } from './common';
import { PLACES, type MenuPage } from '../lib/places';
import { goTo, has } from './MenuSearch';

const ADD: [TxType, string][] = [
  ['expense', 'Add an expense'],
  ['income', 'Add an income'],
  ['transfer', 'Add a transfer'],
  ['shared', 'Add a shared bill'],
];

/** The search box with its answers. `pages` are those in the menu: name in the address, name on screen, icon. */
export function Finder({
  pages,
  current,
  onAdd,
  onClose,
}: {
  pages: MenuPage[];
  current: Design;
  onAdd: (type: TxType) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState(''),
    [at, setAt] = useState(0),
    id = useId(),
    text = q.trim().toLowerCase();
  const all = [
    ...pages.map(([k, label, icon]) => ({ label, icon, run: () => go(k) })),
    { label: 'Appearance', icon: 'gear', run: () => go('look') },
    ...ADD.map(([type, label]) => ({ label, icon: 'plus', run: () => onAdd(type) })),
    ...DESIGNS.filter(k => k !== current).map(k => ({
      label: `Design: ${DESIGN_INFO[k].name}`,
      icon: 'target',
      run: () =>
        void change(
          w => void w.put('settings', { ...DEFAULT_SETTINGS, ...w.get('settings', 'main'), design: k }),
        ).catch(fail),
    })),
  ];
  // What is on the pages, too, but only once something is typed: it is a long list.
  const parts = pages.flatMap(([k, label, icon]) =>
    (PLACES[k] ?? [])
      .filter(p => !p.needs || has().includes(p.needs))
      .map(p => ({
        label: `${label}: ${p.name}`,
        words: p.words,
        icon,
        run: () => goTo(k, p),
      })),
  );
  const found: { label: string; words?: string; icon: string; run: () => void }[] = [
    ...all,
    ...(text ? parts : []),
  ].filter(x => text.split(/\s+/).every(w => `${x.label} ${'words' in x ? x.words : ''}`.toLowerCase().includes(w)));
  if (text)
    found.push({
      label: `Transactions with “${q.trim()}”`,
      icon: 'list',
      run: () => go(`transactions?q=${encodeURIComponent(q.trim())}`),
    });
  const here = Math.min(at, found.length - 1),
    pick = (i: number) => {
      onClose();
      found[i].run();
    },
    move = (i: number) => {
      setAt(i);
      document.getElementById(`${id}-${i}`)?.scrollIntoView({ block: 'nearest' });
    },
    key = (e: KeyboardEvent) => {
      if (e.nativeEvent.isComposing) return;
      if (e.key === 'ArrowDown') move((here + 1) % found.length);
      else if (e.key === 'ArrowUp') move((here - 1 + found.length) % found.length);
      else if (e.key === 'Enter') pick(here);
      else return;
      e.preventDefault();
    };
  return (
    <Sheet title="Find" onClose={onClose}>
      <input
        data-focus
        role="combobox"
        aria-label="Find a page, an action or a transaction"
        aria-expanded="true"
        aria-controls={id}
        aria-activedescendant={`${id}-${here}`}
        autoComplete="off"
        placeholder="Page, action or transaction"
        value={q}
        onChange={e => {
          setQ(e.target.value);
          setAt(0);
        }}
        onKeyDown={key}
      />
      <ul className="found" role="listbox" id={id} aria-label="Found">
        {found.map((x, i) => (
          <li
            key={x.label}
            id={`${id}-${i}`}
            role="option"
            aria-selected={i === here}
            onPointerMove={() => mouseMoved() && i !== here && setAt(i)}
            onClick={() => pick(i)}
          >
            <Icon n={x.icon} size={18} /> {x.label}
          </li>
        ))}
      </ul>
    </Sheet>
  );
}
