import { expect, it } from 'vitest';
import { clean, realDate } from '../src/data/check';
import { pdf } from '../src/lib/pdf';
import { goodGroup, mergeGroup, tidyGroup } from '../src/lib/sharing';
import { tripPage, tripReport, tripSpent } from '../src/lib/trip';
import type { Group, Tx } from '../src/lib/types';
import { DEFAULT_SETTINGS } from '../src/data/store';

const g: Group = { id: 'g', name: 'Goa <3', memberIds: ['a', 'b'], trip: { from: '2026-12-01', to: '2026-12-03' } },
  people = [
    { id: 'a', name: 'Anu' },
    { id: 'b', name: '<script>x</script>' },
  ],
  bill = (o: Partial<Tx>, payers: Record<string, number>, shares: Record<string, number>): Tx => ({
    id: Math.random().toString(),
    type: 'shared',
    date: '2026-12-01',
    amount: Object.values(payers).reduce((x, y) => x + y, 0),
    currency: 'INR',
    description: 'Taxi',
    tags: ['secret-tag'],
    memo: 'private note',
    status: 'cleared',
    createdAt: 1,
    shared: { payers, shares, mode: 'exact', groupId: 'g' },
    ...o,
  }),
  txs = [
    bill({ date: '2026-12-02', description: 'Dinner' }, { a: 900 }, { me: 300, a: 300, b: 300 }),
    bill({}, { me: 600 }, { me: 200, a: 200, b: 200 }),
    bill({ type: 'settlement', description: '' }, { b: 100 }, { a: 100 }),
    bill({ currency: 'USD' }, { me: 1000 }, { a: 1000 }),
  ];

it('report: everyone’s part adds up, in each currency by itself', () => {
  const r = tripReport({ transactions: txs, people, groups: [g] }, g, 'Me', '2026-12-05'),
    [inr, usd] = [r.parts.find(p => p.cur === 'INR')!, r.parts.find(p => p.cur === 'USD')!];
  expect(inr.total).toBe(1500);
  expect(usd.total).toBe(1000);
  for (const p of r.parts) {
    expect(p.people.reduce((a, x) => a + x.balance, 0)).toBe(0);
    for (const x of p.people) expect(x.paid - x.share + x.back).toBe(x.balance);
  }
  expect(inr.people.find(x => x.name === 'Me')).toEqual({ name: 'Me', paid: 600, share: 500, back: 0, balance: 100 });
  expect(inr.people.find(x => x.name === 'Anu')).toMatchObject({ paid: 900, share: 500, back: -100, balance: 300 });
  expect(inr.pay!.reduce((a, x) => a + x.amount, 0)).toBe(400);
  expect(inr.days).toEqual([
    { date: '2026-12-01', amount: 600 },
    { date: '2026-12-02', amount: 900 },
  ]);
  expect(r.bills.map(b => b.date)).toEqual([...r.bills.map(b => b.date)].sort());
});
it('page for others: nothing private, nothing that runs, nothing fetched', () => {
  const html = tripPage(tripReport({ transactions: txs, people, groups: [g] }, g, 'Me', '2026-12-05'));
  expect(html).not.toMatch(/secret-tag|private note|<script|src=|https?:/);
  expect(html).toContain('Goa &#60;3');
  expect(html).toContain('&#60;script&#62;');
});
it('budget: other currencies count with their rate, and are named when it is missing', () => {
  const s = { ...DEFAULT_SETTINGS, baseCurrency: 'INR' };
  expect(tripSpent(txs, g, s)).toEqual({ spent: 1500, missing: ['USD'] });
  expect(tripSpent(txs, g, { ...s, rates: { USD: 80 } })).toEqual({ spent: 81500, missing: [] });
});
it('PDF: one picture for each page, and every address in it is right', () => {
  const jpeg = Uint8Array.from([0xff, 0xd8, 1, 2, 3, 0xff, 0xd9]),
    bytes = pdf(
      [
        { jpeg, w: 10, h: 20 },
        { jpeg, w: 10, h: 20 },
      ],
      'गोवा ₹',
    ),
    text = String.fromCharCode(...bytes);
  expect(text.startsWith('%PDF-1.4')).toBe(true);
  expect(text).toContain('/Count 2 /Kids [4 0 R 7 0 R]');
  const start = Number(/startxref\n(\d+)/.exec(text)![1]);
  expect(text.slice(start, start + 4)).toBe('xref');
  const at = [...text.slice(start).matchAll(/(\d{10}) 00000 n/g)].map(m => +m[1]);
  expect(at).toHaveLength(9);
  at.forEach((o, i) => expect(text.slice(o).startsWith(`${i + 1} 0 obj`)).toBe(true));
});
it('trips from friends: checked, and an older ExFin that doesn’t know trips does not delete them', () => {
  const ok = { name: 'Goa', members: ['x1', 'x2'], trip: { from: '2026-12-01', budget: 500, currency: 'INR' } };
  expect(goodGroup(ok, realDate)).toBe(true);
  for (const trip of [{ from: '2026-02-31' }, { budget: 1.5 }, { currency: 'rupee' }, 'x', { budget: -1 }])
    expect(goodGroup({ ...ok, trip }, realDate), JSON.stringify(trip)).toBe(false);
  expect(tidyGroup({ ...ok, extra: 1, trip: { ...ok.trip, extra: 1 } } as any)).toEqual(ok);
  const old = { name: 'Goa 2', members: ok.members };
  expect(mergeGroup(ok, ok, old)).toMatchObject({ name: 'Goa 2', trip: ok.trip });
  const longer = { ...ok, trip: { ...ok.trip, to: '2026-12-09' } };
  expect(mergeGroup(ok, ok, longer).trip).toEqual(longer.trip);
  expect(mergeGroup(ok, longer, ok).trip).toEqual(longer.trip);
  expect(clean({ groups: [{ id: 'g', name: 'a', memberIds: [], trip: { from: 'x' } }] }).skipped).toBe(1);
});
