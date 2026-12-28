/**
 * The switch between all that is mine, only what is mine without joint groups, and all that the groups spend or hold.
 * @module
 */
import { useMemo } from 'react';
import { jointOf } from '../lib/joint';
import type { Data, Scope } from '../lib/types';
import { local, useStore } from '../data/store';
import { Seg, useData } from './common';

const WHO: [Scope['who'], string][] = [
  ['mine', 'All mine'],
  ['own', 'Without group'],
  ['group', 'Whole group'],
];
/** The choice this device had last, without groups that are gone. Nothing without a joint group. */
function useScope(): Scope | undefined {
  const d = useData(),
    saved = useStore().device.scope as Scope | undefined,
    joint = jointOf(d.groups);
  return useMemo(() => {
    if (!joint.size || !WHO.some(([w]) => w === saved?.who)) return undefined;
    const groups = saved!.groups?.filter(g => joint.has(g));
    return { who: saved!.who, groups: groups?.length ? groups : undefined };
  }, [joint, saved]);
}
/** All data, with spending as the person chose to look at it. For pages with a {@link ScopeSwitch}. */
export function useScoped(): Data {
  const d = useData(),
    scope = useScope();
  return useMemo(() => (scope ? { ...d, scope } : d), [d, scope]);
}
/**
 * The switch. It is there only with a joint group. The choice is the same on every page, and stays on this device.
 * @param label what it is about, for screen readers
 */
export function ScopeSwitch({ label = 'Whose spending' }: { label?: string }) {
  const d = useData(),
    now = useScope(),
    all = [...jointOf(d.groups).values()].filter(g => !g.archived || now?.groups?.includes(g.id));
  if (!all.length) return null;
  const who = now?.who ?? 'mine',
    on = now?.groups ?? all.map(g => g.id),
    save = (s: Scope) => void local.set('scope', s);
  return (
    <div className="scope">
      <Seg label={label} value={who} options={WHO} onChange={w => save({ ...now, who: w })} />
      {who !== 'mine' && all.length > 1 && (
        <div className="row wrap" role="group" aria-label={who === 'own' ? 'Leave out' : 'Show'}>
          <small>{who === 'own' ? 'Leave out' : 'Show'}</small>
          {all.map(g => {
            const yes = on.includes(g.id),
              next = yes ? on.filter(x => x !== g.id) : [...on, g.id];
            return (
              <button
                key={g.id}
                className={yes ? 'chip on' : 'chip'}
                aria-pressed={yes}
                // One of them always stays: with none, there would be nothing to show.
                onClick={() => next.length && save({ who, groups: next.length === all.length ? undefined : next })}
              >
                {g.name}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
