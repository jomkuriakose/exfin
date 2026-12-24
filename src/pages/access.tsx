/**
 * What someone sees who asked for an account: waiting for the answer, or that it was no.
 * @module
 */
import { useState } from 'react';
import { useStore } from '../data/store';
import { signInWithGoogle, type Me } from '../sync/api';
import { takeBack } from '../sync/access';
import { Card, fail, go, toast } from '../ui/common';
import { News } from '../ui/News';

/**
 * In place of the account, while there is none.
 * @param again looks again who is signed in
 */
export function Access({ me, again }: { me: Me; again: () => void }) {
  const ready = useStore().ready,
    [busy, setBusy] = useState(false),
    on = ready ? 'Continue offline' : 'Set up ExFin offline',
    as = me.email ? `Signed in as ${me.email}. ` : '';
  if (me.access === 'refused')
    return (
      <Card title="Your request was not approved">
        <p role="status">
          {as}Whoever runs this server did not give you an account, so your devices can’t be kept in step here.
        </p>
        <p>
          ExFin works fully on this device without one. You can still keep encrypted backups: in a file, a folder or
          your own Google Drive.
        </p>
        <div className="row wrap">
          <button className="primary" onClick={() => go('home')}>
            {on}
          </button>
          <button onClick={signInWithGoogle}>Use another Google account</button>
        </div>
      </Card>
    );
  return (
    <>
      <Card title="Waiting for approval">
        <p role="status">
          {as}Your request is with the administrator of this server, who decides who can have an account.
        </p>
        <p>
          You don’t have to wait: go on using ExFin offline, on this device. Turn on notifications below to hear when
          you are approved. ExFin also says so the next time you open it. You can then move everything online.
        </p>
        <div className="row wrap">
          <button className="primary" onClick={() => go('home')}>
            {on}
          </button>
          <button
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void takeBack()
                .then(() => (toast('Your request was taken back.'), again()), fail)
                .finally(() => setBusy(false));
            }}
          >
            Take back my request
          </button>
        </div>
        <small>
          The administrator sees your Google address until your request is answered. Then the server deletes it.
        </small>
      </Card>
      <News waiting />
    </>
  );
}
