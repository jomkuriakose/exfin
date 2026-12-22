/**
 * Showing, checking and asking for recovery words.
 * @module
 */
import { useEffect, useMemo, useState } from 'react';
import { saveWords } from '../backup/file';
import { newSecret } from '../crypto/words';
import { lockState, toWords, WrongLock } from '../data/vault';
import { fail, Field, Sheet, toast } from './common';

/** Three different places to check, so a screenshot-and-forget at least gets noticed. */
const pickThree = () => {
  const out = new Set<number>();
  while (out.size < 3) out.add(crypto.getRandomValues(new Uint8Array(1))[0] % 12);
  return [...out].sort((a, b) => a - b);
};
/** The words, numbered. */
export const WordList = ({ words }: { words: string[] }) => (
  <ol className="words">
    {words.map((w, i) => (
      <li key={i}>{w}</li>
    ))}
  </ol>
);
/** Shows twelve new recovery words, checks they were written down, then puts them in use. */
export function WordsSheet({
  replace,
  use = saveWords,
  onClose,
  onDone,
}: {
  replace?: boolean;
  /** What to do with the new words, if not just to put them in use. */
  use?: (...a: Parameters<typeof saveWords>) => Promise<unknown>;
  onClose: () => void;
  onDone?: () => void;
}) {
  const secret = useMemo(newSecret, []),
    ask = useMemo(pickThree, []);
  const [words, setWords] = useState<string[]>([]),
    [check, setCheck] = useState(false),
    [typed, setTyped] = useState<Record<number, string>>({}),
    [locked, setLocked] = useState(false),
    [pass, setPass] = useState(''),
    [passErr, setPassErr] = useState(''),
    [tried, setTried] = useState(false),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    void toWords(secret).then(setWords);
    void lockState().then(l => setLocked(l.on));
  }, []);
  const right = (i: number) => (typed[i] ?? '').trim().toLowerCase() === words[i];
  const save = async () => {
    setTried(true);
    if (!ask.every(right)) return;
    setBusy(true);
    try {
      await use(secret, locked ? { passphrase: pass } : undefined);
      toast('Recovery words saved.');
      onClose();
      onDone?.();
    } catch (e) {
      if (e instanceof WrongLock) setPassErr(e.message);
      else fail(e);
      setBusy(false);
    }
  };
  return (
    <Sheet title={replace ? 'New recovery words' : 'Your recovery words'} onClose={onClose}>
      {!check ? (
        <>
          <p>
            Write these 12 words on paper, in order. They open your backups on any device, and unlock ExFin if you
            forget your passphrase.
          </p>
          <WordList words={words} />
          <p>
            <b>Nobody can recover them for you.</b> Anyone who has them and one of your backups can read your data, so
            don’t keep them in a photo, a note or a message.
            {replace &&
              ' Backups you made earlier still open with the words you had then. If someone has seen those words, make a new backup and delete the earlier ones.'}
          </p>
          <div className="actions">
            <button className="primary" data-focus disabled={!words.length} onClick={() => setCheck(true)}>
              I’ve written them down
            </button>
            <button onClick={onClose}>Cancel</button>
          </div>
        </>
      ) : (
        <form
          onSubmit={e => {
            e.preventDefault();
            void save();
          }}
          noValidate
        >
          <p>Type these three words from your paper.</p>
          {ask.map((i, n) => (
            <Field key={i} label={`Word ${i + 1}`} error={tried && !right(i) ? 'That doesn’t match.' : undefined}>
              <input
                data-focus={n === 0 || undefined}
                autoCapitalize="none"
                autoCorrect="off"
                autoComplete="off"
                spellCheck={false}
                value={typed[i] ?? ''}
                onChange={e => setTyped({ ...typed, [i]: e.target.value })}
              />
            </Field>
          ))}
          {locked && (
            <Field label="Your ExFin passphrase" error={passErr}>
              <input
                type="password"
                autoComplete="current-password"
                value={pass}
                onChange={e => setPass(e.target.value)}
              />
            </Field>
          )}
          <div className="actions">
            <button className="primary" disabled={busy}>
              {busy ? (use === saveWords ? 'Saving…' : 'Changing the key…') : 'Save'}
            </button>
            <button type="button" onClick={() => setCheck(false)}>
              Show the words again
            </button>
          </div>
        </form>
      )}
    </Sheet>
  );
}
