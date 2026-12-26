/**
 * How ExFin looks: the design, light or dark, and the colours, with every combination of the book.
 * @module
 */
import { useDeferredValue, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { COLOURS, type Colour, type ColourSet, type NamedSet } from '../lib/colours';
import { DESIGNS, type Design } from '../lib/designs';
import { coloursOf, DESIGN_INFO, roles, rolesFor } from '../lib/looks';
import type { Settings } from '../lib/types';
import { COMBINATIONS } from '../lib/wada';
import { Card, fail, Field, Page, Seg, Sheet, toast } from '../ui/common';
import { ANDROID_APP } from '../ui/device';
import { onLook } from '../ui/look';
import { stripState, type StripState } from '../ui/strip';
import { change, DEFAULT_SETTINGS, useStore } from '../data/store';

const set = (o: Partial<Settings>) =>
  void change(w => {
    const now = { ...DEFAULT_SETTINGS, ...w.get('settings', 'main') };
    if ((Object.keys(o) as (keyof Settings)[]).some(k => o[k] !== now[k])) w.put('settings', { ...now, ...o });
  }).catch(fail);
/**
 * For a round button. It counts every press, not only a change: someone who tries several quickly can be ahead of what
 * the page shows, and the browser says nothing about a press on the one that still looks chosen.
 */
const picks = (o: Partial<Settings>) => ({ onChange: () => {}, onClick: () => set(o) });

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

/** Where Chrome lists the apps it has installed. A page can't open or link to it. */
const APPS = 'chrome://webapks';
/** Where Chrome's experiment is that shows an installed app behind the strip. */
const SEE_THROUGH = 'chrome://flags/#web-app-short-edges-cutout-mode';
/** Copies an address of Chrome's own pages, because a page can't open them. */
const CopyAddress = ({ of }: { of: string }) => (
  <div className="row wrap">
    <button
      onClick={() =>
        navigator.clipboard.writeText(of).then(
          () => toast('Copied. Paste it into Chrome’s address bar.'),
          () => toast('Could not copy. Type the address instead.', { bad: true }),
        )
      }
    >
      Copy the address
    </button>
  </div>
);
const STRIP_SAYS: Record<StripState, [title: string, text: ReactNode]> = {
  clear: ['See-through', 'What you see behind the swipe handle is ExFin itself. There is nothing to wait for.'],
  fits: ['Up to date', 'The strip behind the swipe handle has the colour of the look you chose.'],
  plain: [
    'Plain white or black',
    'With Same as device, the strip has no colour of its own. Choose Light or Dark, and it takes the colour of your design.',
  ],
  waits: [
    'Waiting for Chrome',
    'The strip behind the swipe handle still has an earlier colour. Chrome changes it by itself, mostly within a day or two, while the phone charges on Wi-Fi. If you try several looks, the last one counts.',
  ],
  fixed: [
    'Set when you added ExFin',
    'This browser keeps the colour that the strip behind the swipe handle had on that day. For the colour of your look now, make a backup, remove ExFin from the Home screen, and add it again.',
  ],
  unknown: ['Not known now', 'ExFin needs a connection to ask about the strip behind the swipe handle.'],
};
/** How to have the page behind the strip, for those who want it. Where it is so already: how to undo it. */
const SeeThrough = ({ state }: { state: StripState }) =>
  state === 'clear' ? (
    <details className="chrome-steps">
      <summary>Have a colour there again</summary>
      <p>
        If you turned on Chrome’s experiment for this, go to <code>{SEE_THROUGH}</code> in Chrome and choose{' '}
        <b>Default</b>. Restart Chrome twice, then open ExFin.
      </p>
      <CopyAddress of={SEE_THROUGH} />
    </details>
  ) : (
    <details className="chrome-steps">
      <summary>Make the strip see-through</summary>
      <p>
        ExFin then goes on behind the swipe handle. So far this is an experiment in Chrome. It counts for all apps you
        installed with Chrome, and Chrome can change or drop it at any time.
      </p>
      {state === 'fixed' && (
        <p>
          It works only if you add ExFin with Chrome, not with this browser. Chrome starts without your data, so sign in
          there or bring a backup.
        </p>
      )}
      <ol>
        <li>
          In Chrome, open a new tab and go to <code>{SEE_THROUGH}</code>.
          <CopyAddress of={SEE_THROUGH} />
        </li>
        <li>
          Choose <b>Enabled (Standalone also enabled)</b>. If you can’t find it there, update Chrome first.
        </li>
        <li>Restart Chrome twice: close it completely and open it again, two times. Then open ExFin.</li>
      </ol>
      <p>
        To undo it, choose <b>Default</b> there and restart Chrome twice.
      </p>
    </details>
  );
/** Tells how far the strip below the installed app on Android is, how to have it sooner, and how to do without it. */
function StripCard() {
  const [state, setState] = useState<StripState | null>(null),
    box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let last = 0,
      told = false;
    const ask = async (chosen: boolean) => {
      const mine = ++last,
        now = await stripState();
      if (mine !== last) return; // another look was chosen in the meantime
      setState(now);
      const at = box.current?.getBoundingClientRect();
      if (!chosen || told || now !== 'waits' || (at && at.top >= 0 && at.bottom <= innerHeight)) return;
      told = true; // once is enough for someone who tries several
      toast('The strip at the bottom of the screen follows later.', {
        action: {
          label: 'Why?',
          run: () => box.current?.scrollIntoView({ block: 'center' }),
        },
      });
    };
    void ask(false);
    const look = onLook(() => void ask(true)),
      seen = () => void (document.visibilityState === 'visible' && ask(false));
    document.addEventListener('visibilitychange', seen);
    return () => {
      last = -1;
      look();
      document.removeEventListener('visibilitychange', seen);
    };
  }, []);
  if (!state) return null;
  const [title, text] = STRIP_SAYS[state];
  return (
    <Card title="Strip at the bottom">
      <div ref={box} role="status">
        <b>{title}</b>
        <p>{text}</p>
      </div>
      {state === 'waits' && (
        <>
          <b>To have it in a few minutes</b>
          <ol>
            <li>
              In Chrome, open a new tab and go to <code>{APPS}</code>. Press <b>Update ExFin</b> there.
            </li>
            <li>Close ExFin completely: swipe it away from the list of open apps. Then open it again.</li>
            <li>Wait a few seconds, and close it completely once more.</li>
          </ol>
          <CopyAddress of={APPS} />
        </>
      )}
      {state !== 'unknown' && <SeeThrough state={state} />}
    </Card>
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
      {ANDROID_APP && <StripCard />}
      <Card title="Colours">
        <fieldset className="colours">
          <legend className="sr">Colours</legend>
          <label>
            <input type="radio" name="colours" checked={!colours} {...picks({ colours: undefined })} />
            <Swatch colours={DESIGN_INFO[design].own.map(hex => ({ hex: hex!, name: '' }))} />
            The design’s own
          </label>
          {(Object.keys(COLOURS) as NamedSet[]).map(k => (
            <label key={k}>
              <input type="radio" name="colours" checked={colours === k} {...picks({ colours: k })} />
              <Swatch colours={coloursOf(k)} />
              {COLOURS[k].label}
            </label>
          ))}
          {number && (
            <label>
              <input type="radio" name="colours" checked {...picks({ colours })} />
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
          From A Dictionary of Color Combinations by Sanzo Wada. Where text would be hard to read, ExFin makes a colour
          darker or lighter.
        </small>
      </Card>
      <Card title="Design">
        <fieldset className="designs">
          <legend className="sr">Design</legend>
          {DESIGNS.map(k => (
            <label key={k}>
              <Mini design={k} colours={colours} />
              <span className="design-name">
                <input type="radio" name="design" checked={design === k} {...picks({ design: k })} />
                <b>{DESIGN_INFO[k].name}</b>
              </span>
              <small>{DESIGN_INFO[k].from}</small>
              <small>{DESIGN_INFO[k].idea}</small>
            </label>
          ))}
        </fieldset>
        <small>
          ExFin’s own versions of well-known ideas. The companies and people named have nothing to do with ExFin.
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
              <input type="radio" name="book" checked={chosen === n} {...picks({ colours: n })} />
              <b>{n}</b>
            </span>
            <small>{names(colours)}</small>
          </label>
        ))}
      </fieldset>
    </Sheet>
  );
}
