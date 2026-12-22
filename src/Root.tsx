/**
 * Opens the storage, asks to unlock it if needed, then shows the app.
 * @module
 */
import { useEffect, useState } from 'react';
import App from './App';
import { finishSignIn, moveOldLink } from './backup/drive';
import { plainBackup } from './backup/file';
import { MoveFailed, openData, readOld } from './data/migrate';
import { exclusive, forget } from './data/store';
import { forgetKeys, lockState, start } from './data/vault';
import { stamp } from './lib/dates';
import { download, Splash } from './ui/common';
import { LockScreen } from './ui/Lock';

type SignIn = Awaited<ReturnType<typeof finishSignIn>>;
type State = { at: 'starting' } | { at: 'locked' } | { at: 'open'; signIn: SignIn } | { at: 'failed'; error: Error };

/** Opens the vault, waits for it to be unlocked if needed, then shows the app. */
export function Root({ back }: { back: string }) {
  const [state, setState] = useState<State>({ at: 'starting' });
  const failed = (e: unknown) => setState({ at: 'failed', error: e as Error });
  const enter = async () => {
    await openData();
    await moveOldLink();
    setState({ at: 'open', signIn: back ? await finishSignIn(back) : null });
  };
  useEffect(() => {
    exclusive(start)
      .then(s => (s === 'locked' ? setState({ at: 'locked' }) : enter()))
      .catch(failed);
  }, []);
  useAutoLock(state.at === 'open');
  if (state.at === 'open') return <App signIn={state.signIn} />;
  if (state.at === 'locked') return <LockScreen onOpen={() => void enter().catch(failed)} />;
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
    </main>
  );
}
/** Starting over is the surest way to take everything readable out of memory. */
function lockNow() {
  forgetKeys();
  forget();
  location.reload();
}
function useAutoLock(on: boolean) {
  useEffect(() => {
    if (!on) return;
    let since = 0,
      timer: ReturnType<typeof setTimeout>;
    const changed = async () => {
      clearTimeout(timer);
      if (document.visibilityState === 'hidden') {
        since = Date.now();
        const l = await lockState();
        // A phone may pause this timer, so the time is checked again on return.
        if (l.on && document.visibilityState === 'hidden') timer = setTimeout(lockNow, l.lockAfter * 60_000);
      } else if (since) {
        const l = await lockState();
        if (l.on && Date.now() - since >= l.lockAfter * 60_000) lockNow();
        since = 0;
      }
    };
    document.addEventListener('visibilitychange', changed);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', changed);
    };
  }, [on]);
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
