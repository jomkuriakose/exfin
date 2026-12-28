/**
 * Repeating payments as lines: those that are due, and all of them with what can be done to each. Mine and those of
 * joint groups look the same.
 * @module
 */
import { useState } from 'react';
import type { Data, Recurring } from '../lib/types';
import { fmtDate, freqLabel } from '../lib/dates';
import { addedByAny, repeatsIn } from '../lib/joint';
import { fmt } from '../lib/money';
import { dueDates, nextDate } from '../lib/planning';
import { postOccurrence } from '../data/actions';
import { remove } from '../data/store';
import { Confirm, fail, Money, toast, useData } from './common';
import { TxForm, TYPE_LABEL } from './TxForm';

/** What a repeating payment is called: its description, or what kind it is. */
export const repeatName = (r: Recurring) => r.template.description || TYPE_LABEL[r.template.type];
/** What is due in a list of repeating payments, the oldest first. */
export const dueOf = (list: Recurring[]) =>
  list
    .flatMap(r => dueDates(r).map(date => ({ r, date })))
    .sort((a, b) => a.date.localeCompare(b.date) || a.r.id.localeCompare(b.r.id));
const groupName = (d: Data, r: Recurring) => repeatsIn(r, d.groups)?.name;

/** Payments that are due, each with a button to add or to skip it. */
export function DueRows({ due, inGroup }: { due: ReturnType<typeof dueOf>; inGroup?: boolean }) {
  const d = useData();
  return (
    <ul className="rows">
      {due.map(({ r, date }, i) => {
        const first = due.findIndex(x => x.r.id === r.id) === i,
          name = inGroup ? undefined : groupName(d, r);
        return (
          <li key={r.id + date}>
            <div>
              <span>
                {repeatName(r)}
                <small>
                  {fmtDate(date)}, {fmt(r.template.amount, r.template.currency)}
                  {name && `, ${name}`}
                </small>
                {first && r.autoAdd && addedByAny(r, d.groups) && (
                  <small>ExFin adds it by itself once it has asked what the others have added.</small>
                )}
              </span>
              {first ? (
                <span className="row">
                  <button
                    className="primary"
                    onClick={() => postOccurrence(r.id, date, true).then(() => toast('Transaction added.'), fail)}
                  >
                    Add
                  </button>
                  <button onClick={() => postOccurrence(r.id, date, false).catch(fail)}>Skip</button>
                </span>
              ) : (
                <small>after the earlier one</small>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
/**
 * Repeating payments, each with a button to change or to stop it.
 * @param inGroup on the page of their joint group, where its name is not needed
 */
export function RepeatRows({ list, inGroup }: { list: Recurring[]; inGroup?: boolean }) {
  const d = useData(),
    [edit, setEdit] = useState<Recurring | null>(null),
    [stop, setStop] = useState<Recurring | null>(null),
    theirs = stop && groupName(d, stop);
  return (
    <>
      <ul className="rows roomy">
        {list.map(r => {
          const n = nextDate(r),
            name = inGroup ? undefined : groupName(d, r);
          return (
            <li key={r.id}>
              <div>
                <span>
                  {repeatName(r)}
                  <small>
                    {name && `${name}. `}
                    {freqLabel(r.freq)}, {n ? `next ${fmtDate(n)}` : 'finished'}
                    {r.autoAdd ? ', added automatically' : ''}
                  </small>
                  {r.template.check === 'account' && n && (
                    <small className="err">You pay it. Press Edit to choose your account.</small>
                  )}
                </span>
                <span className="row wrap end">
                  <Money v={r.template.amount} cur={r.template.currency} />
                  <button onClick={() => setEdit(r)}>Edit</button>
                  <button onClick={() => setStop(r)}>Stop</button>
                </span>
              </div>
            </li>
          );
        })}
      </ul>
      {edit && <TxForm recurring={edit} onClose={() => setEdit(null)} />}
      {stop && (
        <Confirm
          title="Stop repeating?"
          text={`${theirs ? `It stops for everyone in ${theirs}.` : 'Future entries stop.'} Transactions already added stay.`}
          label="Stop repeating"
          onClose={() => setStop(null)}
          onYes={() => remove('recurring', stop.id)}
        />
      )}
    </>
  );
}
