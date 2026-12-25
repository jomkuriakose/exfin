/**
 * Opens the storage, asks to unlock it if needed, then shows the app.
 * @module
 */
import { useEffect, useState } from 'react';
import App from './App';
import { finishSignIn, moveOldLink } from './backup/drive';
import { plainBackup } from './backup/file';
import { MoveFailed, openData, readOld } from './data/migrate';
import { flushSync } from 'react-dom';
import { autoLock, onLock, stayOpen } from './data/lock';
import { exclusive } from './data/store';
import { lockState, start } from './data/vault';
import { stamp } from './lib/dates';
import { download, IOS, Splash } from './ui/common';
import { holdHistory, tidyHistory } from './ui/history';
import { LockScreen } from './ui/Lock';
import { appears } from './ui/moves';
import { everyPress, everyTap } from './ui/taps';

type SignIn = Awaited<ReturnType<typeof finishSignIn>>;
type State =
  | { at: 'starting' }
  | { at: 'locked'; finger: boolean }
  | { at: 'open'; signIn: SignIn }
  | { at: 'failed'; error: Error };

/** Opens the vault, waits for it to be unlocked if needed, then shows the app. */
export function Root({ back }: { back: string }) {
  const [state, setState] = useState<State>({ at: 'starting' });
  const failed = (e: unknown) => setState({ at: 'failed', error: e as Error });
  const enter = async () => {
    await openData();
    await moveOldLink();
    await tidyHistory();
    const signIn = back ? await finishSignIn(back) : null;
    appears();
    setState({ at: 'open', signIn });
  };
  useEffect(() => {
    onLock(() => {
      holdHistory();
      flushSync(() => setState({ at: 'starting' }));
    });
    exclusive(start)
      .then(s => stayOpen(s === 'locked'))
      // What the lock screen offers is known before it shows, so that nothing on it moves.
      .then(async open => {
        if (open) return enter();
        const { finger } = await lockState();
        appears();
        setState({ at: 'locked', finger });
      })
      .catch(failed);
  }, []);
  useEffect(() => (IOS ? everyTap() : everyPress()), []);
  useEffect(() => (state.at === 'open' ? autoLock() : undefined), [state.at]);
  if (state.at === 'open') return <App signIn={state.signIn} />;
  if (state.at === 'locked')
    return <LockScreen stay={!!back} finger={state.finger} onOpen={() => void enter().catch(failed)} />;
  if (state.at === 'failed') return <Failed error={state.error} />;
  return <Starting />;
}
/** Shown only when opening takes long. A tab that the phone has paused can keep ExFin's storage to itself. */
function Starting() {
  const [long, setLong] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setLong(true), 5000);
    return () => clearTimeout(t);
  }, []);
  if (!long) return <Splash />;
  return (
    <main className="fatal" role="status">
      <h1>Still opening</h1>
      <p>ExFin may be waiting for another tab or window. Close the others, and this page continues by itself.</p>
      <p>If it doesn’t, close your browser or the ExFin app completely, and open ExFin again.</p>
    </main>
  );
}
function Failed({ error }: { error: Error }) {
  const moving = error instanceof MoveFailed;
  return (
    <main className="fatal" role="alert">
      <h1>ExFin could not open</h1>
      <p>
        {moving
          ? 'This version encrypts your data, and that did not finish. Nothing was deleted: your data is still here as it was. The device may be short of space.'
          : 'It could not open its storage. Private browsing can block it, so try a normal window.'}
      </p>
      <p>
        <small>{error.message}</small>
      </p>
      <div className="row wrap">
        <button className="primary" onClick={() => location.reload()}>
          Try again
        </button>
        {moving && (
          <button
            onClick={async () => {
              const old = await readOld();
              if (old) download(await plainBackup(old), `exfin-backup-${stamp()}.exfin`);
            }}
          >
            Save my data to a file (not encrypted)
          </button>
        )}
      </div>
    </main>
  );
}
