/**
 * Choosing how often something repeats: a usual interval, or any number of days, weeks, months or years.
 * @module
 */
import { useState } from 'react';
import { COMMON_FREQ, freqLabel, freqParts, isFreq } from '../lib/dates';
import type { Freq, FreqUnit } from '../lib/types';
import { Field } from './common';

const UNITS: readonly FreqUnit[] = ['day', 'week', 'month', 'year'];
/** The Repeat box. `never` offers not to repeat at all. */
export function HowOften({
  value,
  never,
  onChange,
}: {
  value: Freq | '';
  never: boolean;
  onChange: (f: Freq | '') => void;
}) {
  const [own, setOwn] = useState(!!value && !COMMON_FREQ.includes(value)),
    start = value ? freqParts(value) : { n: 1, unit: 'month' as FreqUnit },
    [n, setN] = useState(String(start.n)),
    [unit, setUnit] = useState(start.unit);
  const set = (count: string, u: FreqUnit) => {
    setN(count);
    setUnit(u);
    const f = Number(count) === 1 ? u : `${Number(count)}${u}`;
    if (isFreq(f)) onChange(f);
  };
  const good = Number(n) === 1 || isFreq(`${Number(n)}${unit}`);
  return (
    <>
      <Field label="Repeat">
        <select
          value={own ? 'own' : value}
          onChange={e => {
            const v = e.target.value;
            setOwn(v === 'own');
            if (v !== 'own') onChange(v as Freq | '');
            else if (value) set(String(freqParts(value).n), freqParts(value).unit);
            else set('45', 'day');
          }}
        >
          {never && <option value="">Never</option>}
          {COMMON_FREQ.map(f => (
            <option key={f} value={f}>
              {freqLabel(f)}
            </option>
          ))}
          <option value="own">Another interval…</option>
        </select>
      </Field>
      {own && (
        <div className="field">
          <span>Every</span>
          <div className="row">
            <input
              className="grow"
              type="number"
              inputMode="numeric"
              min={1}
              max={99}
              required
              aria-label="How many"
              value={n}
              onChange={e => set(e.target.value, unit)}
            />
            <select
              aria-label="Days, weeks, months or years"
              value={unit}
              onChange={e => set(n, e.target.value as FreqUnit)}
            >
              {UNITS.map(u => (
                <option key={u} value={u}>
                  {u}s
                </option>
              ))}
            </select>
          </div>
          {!good && <small className="err">A whole number from 1 to 99.</small>}
        </div>
      )}
    </>
  );
}
