/**
 * Charts drawn as SVG. Each can also be read as a table.
 * @module
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { fmt } from '../lib/money';

function useWidth() {
  const ref = useRef<HTMLDivElement>(null),
    [w, setW] = useState(600);
  useEffect(() => {
    const o = new ResizeObserver(([e]) => setW(Math.max(240, e.contentRect.width)));
    o.observe(ref.current!);
    return () => o.disconnect();
  }, []);
  return [ref, w] as const;
}
/** Clean axis ticks that include zero when the data crosses or nears it. */
function scale(lo: number, hi: number, n = 4) {
  if (lo === hi) {
    if (!lo) hi = 1;
    else if (lo > 0) lo = 0;
    else hi = 0;
  }
  const raw = (hi - lo) / n,
    p = 10 ** Math.floor(Math.log10(raw)),
    step = [1, 2, 2.5, 5, 10].map(k => k * p).find(s => s >= raw)!;
  const a = Math.floor(lo / step) * step,
    b = Math.ceil(hi / step - 1e-9) * step,
    ticks: number[] = [];
  for (let t = a; t <= b + step / 2; t += step) ticks.push(Math.round(t));
  return { a, b, ticks };
}
/** One line or set of columns. */
export interface Series {
  name: string;
  values: number[];
  color: string;
  area?: boolean;
}
/**
 * Amounts over time.
 * @param mark a position to mark, such as today
 */
export function LineChart({
  labels,
  series,
  cur,
  height = 210,
  mark,
  title,
}: {
  labels: string[];
  series: Series[];
  cur: string;
  height?: number;
  mark?: { i: number; text: string };
  title: string;
}) {
  const [ref, w] = useWidth(),
    [hi, setHi] = useState<number | null>(null);
  const all = series.flatMap(s => s.values),
    L = 52,
    R = 14,
    T = 12,
    B = 24;
  const lo = Math.min(0, ...all),
    top = Math.max(0, ...all),
    { a, b, ticks } = scale(lo, top);
  const n = labels.length,
    x = (i: number) => L + (n < 2 ? 0 : (i * (w - L - R)) / (n - 1)),
    y = (v: number) => T + ((b - v) * (height - T - B)) / (b - a);
  const path = (v: number[]) => v.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p).toFixed(1)}`).join('');
  const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor((w - L) / 76))));
  // Near the right edge a label ends at its point and is not centred on it, so it needs more room.
  const fits = (i: number, l: string) => i === 0 || x(i) <= w - 40 || x(i) - x(i - every) > l.length * 10 + 6;
  const at = (cx: number) =>
    setHi(Math.max(0, Math.min(n - 1, Math.round((cx - L) / ((w - L - R) / Math.max(1, n - 1))))));
  return (
    <figure className="chart" ref={ref}>
      {series.length > 1 && <Legend items={series} />}
      <div className="plot">
        <svg
          width={w}
          height={height}
          role="img"
          aria-label={title}
          tabIndex={0}
          onPointerMove={e => at(e.clientX - e.currentTarget.getBoundingClientRect().left)}
          onPointerDown={e => at(e.clientX - e.currentTarget.getBoundingClientRect().left)}
          onPointerLeave={() => setHi(null)}
          onBlur={() => setHi(null)}
          onKeyDown={e => {
            if (e.key === 'ArrowRight') setHi(h => Math.min(n - 1, (h ?? -1) + 1));
            if (e.key === 'ArrowLeft') setHi(h => Math.max(0, (h ?? n) - 1));
          }}
        >
          {ticks.map(t => (
            <g key={t}>
              <line x1={L} x2={w - R} y1={y(t)} y2={y(t)} className={t === 0 ? 'base' : 'grid'} />
              <text x={L - 8} y={y(t) + 4} textAnchor="end">
                {fmt(t, cur, { compact: true })}
              </text>
            </g>
          ))}
          {labels.map(
            (l, i) =>
              i % every === 0 &&
              fits(i, l) && (
                <text key={i} x={x(i)} y={height - 6} textAnchor={i === 0 ? 'start' : x(i) > w - 40 ? 'end' : 'middle'}>
                  {l}
                </text>
              ),
          )}
          {mark && (
            <>
              <line x1={x(mark.i)} x2={x(mark.i)} y1={T} y2={height - B} className="ref" />
              <text
                x={x(mark.i) + (mark.i > n * 0.7 ? -6 : 6)}
                y={T + 10}
                textAnchor={mark.i > n * 0.7 ? 'end' : 'start'}
              >
                {mark.text}
              </text>
            </>
          )}
          {series.map(s => (
            <g key={s.name}>
              {s.area && s.values.length > 1 && (
                <path
                  d={`${path(s.values)}L${x(s.values.length - 1)} ${y(0)}L${x(0)} ${y(0)}Z`}
                  fill={s.color}
                  opacity=".1"
                />
              )}
              <path
                d={path(s.values)}
                fill="none"
                stroke={s.color}
                strokeWidth="2"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              {s.values.length > 0 && (
                <circle cx={x(s.values.length - 1)} cy={y(s.values.at(-1)!)} r="4" fill={s.color} className="ring" />
              )}
            </g>
          ))}
          {hi !== null && (
            <>
              <line x1={x(hi)} x2={x(hi)} y1={T} y2={height - B} className="cross" />
              {series.map(
                s =>
                  hi < s.values.length && (
                    <circle key={s.name} cx={x(hi)} cy={y(s.values[hi])} r="4" fill={s.color} className="ring" />
                  ),
              )}
            </>
          )}
        </svg>
        {hi !== null && (
          <Tip x={x(hi)} w={w}>
            <strong>{labels[hi]}</strong>
            {series.map(
              s =>
                hi < s.values.length && (
                  <span key={s.name}>
                    <i style={{ background: s.color }} />
                    {s.name} <b>{fmt(s.values[hi], cur)}</b>
                  </span>
                ),
            )}
          </Tip>
        )}
      </div>
      <TableView
        head={['', ...series.map(s => s.name)]}
        rows={labels.map((l, i) => [l, ...series.map(s => (s.values[i] === undefined ? '' : fmt(s.values[i], cur)))])}
      />
    </figure>
  );
}
/** Amounts side by side per period. */
export function ColumnChart({
  labels,
  series,
  cur,
  height = 210,
  title,
}: {
  labels: string[];
  series: Series[];
  cur: string;
  height?: number;
  title: string;
}) {
  const [ref, w] = useWidth(),
    [hi, setHi] = useState<number | null>(null);
  const all = series.flatMap(s => s.values),
    L = 52,
    R = 4,
    T = 10,
    B = 24,
    { a, b, ticks } = scale(Math.min(0, ...all), Math.max(0, ...all));
  const n = labels.length,
    band = (w - L - R) / n,
    bw = Math.min(24, (band - 6) / series.length - 2),
    y = (v: number) => T + ((b - v) * (height - T - B)) / (b - a);
  const every = Math.ceil(n / Math.max(2, Math.floor((w - L) / 40)));
  const bar = (x: number, v: number) => {
    const y0 = y(0),
      y1 = y(v),
      r = Math.min(4, Math.abs(y1 - y0), bw / 2),
      s = v < 0 ? -1 : 1;
    return `M${x} ${y0}V${y1 + r * s}Q${x} ${y1} ${x + r} ${y1}H${x + bw - r}Q${x + bw} ${y1} ${x + bw} ${y1 + r * s}V${y0}Z`;
  };
  return (
    <figure className="chart" ref={ref}>
      {series.length > 1 && <Legend items={series} />}
      <div className="plot">
        <svg width={w} height={height} role="img" aria-label={title} onPointerLeave={() => setHi(null)}>
          {ticks.map(t => (
            <g key={t}>
              <line x1={L} x2={w - R} y1={y(t)} y2={y(t)} className={t === 0 ? 'base' : 'grid'} />
              <text x={L - 8} y={y(t) + 4} textAnchor="end">
                {fmt(t, cur, { compact: true })}
              </text>
            </g>
          ))}
          {labels.map((l, i) => {
            const x0 = L + i * band + (band - series.length * (bw + 2) + 2) / 2;
            return (
              <g key={i} onPointerEnter={() => setHi(i)} onPointerDown={() => setHi(i)}>
                <rect
                  x={L + i * band}
                  y={T}
                  width={band}
                  height={height - T - B}
                  className={hi === i ? 'hit on' : 'hit'}
                />
                {series.map(
                  (s, k) =>
                    s.values[i] !== 0 && <path key={s.name} d={bar(x0 + k * (bw + 2), s.values[i])} fill={s.color} />,
                )}
                {i % every === 0 && (
                  <text x={L + (i + 0.5) * band} y={height - 6} textAnchor="middle">
                    {l}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
        {hi !== null && (
          <Tip x={L + (hi + 0.5) * band} w={w}>
            <strong>{labels[hi]}</strong>
            {series.map(s => (
              <span key={s.name}>
                <i style={{ background: s.color }} />
                {s.name} <b>{fmt(s.values[hi], cur)}</b>
              </span>
            ))}
          </Tip>
        )}
      </div>
      <TableView
        head={['', ...series.map(s => s.name)]}
        rows={labels.map((l, i) => [l, ...series.map(s => fmt(s.values[i], cur))])}
      />
    </figure>
  );
}
const Legend = ({ items }: { items: Series[] }) => (
  <div className="legend">
    {items.map(s => (
      <span key={s.name}>
        <i style={{ background: s.color }} />
        {s.name}
      </span>
    ))}
  </div>
);
const Tip = ({ x, w, children }: { x: number; w: number; children: ReactNode }) => (
  <div className="tip" style={x > w / 2 ? { right: w - x + 10 } : { left: x + 10 }}>
    {children}
  </div>
);
const TableView = ({ head, rows }: { head: string[]; rows: string[][] }) => (
  <details className="tableview">
    <summary>Show as table</summary>
    <div className="scroll">
      <table>
        <thead>
          <tr>
            {head.map((h, i) => (
              <th key={i}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j}>{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  </details>
);

/** Ranked horizontal bars: one measure, one colour. */
export function Bars({
  rows,
  cur,
  onPick,
}: {
  rows: { key: string; name: string; mark?: string; value: number; note?: string; pick?: boolean }[];
  cur: string;
  onPick?: (key: string) => void;
}) {
  const max = Math.max(1, ...rows.map(r => Math.abs(r.value)));
  return (
    <ul className="bars">
      {rows.map(r => {
        const inner = (
          <>
            <span className="bar-name">
              {r.mark && <span aria-hidden="true">{r.mark} </span>}
              {r.name}
            </span>
            <span className="num">{fmt(r.value, cur)}</span>
            <span className="bar-track">
              <i style={{ width: `${(Math.max(0, r.value) / max) * 100}%` }} />
            </span>
            {r.note && <small>{r.note}</small>}
          </>
        );
        return (
          <li key={r.key}>
            {onPick && r.pick ? <button onClick={() => onPick(r.key)}>{inner}</button> : <div>{inner}</div>}
          </li>
        );
      })}
    </ul>
  );
}
/**
 * A bar that fills up, such as for a budget. With `goal`, full is good, so there are no warning colours.
 * @param pct 1 is full; more is over
 */
export function Meter({ pct, label, goal }: { pct: number; label: string; goal?: boolean }) {
  return (
    <div className={`meter ${goal ? '' : pct > 1 ? 'over' : pct >= 0.9 ? 'near' : ''}`} role="img" aria-label={label}>
      <i style={{ width: `${Math.max(0, Math.min(1, pct)) * 100}%` }} />
    </div>
  );
}
