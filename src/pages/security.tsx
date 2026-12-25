/**
 * App lock and recovery words.
 * @module
 */
import { useEffect, useState } from 'react';
import { useStore } from '../data/store';
import {
  addFinger,
  fingerAvailable,
  lockState,
  removeFinger,
  setLockAfter,
  setPassphrase,
  turnOffLock,
  type LockState,
} from '../data/vault';
import { Card, fail, Field, Page, Sheet, toast, Wait } from '../ui/common';
import { NewPassphrase, PassInput } from '../ui/Lock';
import { WordsSheet } from '../ui/Words';

type Open = 'words' | 'on' | 'change' | 'finger' | 'off' | null;
/** The Security page. */
export function SecurityPage() {
  const saved = useStore().device.wordsSaved as number | undefined,
    [lock, setLock] = useState<LockState | null>(null),
    [canFinger, setCanFinger] = useState(false),
    [open, setOpen] = useState<Open>(null);
  const refresh = () => lockState().then(setLock);
  useEffect(() => {
    void refresh();
    void fingerAvailable().then(setCanFinger);
  }, [saved]);
  if (!lock) return null;
  const done = (text: string) => {
    setOpen(null);
    void refresh();
    toast(text);
  };
  return (
    <Page title="Security">
      <Card title="Recovery words">
        <p>
          {lock.words
            ? `You have 12 recovery words${saved ? `, saved ${new Date(saved).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}` : ''}. They open your backups, and unlock ExFin if you forget your passphrase.`
            : 'Get your 12 recovery words first. Backups and app lock need them. Without a backup, losing this device means losing your data.'}
        </p>
        <div className="row">
          <button className={lock.words ? '' : 'primary'} onClick={() => setOpen('words')}>
            {lock.words ? 'Make new words' : 'Get my recovery words'}
          </button>
        </div>
      </Card>
      <Card
        title="App lock"
        more={
          <p>
            Your data is always encrypted on this device. Without app lock, the key is kept here too, so that ExFin can
            open by itself. With app lock, only your passphrase or your recovery words give the key.
          </p>
        }
      >
        <p>
          {lock.on
            ? 'ExFin asks for your passphrase when it opens. Without it or your recovery words, nobody can read the data on this device.'
            : 'App lock is off: anyone who can open this device can open ExFin.'}
        </p>
        {!lock.on ? (
          <div className="row">
            <button disabled={!lock.words} onClick={() => setOpen('on')}>
              Turn on app lock
            </button>
          </div>
        ) : (
          <>
            <Field
              label="Lock after this long without use"
              hint={`Refreshing the page doesn’t lock it.${lock.lockAfter ? '' : ' ExFin also locks after 1 minute without use.'}`}
            >
              <select
                value={lock.lockAfter}
                onChange={e => void setLockAfter(Number(e.target.value)).then(refresh, fail)}
              >
                <option value={0}>As soon as I leave ExFin</option>
                <option value={1}>1 minute</option>
                <option value={5}>5 minutes</option>
                <option value={30}>30 minutes</option>
              </select>
            </Field>
            <div className="row wrap">
              <button onClick={() => setOpen('change')}>Change passphrase</button>
              {lock.finger ? (
                <button onClick={() => void removeFinger().then(() => done('Fingerprint or face removed.'), fail)}>
                  Remove fingerprint or face
                </button>
              ) : (
                canFinger && <button onClick={() => setOpen('finger')}>Add fingerprint or face</button>
              )}
              <button onClick={() => setOpen('off')}>Turn off</button>
            </div>
          </>
        )}
      </Card>
      <Card title="What is protected">
        <ul className="plain">
          <li>Everything you enter is encrypted on this device, receipts too.</li>
          <li>Every backup is encrypted. Google can’t read it.</li>
          <li>
            A CSV export is <b>not</b> encrypted. Delete the file when you no longer need it.
          </li>
        </ul>
      </Card>
      {open === 'words' && <WordsSheet replace={lock.words} onClose={() => setOpen(null)} onDone={refresh} />}
      {open === 'on' && (
        <Sheet title="Turn on app lock" onClose={() => setOpen(null)}>
          <NewPassphrase
            label="Turn on"
            onSave={async p => {
              await setPassphrase(p);
              done('App lock is on.');
            }}
          >
            <p>If you forget it, your recovery words let you choose a new one.</p>
          </NewPassphrase>
        </Sheet>
      )}
      {open === 'change' && <ChangeSheet onClose={() => setOpen(null)} onDone={() => done('Passphrase changed.')} />}
      {open === 'finger' && (
        <AskSheet
          title="Add fingerprint or face"
          text={
            /Android/.test(navigator.userAgent)
              ? 'Your phone offers to save a passkey for ExFin, and asks for your fingerprint or face. It may ask twice.'
              : 'Your device asks for your fingerprint or face next.'
          }
          label="Continue"
          onClose={() => setOpen(null)}
          run={async passphrase => {
            await addFinger({ passphrase });
            done('You can now unlock with your fingerprint or face.');
          }}
        />
      )}
      {open === 'off' && (
        <AskSheet
          title="Turn off app lock?"
          text="Anyone who can open this device will be able to open ExFin. Your data stays encrypted, with its key on this device."
          label="Turn off"
          onClose={() => setOpen(null)}
          run={async passphrase => {
            await turnOffLock({ passphrase });
            done('App lock is off.');
          }}
        />
      )}
    </Page>
  );
}
function AskSheet({
  title,
  text,
  label,
  run,
  onClose,
}: {
  title: string;
  text: string;
  label: string;
  run: (passphrase: string) => Promise<void>;
  onClose: () => void;
}) {
  const [pass, setPass] = useState(''),
    [err, setErr] = useState(''),
    [busy, setBusy] = useState(false);
  return (
    <Sheet title={title} onClose={onClose}>
      <form
        onSubmit={async e => {
          e.preventDefault();
          setBusy(true);
          setErr('');
          try {
            await run(pass);
          } catch (x) {
            setErr(
              x instanceof DOMException && x.name === 'NotAllowedError'
                ? 'That was cancelled or not recognised.'
                : (x as Error).message,
            );
            setBusy(false);
          }
        }}
      >
        <p>{text}</p>
        <Field label="Your passphrase" error={err}>
          <PassInput data-focus autoComplete="current-password" value={pass} onChange={e => setPass(e.target.value)} />
        </Field>
        <div className="actions">
          <button className="primary" disabled={!pass || busy}>
            {busy ? <Wait>Checking…</Wait> : label}
          </button>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Sheet>
  );
}
function ChangeSheet({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [old, setOld] = useState('');
  return (
    <Sheet title="Change passphrase" onClose={onClose}>
      <Field label="Current passphrase">
        <PassInput autoComplete="current-password" value={old} onChange={e => setOld(e.target.value)} />
      </Field>
      <NewPassphrase
        label="Change"
        onSave={async p => {
          await setPassphrase(p, { passphrase: old });
          onDone();
        }}
      />
    </Sheet>
  );
}
