/**
 * What a new version brings, to read before starting it.
 * @module
 */
import { useEffect, useState } from 'react';
import type { Release } from '../lib/releases';
import { Card, Sheet } from './common';
import { updateNotes, type Update } from './update';

/** One card for each version. */
export const Releases = ({ list }: { list: Release[] }) =>
  list.map(r => (
    <Card key={r.id} title={r.name}>
      <ul className="points">
        {r.points.map((p, i) => (
          <li key={i}>{p}</li>
        ))}
      </ul>
    </Card>
  ));
/** The button that opens the notes of the version that waits. From there it can be started, or left for later. */
export function NotesButton({ update }: { update: Update }) {
  const [open, setOpen] = useState(false),
    [list, setList] = useState<Release[] | null>(null);
  useEffect(() => {
    if (open) void updateNotes().then(setList, () => setList([]));
  }, [open]);
  return (
    <>
      <button onClick={() => setOpen(true)}>What’s new</button>
      {open && (
        <Sheet title="What’s new" onClose={() => setOpen(false)}>
          {list?.length === 0 && <p>This version has small improvements only, without notes of its own.</p>}
          {list && <Releases list={list} />}
          <p className="note">Your data stays as it is when you update.</p>
          <div className="actions">
            <button onClick={() => setOpen(false)}>Later</button>
            <button className="primary" onClick={update.apply}>
              Update now
            </button>
          </div>
        </Sheet>
      )}
    </>
  );
}
