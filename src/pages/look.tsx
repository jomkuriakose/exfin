/**
 * How ExFin looks: the design, light or dark, and the colours, with every combination of the book.
 * @module
 */
import { useDeferredValue, useMemo, useState, type CSSProperties } from 'react';
import { COLOURS, type Colour, type ColourSet, type NamedSet } from '../lib/colours';
import { DESIGNS, type Design } from '../lib/designs';
import { coloursOf, DESIGN_INFO, roles, rolesFor } from '../lib/looks';
import type { Settings } from '../lib/types';
import { COMBINATIONS } from '../lib/wada';
import { Card, fail, Field, Page, Seg, Sheet } from '../ui/common';
import { change, DEFAULT_SETTINGS, useStore } from '../data/store';

const set = (o: Partial<Settings>) =>
  void change(w => void w.put('settings', { ...DEFAULT_SETTINGS, ...w.get('settings', 'main'), ...o })).catch(fail);

/** The colours of a set, side by side. */
export const Swatch = ({ colours }: { colours: Colour[] }) => (
  <span className="swatch" aria-hidden="true">
    {colours.map((c, i) => (
      <i key={i} style={{ background: c.hex }} />
    ))}
  </span>
);
/** The names of a combination's colours, as a list in one line. */
export const names = (colours: Colour[]) => colours.map(c => c.name).join(', ');

/** A very small screen in a design. */
function Mini({ design, colours }: { design: Design; colours?: ColourSet }) {
  const vars = rolesFor({ design, colours }) ?? roles(coloursOf('green').map(c => c.hex));
  return (
    <span className="mini" data-design={design} style={vars as CSSProperties} aria-hidden="true">
      <b>Aa</b>
      <span className="mini-main">
        <i />
      </span>
      <span className="mini-card">
        <i />
        <i />
      </span>
      <span className="mini-button" />
    </span>
  );
}

/** The Appearance page. */
export function LookPage() {
  const s = useStore().settings,
    { design = 'exfin', colours } = s,
    [book, setBook] = useState(false),
    number = colours && !Object.hasOwn(COLOURS, colours) ? colours : null;
  return (
    <Page title="Appearance">
      <Card title="Light or dark">
        <Field label="Theme">
          <select value={s.theme} onChange={e => set({ theme: e.target.value as Settings['theme'] })}>
            <option value="auto">Same as device</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
        </Field>
      </Card>
      <Card title="Colours">
        <fieldset className="colours">
          <legend className="sr">Colours</legend>
          <label>
            <input type="radio" name="colours" checked={!colours} onChange={() => set({ colours: undefined })} />
            <Swatch colours={DESIGN_INFO[design].own.map(hex => ({ hex: hex!, name: '' }))} />
            The design’s own
          </label>
          {(Object.keys(COLOURS) as NamedSet[]).map(k => (
            <label key={k}>
              <input type="radio" name="colours" checked={colours === k} onChange={() => set({ colours: k })} />
              <Swatch colours={coloursOf(k)} />
              {COLOURS[k].label}
            </label>
          ))}
          {number && (
            <label>
              <input type="radio" name="colours" checked onChange={() => {}} />
              <Swatch colours={coloursOf(number)} />
              <span>
                Number {number}
                <small>{names(coloursOf(number))}</small>
              </span>
            </label>
          )}
        </fieldset>
        <div className="row wrap">
          <button onClick={() => setBook(true)}>All 348 combinations</button>
        </div>
        <small>
          From A Dictionary of Color Combinations by Sanzo Wada. ExFin makes a colour darker or lighter where text on it
          would be hard to read. The logo takes the same colours.
        </small>
      </Card>
      <Card title="Design">
        <fieldset className="designs">
          <legend className="sr">Design</legend>
          {DESIGNS.map(k => (
            <label key={k}>
              <Mini design={k} colours={colours} />
              <span className="design-name">
                <input type="radio" name="design" checked={design === k} onChange={() => set({ design: k })} />
                <b>{DESIGN_INFO[k].name}</b>
              </span>
              <small>{DESIGN_INFO[k].from}</small>
              <small>{DESIGN_INFO[k].idea}</small>
            </label>
          ))}
        </fieldset>
        <small>
          These are ExFin’s own versions of well-known ideas about design. The companies and people named have nothing
          to do with ExFin. Letters come from your device, so some designs look a little different on each.
        </small>
      </Card>
      {book && <Book chosen={colours} onClose={() => setBook(false)} />}
    </Page>
  );
}

/** Every combination, to search and to try. */
function Book({ chosen, onClose }: { chosen?: ColourSet; onClose: () => void }) {
  const [q, setQ] = useState(''),
    [size, setSize] = useState<'all' | '2' | '3' | '4'>('all'),
    text = useDeferredValue(q.trim().toLowerCase());
  const found = useMemo(
    () =>
      COMBINATIONS.map((colours, i) => ({ colours, n: `${i + 1}` as ColourSet })).filter(
        ({ colours, n }) =>
          (size === 'all' || colours.length === Number(size)) &&
          (/^\d+$/.test(text)
            ? n === String(Number(text))
            : text
                .split(/[\s,]+/)
                .every(word => colours.some(c => c.name.toLowerCase().includes(word) || c.hex.includes(word)))),
      ),
    [text, size],
  );
  return (
    <Sheet title="All combinations" wide onClose={onClose}>
      <Field label="Search" hint="A number from the book, or colours such as blue ocher.">
        <input type="search" value={q} onChange={e => setQ(e.target.value)} />
      </Field>
      <Seg
        label="Number of colours"
        value={size}
        options={[
          ['all', 'All'],
          ['2', '2 colours'],
          ['3', '3 colours'],
          ['4', '4 colours'],
        ]}
        onChange={setSize}
      />
      <p className="muted" role="status">
        {found.length === 1 ? '1 combination' : `${found.length} combinations`}
      </p>
      <fieldset className="book">
        <legend className="sr">Combinations</legend>
        {found.map(({ colours, n }) => (
          <label key={n}>
            <Swatch colours={colours} />
            <span className="design-name">
              <input type="radio" name="book" checked={chosen === n} onChange={() => set({ colours: n })} />
              <b>{n}</b>
            </span>
            <small>{names(colours)}</small>
          </label>
        ))}
      </fieldset>
    </Sheet>
  );
}
