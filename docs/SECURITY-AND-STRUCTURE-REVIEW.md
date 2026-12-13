# Security and structure review

Reviewed 13 Dec 2026: today's code, how it is organised, and the [login and sharing plan](PLAN-LOGIN-AND-SHARING.md). This was done by the same author as the code, so it does not replace an independent review before other people use ExFin.

**Updated the same day:** A3 to A10 and A12 are fixed, A11 in part, and C5 is fixed. Each fix has a test, mostly in `tests/review.test.ts`. A1 and A2 need the encryption work in phase 1 of the plan. The weak points of the plan (B) and the other structure findings (C) are unchanged.

## 1. Flaws found in the app

The table describes each flaw as it was found. "Tested" means shown by running the code. "Read" means found by reading it.

| # | Status | Priority | Flaw | What could happen | Fix | Evidence |
|---|---|---|---|---|---|---|
| A1 | Open | High | Everything on the device is stored unencrypted, including receipts and the undo copy | Anyone with the unlocked device or a copy of the browser's files can read it | Plan, phase 1 | Read: `src/lib/db.ts` |
| A2 | Open | High | Backups are unencrypted unless you add a passphrase | Anyone who gets the file or into the Google account's app data can read it | Plan, phase 1. Until then, set a passphrase on the Backup page | Read: `src/lib/backup.ts`, `encode` |
| A3 | Fixed | High | **Erase everything** does not stop automatic backups. If you start again on that device, small new backups push out the good ones, because only seven are kept | After about seven daily backups, the old data is gone from Drive | Erasing now disconnects Google and turns off automatic backup. If backups suddenly become much smaller, the largest older one is kept as well as the newest seven | Read: `src/pages/manage.tsx` (Settings), `src/lib/drive.ts`, `backupNow` |
| A4 | Fixed | Medium | **Erase everything** leaves the backup key, Google access and Google email on the device, though the text says all ExFin data is deleted | The next person using the browser could reach the backups for up to an hour | Clear the device-only table too | Tested: the backup key was still there. The rest is from the same code |
| A5 | Fixed | Medium | The crash screen's **Download backup** ignores your passphrase | You get an unencrypted file without being told | Use the passphrase key there too | Read: `src/ui/Crash.tsx` |
| A6 | Fixed | Medium | Setting a passphrase does not affect older backups in Drive | Up to seven unencrypted copies stay there until replaced | The Backup page marks them and offers to delete them, once a protected one exists | Read: `src/lib/drive.ts` |
| A7 | Fixed | Medium | Restore accepts an unencrypted file even when you have set a passphrase | Someone with access to the Drive folder could swap in a false backup, and you would not be told | Warn when a backup is unprotected but this device uses a passphrase | Tested |
| A8 | Fixed | Medium | A wildcard rule with many `*` can freeze the app | 5 stars against 120 letters took 0.6 seconds; longer text ran for minutes. Only your own rules or a false backup can cause it now. **With sharing, a friend's bill description could trigger it** | Match wildcards with a simple scan instead of a regular expression | Tested: `src/lib/rules.ts` |
| A9 | Fixed | Medium | Restore checks are too loose: it accepts a bill whose shares are text or do not add up | Wrong balances or a crash after restoring a damaged or false file | Every record is checked (`src/lib/check.ts`). Damaged ones are left out and the number is shown, so one bad record no longer blocks a whole backup. The same checks will serve for friends' bills | Tested: `validate` in `src/lib/backup.ts` |
| A10 | Fixed | Low | No size limit when opening a backup | A small false file could expand until the app runs out of memory | Stop above a set size | Read |
| A11 | Partly fixed | Low | The Google access token (valid about an hour) is stored unencrypted, and arrives in the page address. ExFin removes it from the address before anything is shown | Useful only to someone already inside the browser | Done: `include_granted_scopes` is gone, so a Drive token never also carries sign-in rights. Still open: encrypting the token, in phase 1 | Read: `src/lib/drive.ts` |
| A12 | Fixed | Low | The browser security rules allow connections to all of `www.googleapis.com` | If hostile code ever ran, it could send data to its own Google account | Allow only the Drive paths. Add `require-trusted-types-for 'script'` and `Cross-Origin-Opener-Policy` | Read: `public/_headers` |

**Already good:** no third-party scripts; strict security rules; hostile text is shown as text (tested in all browsers); Google access limited to ExFin's own folder; sign-in replies are checked against the request; passphrase backups use AES-256-GCM with 600,000 PBKDF2 rounds; restores are all-or-nothing; CSV export defuses formulas; `npm audit` reports no known problems.

## 2. Weak points in the plan

| # | Weak point | How the plan handles it | What remains |
|---|---|---|---|
| B1 | Whoever controls the website can change the app's code and collect keys | Protected deploy accounts, reviewed releases, no outside scripts, outside check of published files | **Real. Only a store-installed app removes it.** The app and the server are published together, so treat a full Cloudflare account takeover as this case |
| B2 | Losing all devices and the 12 words loses the data | Plain warning, and a check that the words were written down | Real, by design |
| B3 | The server could hand out false keys and listen in on a new connection | Secret in the invite link that never reaches the server; safety code to compare. The invitation carries the space's key, locked with that secret, so joining is instant; the key is replaced as soon as the inviter's app next opens | Someone who sees the link *and* controls the server, or the friend's mailbox, before it is used |
| B4 | The server sees who shares with whom, when and how much data | Hashed emails, rounded sizes, random IDs | Connections and timing remain visible |
| B5 | Emails could be recovered from their hashes if the hash key is stolen too | The key is kept outside the database | A full server takeover can also collect emails as people sign in |
| B6 | A friend sends harmful or false bills | Strict checks, signatures, history, restore | They can still enter a *believable* wrong amount. History shows who did |
| B7 | A removed member keeps old keys | New key for everything later | They keep what they had already seen |
| B8 | The server shows old data as if it were new, or hides a change | The device remembers the latest change number and warns | A device set up from scratch cannot tell |
| B9 | Someone opens an account with a friend's email first | The invite works only for someone who has proved they own that email | Someone who controls the friend's mailbox *and* has the link |
| B10 | Email codes are guessed, or used to flood someone's inbox | 5 attempts, 10 minutes, limits per address and network | Determined flooding may need a CAPTCHA |
| B11 | Google sign-in takes over an email account | Recognised by Google's permanent ID; automatic joining only where Google is authoritative | Low |
| B12 | A stolen login deletes everything | Fresh sign-in, 7-day wait, separate Drive backup | Low |
| B13 | Restoring an old backup overwrites friends' changes | Restore covers personal data only | Low |
| B14 | Local encryption without app lock protects little | App lock recommended at setup, and the app says what skipping it means | The person's choice |
| B15 | An extra key wrongly given to a space member exposes private notes or accounts | Private and shared parts are separate records with separate keys from the start | Must be tested on every release |
| B16 | Bugs in our own encryption code | Built-in browser cryptography, one small module, published test values, outside review | Reason for phase 4 |
| B17 | Holding other people's accounts brings legal duties (privacy notice, deletion, breach notices; for example India's DPDP Act) | Account deletion, export and little stored data | Get advice before opening to the public |

## 3. How the project is organised

### What works well
- Calculations (`ledger`, `split`, `planning`, `money`, `dates`) are separate from screens and storage, and well tested.
- Few dependencies: four packages reach the user.
- 68 unit tests, plus whole-app tests on desktop, Android and Safari's engine.

### What to improve

| # | Finding | Why it matters | Change |
|---|---|---|---|
| C1 | **The project is not in git** | No history, no way back from a bad edit, and no reviewed releases, which B1 depends on | Create a repository first. |
| C2 | Screens save data directly: 48 places across 6 files | Encryption and sync would have to be added in all of them, and one missed place is a leak | One data layer (`src/data`) that every screen uses. **This must come before encryption** |
| C3 | You are stored as `me` in every bill | Meaningless on a friend's device | Permanent member IDs, turned into `me` on reading |
| C4 | Private and shared parts of a bill are one record | Sharing would leak account links, tags and notes | Two record types |
| C5 | **Fixed.** "Who owes whom" depends on whose device works it out | Friends could see amounts one paisa apart, or different suggested payments | One calculation, ties broken by ID (`pairDebts` in `src/lib/ledger.ts`). It gives friends equal results only once C3 is done, because everyone is still `me` on their own device |
| C6 | People are matched by name | Two friends called Ravi become one | Match by ID; ask when a name is already used |
| C7 | Every change reloads all tables | Fine now with 10,000 transactions; too slow once each record must be decrypted | Keep data in memory, update what changed |
| C8 | Records have no version or change time, and deletions leave no trace | Sync cannot work without them | Add in phase 0 |
| C9 | Files are short but very dense: 121 lines in the screens are over 300 characters. `core.tsx` holds home, transactions, accounts *and* sharing | Hard to read, review and compare changes | Formatter plus one file per screen |
| C10 | All screens load as one 480 KB file (146 KB compressed) | Slower first open on a phone | Load rarely used screens on demand. Offline use needs them all saved by the service worker, which it already does |
| C11 | No automatic checks on each change | A broken or unsafe change can be published | Run type checks, tests and `npm audit` on every push; publish only from there |
| C12 | No storage upgrade path has been needed so far | Phase 1 changes every stored record | Write and test upgrades with real old data |

### Suggested layout

```text
src/
  core/        calculations only (today's lib: ledger, split, money, dates, planning, rules)
  data/        the only code that saves: memory store, repositories, checks, upgrades
  crypto/      keys, encrypt/decrypt, recovery words. Small, no other imports
  sync/        send, fetch, merge
  backup/      file formats, Google Drive
  features/    one folder per area: home, transactions, accounts, shared, budgets, …
  ui/          buttons, forms, charts
functions/api/ server: sign-in, sync, spaces, invites, files
shared/        record shapes and checks used by both app and server
tests/  e2e/  docs/
```

Two rules, enforced by an automatic check: only `data/` may touch the database, and `core/` and `crypto/` may not import from screens.

## 4. What to do first

1. **Now:** set a backup passphrase (Backup page) and create a git repository.
2. **Then** the rest of phase 0 in the plan.
