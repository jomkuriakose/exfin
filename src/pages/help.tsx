/**
 * How to use ExFin and how it is built, in short topics with a search. Also open before ExFin is set up.
 * The text is in `lib/help.ts`.
 * @module
 */
import { useEffect, useState } from 'react';
import { findHelp, type Topic } from '../lib/help';
import { useStore } from '../data/store';
import { Card, Empty, Page, useRoute } from '../ui/common';

/** Text in which names between ** are bold. */
const Text = ({ t }: { t: string }) => <>{t.split('**').map((x, i) => (i % 2 ? <b key={i}>{x}</b> : x))}</>;
/** One topic, closed until it is wanted. */
function Item({ t, open }: { t: Topic; open: boolean }) {
  const ready = useStore().ready;
  return (
    <details className="topic" id={`help-${t.id}`} open={open}>
      <summary>{t.title}</summary>
      <ul className="plain">
        {t.points.map(p => (
          <li key={p}>
            <Text t={p} />
          </li>
        ))}
      </ul>
      {ready && t.to && (
        <a className="button" href={`#/${t.to[0]}`}>
          Go to {t.to[1]}
        </a>
      )}
    </details>
  );
}
/** The Help page. A topic has its own address, such as #/help/backup. */
export function HelpPage() {
  const { id } = useRoute(),
    [search, setSearch] = useState(''),
    found = findHelp(search);
  useEffect(() => {
    // After the app has gone to the top of the page, as it does for each new address. The title comes first: a topic
    // can be taller than the screen of a phone.
    if (id) requestAnimationFrame(() => document.getElementById(`help-${id}`)?.scrollIntoView({ block: 'start' }));
  }, [id]);
  return (
    <Page title="Help">
      <input
        type="search"
        aria-label="Search help"
        placeholder="Search help, e.g. new phone"
        value={search}
        onChange={e => setSearch(e.target.value)}
      />
      {found.map(h => (
        <Card key={h.heading} title={h.heading}>
          <div>
            {h.topics.map(t => (
              // The key opens or closes it again when what is looked for changes.
              <Item key={`${t.id} ${!!search.trim()}`} t={t} open={!!search.trim() || t.id === id} />
            ))}
          </div>
        </Card>
      ))}
      {!found.length && (
        <Card>
          <Empty text="Nothing found. Try another word." />
        </Card>
      )}
    </Page>
  );
}
