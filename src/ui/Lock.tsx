/**
 * The lock screen, and choosing a passphrase.
 * @module
 */
import { useEffect, useState, type ReactNode } from 'react';
import { backLeaves } from '../data/lock';
import { setPassphrase, turnOffLock, unlock, WrongLock, type Proof } from '../data/vault';
import { Logo, Field, TOUCH, Wait } from './common';

/** The shortest passphrase allowed. */
export const MIN_PASS = 8;
/** A field for a passphrase. */
export const PassInput = (p: React.InputHTMLAttributes<HTMLInputElement>) => <input type="password" {...p} />;
/** Two boxes for a new passphrase. `children` goes above the buttons. */
export function NewPassphrase({
  label,
  onSave,
  children,
  extra,
}: {
  label: string;
  onSave: (pass: string) => Promise<void>;
  children?: ReactNode;
  extra?: ReactNode;
}) {
  const [a, setA] = useState(''),
    [b, setB] = useState(''),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState('');
  const ok = a.length >= MIN_PASS && a === b;
  return (
    <form
      onSubmit={async e => {
        e.preventDefault();
        if (!ok || busy) return;
        setBusy(true);
        setErr('');
        try {
          await onSave(a);
        } catch (x) {
          setErr((x as Error).message);
          setBusy(false);
        }
      }}
    >
      <Field label="New passphrase" hint={`At least ${MIN_PASS} characters. Several words are easiest to remember.`}>
        <PassInput data-focus autoComplete="new-password" value={a} onChange={e => setA(e.target.value)} />
      </Field>
      <Field label="Type it again" error={b && a !== b ? 'These don’t match.' : undefined}>
        <PassInput autoComplete="new-password" value={b} onChange={e => setB(e.target.value)} />
      </Field>
      {children}
      {err && (
        <p className="err" role="alert">
          {err}
        </p>
      )}
      <div className="actions">
        <button className="primary" disabled={!ok || busy}>
          {busy ? <Wait>Saving…</Wait> : label}
        </button>
        {extra}
      </div>
    </form>
  );
}

/**
 * What you see before ExFin opens, when app lock is on. `stay`: just back from Google with an answer, which going to
 * another page would lose. `finger`: a fingerprint or face opens it too.
 */
export function LockScreen({ stay, finger, onOpen }: { stay: boolean; finger: boolean; onOpen: () => void }) {
  const [useWords, setUseWords] = useState(false),
    [forgot, setForgot] = useState<string | null>(null),
    [text, setText] = useState(''),
    [err, setErr] = useState(''),
    [busy, setBusy] = useState(false);
  useEffect(() => void (stay || backLeaves()), []);
  const attempt = async (proof: Proof) => {
    setBusy(true);
    setErr('');
    try {
      await unlock(proof);
      // It stays busy until ExFin is there, so that the button doesn't change back for a moment.
      if (!('words' in proof)) return onOpen();
      setForgot(proof.words);
    } catch (e) {
      const cancelled = e instanceof DOMException && e.name === 'NotAllowedError';
      setErr(
        cancelled
          ? 'Not unlocked. Try again, or use your passphrase.'
          : e instanceof WrongLock || e instanceof Error
            ? e.message
            : 'ExFin could not be unlocked.',
      );
    }
    setBusy(false);
  };
  return (
    <main className="welcome">
      <Logo size={64} />
      <h1>{forgot ? 'Choose a new passphrase' : 'ExFin is locked'}</h1>
      <div className="card">
        {forgot ? (
          <NewPassphrase
            label="Save and open"
            onSave={async p => {
              await setPassphrase(p, { words: forgot });
              onOpen();
            }}
            extra={
              <button type="button" onClick={() => turnOffLock({ words: forgot }).then(onOpen, e => setErr(e.message))}>
                Turn off app lock
              </button>
            }
          />
        ) : (
          <form
            onSubmit={e => {
              e.preventDefault();
              if (text) void attempt(useWords ? { words: text } : { passphrase: text });
            }}
          >
            {finger && !useWords && (
              <button type="button" className="primary" disabled={busy} onClick={() => void attempt({ finger: true })}>
                Use fingerprint or face
              </button>
            )}
            {useWords ? (
              <Field label="Your 12 recovery words" error={err}>
                <textarea
                  key="w"
                  rows={3}
                  autoCapitalize="none"
                  autoCorrect="off"
                  autoComplete="off"
                  spellCheck={false}
                  value={text}
                  onChange={e => setText(e.target.value)}
                />
              </Field>
            ) : (
              <Field label="Passphrase" error={err}>
                <PassInput
                  key="p"
                  autoFocus={!TOUCH()} // on a phone, the keyboard comes when the box is tapped
                  autoComplete="current-password"
                  value={text}
                  onChange={e => setText(e.target.value)}
                />
              </Field>
            )}
            <div className="actions">
              <button className={finger && !useWords ? '' : 'primary'} disabled={!text || busy}>
                {busy ? <Wait>Opening…</Wait> : 'Unlock'}
              </button>
              <button
                type="button"
                className="link"
                onClick={() => {
                  setUseWords(!useWords);
                  setText('');
                  setErr('');
                }}
              >
                {useWords ? 'Use my passphrase' : 'I forgot my passphrase'}
              </button>
            </div>
          </form>
        )}
      </div>
    </main>
  );
}
