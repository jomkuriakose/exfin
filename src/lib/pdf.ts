/**
 * Writes a PDF in which every page is one picture. The letters built into PDF lack ₹ and most of the world's
 * scripts; a picture shows whatever the device can show.
 * @module
 */

/** One page: a JPEG and its size in pixels. */
export interface PdfPage {
  jpeg: Uint8Array;
  w: number;
  h: number;
}
/** A4, in points. */
export const A4 = { w: 595, h: 842 };
/** Text in a PDF, as UTF-16 so that any title works. */
const hex = (s: string) =>
  `<FEFF${[...Array(s.length).keys()].map(i => s.charCodeAt(i).toString(16).padStart(4, '0')).join('')}>`;
/** Puts the pages into one A4 document. */
export function pdf(pages: PdfPage[], title: string): Uint8Array<ArrayBuffer> {
  const out: Uint8Array[] = [],
    at: number[] = [];
  let size = 0;
  const raw = (b: Uint8Array) => {
      out.push(b);
      size += b.length;
    },
    say = (s: string) => raw(Uint8Array.from(s, c => c.charCodeAt(0))),
    object = (n: number, body: () => void) => {
      at[n] = size;
      say(`${n} 0 obj\n`);
      body();
      say('\nendobj\n');
    };
  // Objects: 1 catalogue, 2 list of pages, 3 title. Then three for each page: page, drawing, picture.
  const id = (i: number) => 4 + i * 3;
  say('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n');
  object(1, () => say('<< /Type /Catalog /Pages 2 0 R >>'));
  object(2, () =>
    say(`<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${id(i)} 0 R`).join(' ')}] >>`),
  );
  object(3, () => say(`<< /Title ${hex(title)} /Producer (ExFin) >>`));
  pages.forEach((p, i) => {
    const n = id(i),
      draw = `q ${A4.w} 0 0 ${A4.h} 0 0 cm /P Do Q`;
    object(n, () =>
      say(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4.w} ${A4.h}] /Resources << /XObject << /P ${n + 2} 0 R >> >> /Contents ${n + 1} 0 R >>`,
      ),
    );
    object(n + 1, () => say(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`));
    object(n + 2, () => {
      say(
        `<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`,
      );
      raw(p.jpeg);
      say('\nendstream');
    });
  });
  const start = size;
  say(
    `xref\n0 ${at.length}\n0000000000 65535 f \n${at
      .slice(1)
      .map(o => `${String(o).padStart(10, '0')} 00000 n \n`)
      .join('')}trailer\n<< /Size ${at.length} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${start}\n%%EOF\n`,
  );
  const all = new Uint8Array(size);
  let pos = 0;
  for (const b of out) {
    all.set(b, pos);
    pos += b.length;
  }
  return all;
}
