/**
 * Backup to Google Drive or a file, and restoring.
 * @module
 */
import { useEffect, useRef, useState } from 'react';
import { stamp } from '../lib/dates';
import type { BackupFrequency } from '../lib/types';
import * as drive from '../backup/drive';
import {
  decode,
  dropUndo,
  encodeNow,
  isProtected,
  Locked,
  restore,
  saveWords,
  undoRestore,
  type BackupDoc,
} from '../backup/file';
import {
  backupToFolder,
  canUseFolder,
  chooseFolder,
  folderNow,
  forgetFolder,
  setFolderFrequency,
} from '../backup/folder';
import type { Bytes } from '../crypto/box';
import { local, useStore } from '../data/store';
import { lockState } from '../data/vault';
import { whoAmI } from '../sync/api';
import { Card, Confirm, count, download, fail, Field, Page, shareable, Sheet, toast, useData } from '../ui/common';
import { WordsSheet } from '../ui/Words';

const size = (n: number) => (n < 1e6 ? `${Math.max(1, Math.round(n / 1000))} KB` : `${(n / 1e6).toFixed(1)} MB`);
const when = (t: number | string) =>
  new Date(t).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
/** The Backup page. */
export function BackupPage() {
  const d = useStore(),
    l = d.device,
    cid = drive.clientIdNow(l),
    hasToken = drive.connected(d),
    ended = drive.ended(d);
  const [files, setFiles] = useState<drive.DriveFile[] | null>(null),
    [busy, setBusy] = useState(''),
    [open, setOpen] = useState<{ blob: Blob; label: string } | null>(null),
    [then, setThen] = useState<(() => void) | null>(null),
    [plain, setPlain] = useState<string[]>([]),
    [drop, setDrop] = useState(false),
    [one, setOne] = useState<drive.DriveFile | null>(null),
    [setup, setSetup] = useState(false),
    [server, setServer] = useState(true);
  // Without ExFin's server, for example on your own simple host, Google wants an ID from each person.
  useEffect(() => {
    if (!cid)
      whoAmI().then(
        m => setServer(m.ready),
        () => {},
      );
  }, [cid]);
  const last = d.drive?.last;
  /** Backups need recovery words, so ask for them first if there are none. */
  const withWords = (f: () => void) => (l.wordsSaved ? f() : setThen(() => f));
  const task = async (name: string, f: () => Promise<unknown>) => {
    setBusy(name);
    try {
      await f();
    } catch (e) {
      fail(e);
    } finally {
      setBusy('');
    }
  };
  const folder = folderNow();
  // Made, but the browser wants another press before it opens the share sheet.
  const [made, setMade] = useState<File | null>(null),
    [canShare] = useState(() => !!shareable(new Blob(['x']), 'x.exfin'));
  const share = (ready: File | null) =>
    void task('share', async () => {
      const name = `exfin-backup-${stamp()}.exfin`,
        file = ready ?? shareable(await encodeNow(), name);
      if (!file) throw new Error('This browser can’t share the backup. Use Download backup.');
      try {
        await navigator.share({ files: [file] });
      } catch (e) {
        const why = (e as Error).name;
        if (why === 'AbortError') return setMade(null);
        // A large backup took longer than a press counts for.
        if (why === 'NotAllowedError' && !ready) return setMade(file);
        throw new Error('The backup could not be shared. Use Download backup.');
      }
      setMade(null);
      await local.set('sharedAt', Date.now());
      toast('Handed over. Check that the file has arrived.');
    });
  const toFolder = () =>
    void task('folder', async () => {
      await backupToFolder(true);
      toast('Backed up to your folder.');
    });
  const pickFolder = () =>
    void task('folder', async () => {
      if (!(await chooseFolder())) return;
      await backupToFolder(true);
      toast('Backed up to your folder.');
    });
  // Two of these can be on their way at once. Only what the last one brings counts: an earlier one may arrive later,
  // and would leave out the newest backup.
  const asked = useRef(0);
  const refresh = async () => {
    const mine = ++asked.current,
      all = await drive.list().catch(e => {
        if (mine === asked.current) throw e;
      });
    if (!all || mine !== asked.current) return;
    setFiles(all);
    const open = await drive.unprotected(all);
    if (mine === asked.current) setPlain(open);
  };
  useEffect(() => {
    if (hasToken) refresh().catch(() => setFiles(null));
    else setFiles(null);
  }, [hasToken, last?.at]);
  return (
    <Page title="Backup">
      <Card title="Google Drive">
        {!cid && !server ? (
          <>
            <p>
              Connect your own Google Drive to keep backups there. It needs a one-time setup: a free Google client ID.
            </p>
            <button className="primary" onClick={() => setSetup(true)}>
              Set up Google Drive
            </button>
          </>
        ) : !d.drive?.on ? (
          <>
            <p>
              Sign in with Google and allow access, and ExFin keeps an encrypted backup in your Drive by itself. It goes
              to a private ExFin folder. ExFin can’t see any of your other files.
            </p>
            <div className="row wrap">
              <button className="primary" onClick={() => drive.signIn('connect').catch(fail)}>
                Connect Google Drive
              </button>
              {cid && <button onClick={() => setSetup(true)}>Change client ID</button>}
            </div>
          </>
        ) : (
          <>
            {ended && (
              <div className="note">
                <p role="alert">
                  Google access has ended, so nothing is being backed up
                  {d.drive.email ? ` to ${d.drive.email}` : ''}. Backups already in your Drive are still there.
                </p>
              </div>
            )}
            <p>
              {ended ? '' : d.drive.email ? `Connected as ${d.drive.email}. ` : 'Connected. '}
              {last ? `Last backup ${when(last.at)}, ${size(last.size)}.` : 'No backup yet.'}
            </p>
            {l.account && <p>This applies to all your signed-in devices. You only connect once.</p>}
            <div className="row wrap">
              {ended ? (
                <button className="primary" onClick={() => drive.signIn('connect').catch(fail)}>
                  Connect again
                </button>
              ) : (
                <button
                  className="primary"
                  disabled={!!busy}
                  onClick={() =>
                    withWords(
                      () =>
                        void task('backup', async () => {
                          await drive.backupNow();
                          toast('Backed up to Google Drive.');
                        }),
                    )
                  }
                >
                  {busy === 'backup' ? 'Backing up…' : 'Back up now'}
                </button>
              )}
              <button
                onClick={() =>
                  void task('off', async () => {
                    await drive.disconnect();
                    setFiles(null);
                    toast(
                      l.account
                        ? 'Disconnected on all your devices. Your backups stay in Google Drive.'
                        : 'Disconnected. Your backups stay in Google Drive.',
                    );
                  })
                }
              >
                Disconnect
              </button>
            </div>
            <Field
              label="Back up automatically"
              hint={
                d.drive.refresh || !cid
                  ? 'Runs by itself whenever ExFin is open and a backup is due.'
                  : 'Runs while ExFin is open. Google access lasts about an hour, so ExFin may ask you to tap once when a backup is due.'
              }
            >
              <HowOften
                value={d.drive.frequency}
                onChange={frequency => {
                  if (frequency === 'off') void drive.setLink({ frequency });
                  else withWords(() => void drive.setLink({ frequency }));
                }}
              />
            </Field>
            {files && (
              <div className="field">
                <span>Backups in Google Drive</span>
                {files.length ? (
                  <ul className="rows">
                    {files.map(f => (
                      <li key={f.id}>
                        <div>
                          <span>
                            {when(f.createdTime)}
                            <small>
                              {size(Number(f.size ?? 0))}
                              {plain.includes(f.id) && ', not encrypted'}
                            </small>
                          </span>
                          <button
                            disabled={!!busy}
                            onClick={() =>
                              void task('dl', async () =>
                                setOpen({ blob: await drive.download(f.id), label: when(f.createdTime) }),
                              )
                            }
                          >
                            Restore
                          </button>
                          <button
                            className="danger"
                            disabled={!!busy}
                            aria-label={`Delete the backup of ${when(f.createdTime)}`}
                            onClick={() => setOne(f)}
                          >
                            Delete
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <small>None yet. The latest seven are kept.</small>
                )}
                {plain.length > 0 && files.length > plain.length && (
                  <div className="row wrap">
                    <small className="grow">
                      {count(plain.length, 'older backup')} in Drive can be read without your recovery words.
                    </small>
                    <button className="danger" disabled={!!busy} onClick={() => setDrop(true)}>
                      Delete unencrypted
                    </button>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </Card>
      {(folder || canUseFolder()) && (
        <Card title="Folder on this device">
          {!folder ? (
            <>
              <p>
                ExFin can put an encrypted backup in a folder of yours by itself. Choose one that Dropbox, OneDrive or
                iCloud Drive keeps, and it is in that cloud too. No Google account needed.
              </p>
              <div className="row wrap">
                <button className="primary" disabled={!!busy} onClick={() => withWords(pickFolder)}>
                  Choose a folder
                </button>
              </div>
              <small>Make a new folder for it, such as ExFin. Browsers refuse some, such as all of Documents.</small>
            </>
          ) : (
            <>
              <p>
                Folder: <b>{folder.name}</b>.{' '}
                {folder.last ? `Last backup ${when(folder.last.at)}, ${size(folder.last.size)}.` : 'No backup yet.'}
              </p>
              <div className="row wrap">
                <button className="primary" disabled={!!busy} onClick={() => withWords(toFolder)}>
                  {busy === 'folder' ? 'Backing up…' : 'Back up to folder'}
                </button>
                <button disabled={!!busy} onClick={pickFolder}>
                  Change folder
                </button>
                <button
                  disabled={!!busy}
                  onClick={() =>
                    void task('folder', async () => {
                      await forgetFolder();
                      toast('ExFin no longer uses the folder. The backups in it stay.');
                    })
                  }
                >
                  Stop using it
                </button>
              </div>
              <Field
                label="Back up to the folder automatically"
                hint="Runs while ExFin is open. The browser may ask for your OK first. Choose to allow it on every visit, and it won’t ask again."
              >
                <HowOften value={folder.frequency} onChange={f => void setFolderFrequency(f).catch(fail)} />
              </Field>
              <small>
                For this device only. The latest seven are kept, and ExFin deletes only backups it made here itself.
              </small>
            </>
          )}
        </Card>
      )}
      <Card title="Backup file">
        <p>
          Save a full backup to this device, or restore one. Works without Google. Every backup is encrypted, and opens
          with your 12 recovery words from the Security page.
        </p>
        <div className="row wrap">
          <button
            disabled={!!busy}
            onClick={() =>
              withWords(
                () => void task('file', async () => download(await encodeNow(), `exfin-backup-${stamp()}.exfin`)),
              )
            }
          >
            Download backup
          </button>
          {canShare && (
            <button disabled={!!busy} onClick={() => (made ? share(made) : withWords(() => share(null)))}>
              {busy === 'share' ? 'Preparing…' : made ? 'Ready: share it now' : 'Share backup'}
            </button>
          )}
          <label className="button">
            Restore from file
            <input
              type="file"
              className="sr"
              onChange={e => {
                const f = e.target.files?.[0];
                if (f) setOpen({ blob: f, label: f.name });
                e.target.value = '';
              }}
            />
          </label>
        </div>
        {canShare && (
          <small>
            Share opens your device’s own list of places, such as Files, a cloud app or an email to yourself. It is not
            automatic.{l.sharedAt ? ` Last shared ${when(l.sharedAt)}.` : ''}
          </small>
        )}
      </Card>
      {drop && (
        <Confirm
          title="Delete unencrypted backups?"
          text={`This permanently deletes ${count(plain.length, 'backup')} from Google Drive. Your encrypted backups stay. Before you do this, check that you have your 12 recovery words.`}
          label={`Delete ${plain.length}`}
          onClose={() => setDrop(false)}
          onYes={async () => {
            try {
              await drive.remove(plain);
              toast('Unencrypted backups deleted.');
            } finally {
              await refresh();
            }
          }}
        />
      )}
      {one && (
        <Confirm
          title="Delete this backup?"
          text={`This permanently deletes the backup of ${when(one.createdTime)} from Google Drive. What is in ExFin stays.${
            files?.length === 1
              ? ` It is your only backup in Google Drive.${d.drive?.frequency === 'off' ? '' : ' ExFin makes a new one by itself when it is next due.'}`
              : ''
          }`}
          label="Delete backup"
          onClose={() => setOne(null)}
          onYes={async () => {
            try {
              await drive.removeOne(one.id);
              toast('Backup deleted.');
            } finally {
              await refresh();
            }
          }}
        />
      )}
      {open && <RestoreSheet {...open} onClose={() => setOpen(null)} />}
      {then && <WordsSheet onClose={() => setThen(null)} onDone={then} />}
      {setup && <SetupSheet onClose={() => setSetup(false)} />}
      {l.undo && (
        <Card title="Undo last restore">
          <p>The data that was here before your last restore is kept on this device, encrypted.</p>
          <div className="row wrap">
            <button
              onClick={() =>
                void task('undo', async () => {
                  await undoRestore();
                  toast('Earlier data is back.');
                })
              }
            >
              Bring it back
            </button>
            <button onClick={() => void dropUndo().catch(fail)}>Discard it</button>
          </div>
        </Card>
      )}
    </Page>
  );
}
/** How often a backup is made by itself. The label comes from the field around it. */
function HowOften({ value, onChange }: { value: BackupFrequency; onChange: (f: BackupFrequency) => void }) {
  return (
    <select value={value} onChange={e => onChange(e.target.value as BackupFrequency)}>
      <option value="off">Off</option>
      <option value="daily">Daily</option>
      <option value="weekly">Weekly</option>
      <option value="monthly">Monthly</option>
    </select>
  );
}
function RestoreSheet({ blob, label, onClose }: { blob: Blob; label: string; onClose: () => void }) {
  const d = useData(),
    synced = !!useStore().device.account,
    [doc, setDoc] = useState<BackupDoc | null>(null),
    [words, setWords] = useState<Bytes | undefined>(),
    [err, setErr] = useState(''),
    [need, setNeed] = useState<Locked['what'] | null>(null),
    [pw, setPw] = useState(''),
    [busy, setBusy] = useState(false),
    [odd, setOdd] = useState(false);
  const tryOpen = async (p?: string) => {
    setErr('');
    setBusy(true);
    try {
      setOdd((await isProtected(blob)) === false);
      const opened = await decode(blob, p);
      setDoc(opened.doc);
      setWords(opened.words);
    } catch (e) {
      if (e instanceof Locked) {
        setNeed(e.what);
        setErr(e.message);
      } else setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    void tryOpen();
  }, []);
  return (
    <Sheet title="Restore backup" onClose={onClose}>
      {doc ? (
        <>
          <p>
            Backup from <b>{when(doc.createdAt)}</b> with {count(doc.tables.transactions.length, 'transaction')} and{' '}
            {count(doc.tables.accounts.length, 'account')}.
          </p>
          {odd && (
            <p className="note">
              This backup is from an earlier version and is not encrypted, so anyone could have read or changed it.
              Restore it only if you made it.
            </p>
          )}
          {!!doc.skipped && (
            <p className="err" role="alert">
              {doc.skipped === 1 ? '1 damaged item' : `${doc.skipped} damaged items`} in this backup can’t be used and
              will be left out.
            </p>
          )}
          <p>
            This replaces what is on this device now ({count(d.transactions.length, 'transaction')},{' '}
            {count(d.accounts.length, 'account')}). You can undo it from the Backup page.
            {synced &&
              ' You are signed in, so your other devices change too. Bills shared with friends are brought up to date afterwards.'}
          </p>
          <div className="actions">
            <button
              className="danger"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await restore(doc, d.transactions.length > 0 || d.accounts.length > 0);
                  // A new device goes on using the words that were just typed.
                  if (words && !(await lockState()).words) await saveWords(words);
                  toast('Backup restored.');
                  onClose();
                } catch (e) {
                  fail(e);
                  setBusy(false);
                }
              }}
            >
              Replace and restore
            </button>
            <button onClick={onClose}>Cancel</button>
          </div>
        </>
      ) : need ? (
        <form
          onSubmit={e => {
            e.preventDefault();
            void tryOpen(pw);
          }}
        >
          <p>
            {need === 'words'
              ? `${label} is encrypted. Enter the 12 recovery words you had when you made it.`
              : `${label} is protected with the backup passphrase you chose then.`}
          </p>
          {need === 'words' ? (
            <Field label="Recovery words" error={err}>
              <textarea
                data-focus
                rows={3}
                autoCapitalize="none"
                autoCorrect="off"
                autoComplete="off"
                spellCheck={false}
                value={pw}
                onChange={e => setPw(e.target.value)}
              />
            </Field>
          ) : (
            <Field label="Passphrase" error={err}>
              <input type="password" data-focus autoComplete="off" value={pw} onChange={e => setPw(e.target.value)} />
            </Field>
          )}
          <div className="actions">
            <button className="primary" disabled={!pw || busy}>
              {busy ? 'Opening…' : 'Open backup'}
            </button>
          </div>
        </form>
      ) : err ? (
        <p className="err" role="alert">
          {err}
        </p>
      ) : (
        <p>Reading backup…</p>
      )}
    </Sheet>
  );
}
function SetupSheet({ onClose }: { onClose: () => void }) {
  const [id, setId] = useState(''),
    good = /^[\w-]+\.apps\.googleusercontent\.com$/.test(id.trim()),
    copy = (s: string) =>
      navigator.clipboard.writeText(s).then(
        () => toast('Copied.'),
        () => toast('Could not copy. Select the text instead.', { bad: true }),
      );
  useEffect(() => {
    void drive.clientId().then(v => setId(now => now || v));
  }, []);
  const uri = drive.redirectUri();
  return (
    <Sheet wide title="Set up Google Drive" onClose={onClose}>
      <form
        onSubmit={async e => {
          e.preventDefault();
          if (!good) return;
          await local.set('clientId', id.trim());
          onClose();
        }}
      >
        <p>Google requires every app that uses Drive to have its own ID. It is free and takes about five minutes.</p>
        <ol>
          <li>
            Open{' '}
            <a href="https://console.cloud.google.com/projectcreate" target="_blank" rel="noreferrer">
              Google Cloud Console
            </a>{' '}
            and create a project.
          </li>
          <li>
            Open{' '}
            <a
              href="https://console.cloud.google.com/apis/library/drive.googleapis.com"
              target="_blank"
              rel="noreferrer"
            >
              Google Drive API
            </a>{' '}
            and choose Enable.
          </li>
          <li>
            Set up the{' '}
            <a href="https://console.cloud.google.com/auth/overview" target="_blank" rel="noreferrer">
              consent screen
            </a>{' '}
            as External, and add your own email as a test user.
          </li>
          <li>
            Create an{' '}
            <a href="https://console.cloud.google.com/auth/clients" target="_blank" rel="noreferrer">
              OAuth client
            </a>{' '}
            of type Web application.
          </li>
          <li>
            Under Authorized redirect URIs, add exactly:
            <br />
            <code>{uri}</code>{' '}
            <button type="button" onClick={() => void copy(uri)}>
              Copy
            </button>
          </li>
          <li>Paste the client ID here.</li>
        </ol>
        <Field
          label="Client ID"
          error={id && !good ? 'It should end in .apps.googleusercontent.com' : undefined}
          hint="This is not a secret. Don’t paste the client secret; ExFin doesn’t need it."
        >
          <input value={id} onChange={e => setId(e.target.value)} autoComplete="off" />
        </Field>
        <div className="actions">
          <button className="primary" disabled={!good}>
            Save
          </button>
        </div>
      </form>
    </Sheet>
  );
}
