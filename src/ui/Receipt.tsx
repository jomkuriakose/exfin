/**
 * A receipt in the transaction form: take a photo or choose a file, crop and turn it, look at it later.
 * @module
 */
import { useEffect, useRef, useState } from 'react';
import { receipt } from '../data/actions';
import { readFile, records } from '../data/store';
import { fitWithin, moveCorner, moveCrop, turnCrop, WHOLE, type Corner, type Crop } from '../lib/photo';
import type { ID } from '../lib/types';
import { download, fail, Icon, Sheet, Wait } from './common';

/** The longest side of a saved photo. Small print on a long bill can still be read. */
const LONGEST = 2000;
/** Larger files, such as a scanned book, would fill the account. */
const LARGEST = 15e6;
const CORNERS: [Corner, string][] = [
  ['tl', 'Top left corner'],
  ['tr', 'Top right corner'],
  ['bl', 'Bottom left corner'],
  ['br', 'Bottom right corner'],
];
const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};
const size = (n: number) => (n < 1e6 ? `${Math.max(1, Math.round(n / 1000))} KB` : `${(n / 1e6).toFixed(1)} MB`);

/** Draws a photo, turned and cut, into a canvas no larger than `longest`. */
function draw(on: HTMLCanvasElement, img: ImageBitmap, turns: number, c: Crop, longest: number) {
  const side = turns % 2 === 1,
    w = side ? img.height : img.width,
    h = side ? img.width : img.height,
    out = fitWithin(w * c.w, h * c.h, longest),
    by = out.w / (w * c.w),
    g = on.getContext('2d')!;
  on.width = out.w;
  on.height = out.h;
  g.fillStyle = '#fff'; // a see-through picture would turn black
  g.fillRect(0, 0, out.w, out.h);
  g.scale(by, by);
  g.translate(w / 2 - w * c.x, h / 2 - h * c.y);
  g.rotate((turns * Math.PI) / 2);
  g.drawImage(img, -img.width / 2, -img.height / 2);
}
/** A new, smaller file. Drawing it again also leaves out what cameras add, such as the place and time. */
async function save(img: ImageBitmap, turns: number, c: Crop, name: string): Promise<File> {
  const canvas = document.createElement('canvas');
  draw(canvas, img, turns, c, LONGEST);
  const as = (type: string, quality: number) => new Promise<Blob | null>(done => canvas.toBlob(done, type, quality));
  // WebP is a good quarter smaller, and small print stays as readable. Safari can show it but not make it: it gives a PNG.
  let blob = await as('image/webp', 0.75);
  if (blob?.type !== 'image/webp') blob = await as('image/jpeg', 0.7);
  if (!blob) throw new Error('This photo could not be saved. Try a smaller one.');
  const end = blob.type === 'image/webp' ? 'webp' : 'jpg';
  return new File([blob], `${name.replace(/\.\w+$/, '') || 'receipt'}.${end}`, { type: blob.type });
}

/** Shows a new photo with a frame around the part to keep. */
function CropSheet({
  img,
  name,
  onClose,
  onDone,
}: {
  img: ImageBitmap;
  name: string;
  onClose: () => void;
  onDone: (f: File) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null),
    drag = useRef<{ corner?: Corner; x: number; y: number; from: Crop } | null>(null),
    [crop, setCrop] = useState<Crop>(WHOLE),
    [turns, setTurns] = useState(0),
    [busy, setBusy] = useState(false);
  useEffect(() => draw(canvas.current!, img, turns, WHOLE, 1400), [turns]);
  const start = (e: React.PointerEvent, corner?: Corner) => {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { corner, x: e.clientX, y: e.clientY, from: crop };
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const r = canvas.current!.getBoundingClientRect(),
      dx = (e.clientX - d.x) / r.width,
      dy = (e.clientY - d.y) / r.height;
    setCrop(d.corner ? moveCorner(d.from, d.corner, dx, dy) : moveCrop(d.from, dx, dy));
  };
  const stop = () => (drag.current = null);
  return (
    <Sheet title="Crop the receipt" onClose={onClose}>
      <p>Drag the corners around the receipt. A smaller picture takes less room.</p>
      <div className="crop">
        <canvas ref={canvas} role="img" aria-label="Your photo" />
        <div
          className="crop-frame"
          style={{
            left: `${crop.x * 100}%`,
            top: `${crop.y * 100}%`,
            width: `${crop.w * 100}%`,
            height: `${crop.h * 100}%`,
          }}
          onPointerDown={e => start(e)}
          onPointerMove={move}
          onPointerUp={stop}
          onPointerCancel={stop}
        >
          {CORNERS.map(([c, label]) => (
            <button
              key={c}
              type="button"
              className={`crop-${c}`}
              aria-label={`${label}. Move it with the arrow keys.`}
              onPointerDown={e => start(e, c)}
              onPointerMove={move}
              onPointerUp={stop}
              onPointerCancel={stop}
              onKeyDown={e => {
                const a = ARROWS[e.key],
                  by = e.shiftKey ? 0.1 : 0.02;
                if (!a) return;
                e.preventDefault();
                setCrop(moveCorner(crop, c, a[0] * by, a[1] * by));
              }}
            />
          ))}
        </div>
      </div>
      <div className="row wrap">
        <button
          type="button"
          onClick={() => {
            setTurns((turns + 1) % 4);
            setCrop(turnCrop(crop));
          }}
        >
          <Icon n="repeat" size={16} /> Turn
        </button>
        <button type="button" onClick={() => setCrop(WHOLE)}>
          Whole photo
        </button>
      </div>
      <div className="actions">
        <button
          type="button"
          className="primary"
          data-focus
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              onDone(await save(img, turns, crop, name));
            } catch (e) {
              fail(e);
              setBusy(false);
            }
          }}
        >
          {busy ? <Wait>Saving…</Wait> : 'Use this'}
        </button>
        <button type="button" onClick={onClose}>
          Cancel
        </button>
      </div>
    </Sheet>
  );
}
/** A small picture of the receipt, or its name if it is not a picture. */
function Preview({ file }: { file: Blob & { name?: string } }) {
  const [url, setUrl] = useState(''),
    [bad, setBad] = useState(false);
  useEffect(() => {
    const u = URL.createObjectURL(file);
    setUrl(u);
    setBad(false);
    return () => URL.revokeObjectURL(u);
  }, [file]);
  if (!file.type.startsWith('image/') || bad || !url) return null;
  return <img className="receipt" src={url} alt="Receipt" onError={() => setBad(true)} />;
}
/**
 * The receipt field. `saved` is the receipt the transaction already has, `file` a new one that is not saved yet.
 * `reading` is true while a chosen file is being read. Saving must wait for that, or the receipt would be left out.
 */
export function ReceiptField({
  saved,
  file,
  reading,
  onReading,
  onFile,
  onRemove,
}: {
  saved?: ID;
  file: File | null;
  reading: boolean;
  onReading: (now: boolean) => void;
  onFile: (f: File | null) => void;
  onRemove: () => void;
}) {
  const [photo, setPhoto] = useState<{ img: ImageBitmap; name: string } | null>(null),
    [view, setView] = useState<Blob | null>(null),
    [camera] = useState(() => matchMedia('(pointer: coarse)').matches);
  const pick = async (input: HTMLInputElement) => {
    const f = input.files?.[0];
    input.value = ''; // so that choosing the same file again also counts
    if (!f) return;
    if (f.type.startsWith('image/')) {
      onReading(true);
      const img = await createImageBitmap(f).catch(() => null);
      onReading(false);
      if (img) return setPhoto({ img, name: f.name });
    }
    // Not a picture this browser can draw, such as a PDF: kept as it is.
    if (f.size > LARGEST) return fail(new Error(`This file is ${size(f.size)}. The largest is ${size(LARGEST)}.`));
    onFile(f);
  };
  const load = async () => {
    const a = records('attachments').find(x => x.id === saved),
      bytes = a && (await readFile(receipt(a.id)));
    if (!a || !bytes) throw new Error('This receipt is missing.');
    return new File([bytes], a.name, { type: a.mime });
  };
  return (
    <div className="field receipt-field" role="group" aria-label="Receipt">
      <span>Receipt</span>
      {reading && (
        <small role="status">
          <Wait>Reading the file…</Wait>
        </small>
      )}
      {file ? (
        <>
          <Preview file={file} />
          <div className="row wrap">
            <small>
              {file.name}, {size(file.size)}
            </small>
            <button type="button" onClick={() => onFile(null)}>
              {saved ? 'Keep the earlier one' : 'Remove'}
            </button>
          </div>
        </>
      ) : saved ? (
        <>
          {view && <Preview file={view} />}
          <div className="row wrap">
            {!view &&
              records('attachments')
                .find(a => a.id === saved)
                ?.mime.startsWith('image/') && (
                <button type="button" onClick={() => void load().then(setView, fail)}>
                  Show receipt
                </button>
              )}
            <button type="button" onClick={() => void load().then(f => download(f, f.name), fail)}>
              <Icon n="file" size={16} /> Download receipt
            </button>
            <button type="button" onClick={onRemove}>
              Remove
            </button>
          </div>
        </>
      ) : (
        <div className="row wrap">
          {camera && (
            <label className="button">
              <input
                type="file"
                className="sr"
                accept="image/*"
                capture="environment"
                onChange={e => void pick(e.currentTarget).catch(fail)}
              />
              Take a photo
            </label>
          )}
          <label className="button">
            <input
              type="file"
              className="sr"
              accept="image/*,application/pdf"
              onChange={e => void pick(e.currentTarget).catch(fail)}
            />
            {camera ? 'Choose from gallery or files' : 'Choose a photo or PDF'}
          </label>
        </div>
      )}
      {photo && (
        <CropSheet
          img={photo.img}
          name={photo.name}
          onClose={() => setPhoto(null)}
          onDone={f => {
            setPhoto(null);
            onFile(f);
          }}
        />
      )}
    </div>
  );
}
