/**
 * Draws the report of an activity or group on A4 pages and makes a PDF of them.
 * @module
 */
import { fmtDate } from '../lib/dates';
import { fmt } from '../lib/money';
import { A4, pdf, type PdfPage } from '../lib/pdf';
import { fullDate, peopleTable, tripDates, type Report } from '../lib/trip';

/** Pixels for each point: sharp when printed, and still small enough to send. */
const SHARP = 2,
  EDGE = 44,
  FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", sans-serif';

/** A4 pages that are filled from top to bottom. A new one starts when the next piece does not fit. */
class Sheets {
  private pages: HTMLCanvasElement[] = [];
  private g!: CanvasRenderingContext2D;
  y = 0;
  constructor() {
    this.turn();
  }
  private turn() {
    const c = document.createElement('canvas');
    [c.width, c.height] = [A4.w * SHARP, A4.h * SHARP];
    this.g = c.getContext('2d')!;
    this.g.scale(SHARP, SHARP);
    this.g.fillStyle = '#fff';
    this.g.fillRect(0, 0, A4.w, A4.h);
    this.g.textBaseline = 'top';
    this.pages.push(c);
    this.y = EDGE;
  }
  /** Makes sure there is room, on a new page if need be. Returns whether that was needed. */
  room(h: number) {
    if (this.y + h <= A4.h - EDGE) return false;
    this.turn();
    return true;
  }
  /** Breaks text into lines. A word longer than a line is cut. */
  private lines(s: string, width: number): string[] {
    const out: string[] = [];
    let line = '';
    for (const word of s.split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (this.g.measureText(next).width <= width) {
        line = next;
        continue;
      }
      if (line) out.push(line);
      line = '';
      for (const { segment: c } of new Intl.Segmenter().segment(word)) {
        if (line && this.g.measureText(line + c).width > width) {
          out.push(line);
          line = '';
        }
        line += c;
      }
    }
    return [...out, line];
  }
  private style(size: number, bold: boolean, colour: string) {
    this.g.font = `${bold ? 650 : 400} ${size}px ${FONT}`;
    this.g.fillStyle = colour;
  }
  text(s: string, size = 11, { bold = false, colour = '#17201d', after = 6 } = {}) {
    this.style(size, bold, colour);
    for (const l of this.lines(s, A4.w - 2 * EDGE)) {
      this.room(size * 1.4);
      this.style(size, bold, colour);
      this.g.fillText(l, EDGE, this.y);
      this.y += size * 1.4;
    }
    this.y += after;
  }
  /** The coloured band with the title, on the first page. */
  band(title: string, below: string) {
    this.style(24, true, '#fff');
    const t = this.lines(title, A4.w - 2 * EDGE).slice(0, 3);
    this.style(11, false, '#fff');
    const b = this.lines(below, A4.w - 2 * EDGE).slice(0, 6),
      h = 34 + t.length * 30 + b.length * 16 + 28;
    this.g.fillStyle = '#004f46';
    this.g.fillRect(0, 0, A4.w, h);
    this.style(24, true, '#fff');
    t.forEach((l, i) => this.g.fillText(l, EDGE, 34 + i * 30));
    this.style(11, false, '#fff');
    b.forEach((l, i) => this.g.fillText(l, EDGE, 40 + t.length * 30 + i * 16));
    this.y = h + 24;
  }
  /** @param widths parts of the line for each column @param right how many columns at the end hold numbers */
  table(head: string[], rows: string[][], widths: number[], right: number) {
    const full = A4.w - 2 * EDGE,
      sum = widths.reduce((a, b) => a + b, 0),
      w = widths.map(x => (x / sum) * full),
      row = (cells: string[], header: boolean) => {
        const font = () => this.style(header ? 9 : 10, header, header ? '#5a6762' : '#17201d');
        font();
        const parts = cells.map((c, i) => this.lines(c, w[i] - 8)),
          h = Math.max(...parts.map(p => p.length)) * 14 + 9;
        if (this.room(h) && !header) row(head, true);
        font();
        let x = EDGE;
        parts.forEach((p, i) => {
          const end = i >= cells.length - right;
          this.g.textAlign = end ? 'right' : 'left';
          p.forEach((l, k) => this.g.fillText(l, end ? x + w[i] : x, this.y + 5 + k * 14));
          x += w[i];
        });
        this.g.textAlign = 'left';
        this.y += h;
        this.g.fillStyle = '#dfe5e2';
        this.g.fillRect(EDGE, this.y - 1, full, 0.7);
      };
    row(head, true);
    rows.forEach(r => row(r, false));
    this.y += 14;
  }
  async done(): Promise<PdfPage[]> {
    const out: PdfPage[] = [];
    for (const [i, c] of this.pages.entries()) {
      const g = c.getContext('2d')!;
      g.font = `400 9px ${FONT}`;
      g.fillStyle = '#5a6762';
      g.fillText(`ExFin · page ${i + 1} of ${this.pages.length}`, EDGE, A4.h - 28);
      const b = await new Promise<Blob | null>(done => c.toBlob(done, 'image/jpeg', 0.86));
      if (!b) throw new Error('The PDF could not be made on this device.');
      out.push({ jpeg: new Uint8Array(await b.arrayBuffer()), w: c.width, h: c.height });
      c.width = c.height = 0; // phones allow little memory for pictures
    }
    return out;
  }
}
/** The report as a PDF. */
export async function tripPdf(r: Report): Promise<Blob> {
  const s = new Sheets();
  s.band(r.title, [tripDates(r, fullDate), r.people.join(', ')].filter(Boolean).join(' · '));
  for (const p of r.parts) {
    s.room(130);
    s.text(`${fmt(p.total, p.cur)} spent together`, 16, { bold: true, after: 8 });
    const t = peopleTable(p);
    s.table(t.head, t.rows, [1.4, ...t.head.slice(1).map(() => 1)], t.head.length - 1);
    if (p.pay) {
      s.room(50);
      s.text('Who pays whom', 12, { bold: true });
      if (!p.pay.length) s.text('Everyone is settled up.');
      for (const x of p.pay) s.text(`${x.from} pays ${x.to} ${fmt(x.amount, p.cur)}`, 11, { after: 2 });
    }
    s.y += 16;
  }
  s.room(80);
  s.text('All bills', 14, { bold: true });
  if (r.bills.length)
    s.table(
      ['Date', 'What', 'Paid by', 'For', 'Amount'],
      r.bills.map(b => [fmtDate(b.date), b.what, b.by, b.between, fmt(b.amount, b.cur)]),
      [0.9, 1.7, 1, 1.5, 1],
      1,
    );
  else s.text('No bills yet.');
  s.text(`Made on ${fullDate(r.made)}. It does not change when the bills do.`, 9, { colour: '#5a6762' });
  return new Blob([pdf(await s.done(), r.title)], { type: 'application/pdf' });
}
