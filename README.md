# ExFin

A finance and shared-expense tracker that runs in the browser and installs on Android, iPhone and desktop. It tracks accounts, spending, budgets, investments and bills split with friends.

**How it works today:** your data lives on your device. Signing in with Google is optional. It keeps your own devices in step, and lets you share bills with friends who can see and edit them. Both go through a small server that stores only encrypted data. Backups go to your own Google Drive, or to a file.

**Encryption:** everything ExFin saves on the device is encrypted, and so is every backup. Two steps are yours: open **Security**, write down your 12 recovery words, and turn on app lock. If you lose the words and the device, nobody can recover your data. The [review](docs/SECURITY-AND-STRUCTURE-REVIEW.md) lists every known weakness.

| Contents | |
|---|---|
| [Features](#features) | What ExFin does, and where each part is in the code |
| [How it is built](#how-it-is-built) | Structure, data, calculations, backup, offline use |
| [Run it on this computer](#run-it-on-this-computer) | Setup and tests |
| [Put it on your phone](#put-it-on-your-phone) | Publishing and installing |
| [Turn on login](#turn-on-login) | One-time setup of the server and Google sign-in |
| [Connect Google Drive](#connect-google-drive) | Backup setup |
| [Security today](#security-today) | What is and isn't protected |
| [What's next](#whats-next) | Plan and known problems |

Other documents: [feature list and design decisions](docs/FEATURES-AND-ARCHITECTURE.md). ## Features

| Feature | What it does | Where |
|---|---|---|
| **Home** | Net worth, this month's spending and income, money owed, budgets, what is coming up, alerts | `pages/home.tsx` |
| **Accounts** | Bank, savings, cash, wallet, card, loan, investment, house, vehicle, other. Any currency. Archive, correct a balance | `pages/accounts.tsx` |
| **Transactions** | Expense, income, refund, transfer, investment, shared bill, loan, settlement. Tags, notes, links, receipts, status, search, filters, bulk changes, undo | `pages/transactions.tsx`, `ui/TxForm.tsx` |
| **Shared bills** | Split equally, by amount, percent, shares, adjustment or item. Several payers, groups, fewest payments to settle up, send a reminder as text | `ui/SplitEditor.tsx`, `lib/split.ts`, `pages/shared.tsx` |
| **Sharing with friends** | Invite someone by email. You both see and edit the bills you are both in. Earlier versions, deleted bills brought back, leave or stop at any time | `ui/Friends.tsx`, `src/sync/share.ts`, `data/shared.ts` |
| **Budgets** | Weekly, monthly or yearly; spending or income; roll over what is left; include sub-tags | `pages/budgets.tsx`, `lib/planning.ts` |
| **Insights** | Breakdown by tag, biggest changes, 12-month trend, net worth, where assets are | `pages/insights.tsx`, `ui/charts.tsx` |
| **Repeating** | Daily to yearly, on a calendar, added automatically or when you confirm | `pages/recurring.tsx`, `lib/dates.ts` |
| **Forecast** | Expected balance from repeating entries and budgets, with low-balance warnings | `pages/forecast.tsx`, `lib/planning.ts` |
| **Investments** | Holdings, gain or loss, allocation. You type the prices | `pages/investments.tsx` |
| **Retirement** | Projects savings in today's money | `pages/retirement.tsx` |
| **Rules** | When a transaction matches, tag it, rename it or make it a transfer | `pages/rules.tsx`, `lib/rules.ts` |
| **Tags** | Nested, such as Food / Groceries | `pages/tags.tsx` |
| **Import and export** | CSV, OFX, QFX and QIF in, without adding the same row twice. CSV out | `pages/import.tsx`, `lib/importers.ts` |
| **Backup** | Google Drive (newest seven kept) or a file; always encrypted; undo a restore | `pages/backup.tsx`, `backup/file.ts`, `backup/drive.ts` |
| **Security** | 12 recovery words; app lock with a passphrase, and fingerprint or face where the browser supports it; locks by itself | `pages/security.tsx`, `ui/Lock.tsx`, `data/vault.ts` |
| **Account** | Sign in with Google, keep your devices in step, see and sign out devices, change the key when one is lost, delete the account | `pages/account.tsx`, `src/sync/`, `server/app.ts` |
| **Settings** | Currency and rates, week and month start, alerts, light or dark, erase | `pages/settings.tsx` |

Not included: bank connections, email or push alerts, live share prices and exchange rates. Each needs a server or a paid data service.

## How it is built

A static web app (PWA) in React 19 and TypeScript, built with Vite. Data is stored in the browser's IndexedDB through Dexie. React, React DOM and Dexie are the only packages that reach the user.

```mermaid
flowchart LR
  S[Screens: pages, ui] -->|change| D[All data in memory: data/store]
  D -->|encrypt, then save| DB[(Encrypted database on the device)]
  DB -->|decrypt once, when ExFin opens| D
  D --> C[Calculations: lib]
  C --> S
  D --> B[Backup file: compressed, encrypted]
  B --> G[Your Google Drive]
  B --> F[A file]
```

### Folders

```text
index.html            Page shell
src/
  main.tsx            Start-up; takes the Google sign-in reply out of the address first
  Root.tsx            Opens the encrypted storage, lock screen, locks again after time away
  App.tsx             Navigation, welcome screen, automatic backup, update notice
  styles.css          All styling, light and dark
  crypto/             All encryption. Imports nothing from the rest of the app
    box.ts            Keys, encrypt, decrypt
    words.ts          The 12 recovery words (standard list in wordlist.ts)
  data/               The only code that reads or saves data
    vault.ts          The encrypted database, and what can unlock its key
    store.ts          Data in memory, saving changes, keeping open tabs in step
    actions.ts        Changes that touch several records: repeating entries, tags, receipts
    check.ts          Checks on every restored record
    outbox.ts         What has to be sent, and settling conflicts between devices
    track.ts          Notes what friends have to hear about, whichever screen changed it
    shared.ts         Bills shared with friends: keys, sending, merging, earlier versions
    migrate.ts        Moves data from version 1.0, which was not encrypted
  backup/
    file.ts           Backup file format, restore, undo
    drive.ts          Google sign-in for Drive, upload, list, rotate
  sync/               Login and sync. Sees only encrypted data
    api.ts            Requests to the server
    engine.ts         When to send and fetch
    account.ts        Creating, joining and leaving an account
    share.ts          Invitations, exchanging bills with friends, new keys when someone leaves
    newkey.ts         A new account key after losing a device
  lib/                Calculations only
    types.ts          Shape of every record
    ledger.ts         Balances, debts, net worth
    split.ts          Splitting a bill; fewest payments
    sharing.ts        Which part of a bill is shared, with whom, and how two changes are merged
    planning.ts       Budgets, forecast, insights, retirement, alerts
    money.ts dates.ts Currencies, amounts, calendar periods
    rules.ts          Matching and applying rules
    importers.ts      Bank statement formats, CSV export
  pages/              One file per screen
  ui/                 Shared parts: forms, split editor, charts, dialogs, Back button, lock and crash screens
server/               The server
  app.ts              Google sign-in, devices, encrypted records
  sharing.ts          Invitations, connections and shared bills
  common.ts           Parts both use
functions/api/        Connects server/ to Cloudflare Pages
migrations/           The server's database tables
public/               Icons, app manifest, security rules (_headers)
tests/                Unit tests
e2e/                  Whole-app tests in real browsers
docs/                 Plan, review, design decisions
vite.config.ts        Build; also generates the offline service worker
wrangler.toml         Cloudflare Pages settings
```

A test enforces three rules: only `data/` touches the database, `lib/` and `crypto/` import no screens or storage, and only `crypto/` uses the browser's encryption functions.

### Data

There are eleven kinds of record: `accounts`, `transactions`, `people`, `groups`, `tags`, `budgets`, `recurring`, `rules`, `holdings`, `attachments` and `settings`. All go into backups. A twelfth, `device`, holds things for this device only, such as the Google connection.

With sharing there are four more, kept in step between your own devices but not in backups: `links` (friends you are connected to), `spaces` (the keys of what you share), `self` (your own pair of keys) and `gone` (deleted bills on their way out). `mirror` holds the latest version of each shared bill, on this device only.

They are stored together in one database, `exfin-vault`, each record encrypted separately under a scrambled name. Reading the database shows only how many records there are, roughly how big they are, and the order they were saved in.

- **Amounts are whole numbers** in the currency's smallest unit (₹12.50 is `1250`), so rounding never loses money.
- **A shared bill** is a transaction with `payers` (who paid what) and `shares` (who owes what). You are always `me`.
- **IDs** are random, except for repeating entries, whose ID comes from the series and date. Two open tabs therefore cannot add the same one twice.

To save something, call `change(w => …)` from `data/store.ts`. Everything inside is saved together or not at all. The function must not wait for anything, because a browser database transaction ends while it waits; `change` refuses one that does.

### Encryption

```mermaid
flowchart TD
  D[Key stored on this device, app lock off] -->|unlocks| K[Account key: 256 random bits]
  P[Passphrase, or fingerprint or face, app lock on] -->|unlocks| K
  W[12 recovery words] -->|unlocks| K
  K --> R[Key for records and receipts]
  K --> N[Key that scrambles names]
  K --> B[A new key for each backup]
```

- Encryption is AES-256-GCM, using only what the browser provides. Each record has its own random nonce and is tied to its name, so records cannot be altered or swapped unnoticed.
- The passphrase is slowed down with PBKDF2-SHA-256, 600,000 rounds.
- The 12 words are 128 random bits in the standard BIP-39 form.

### Calculation rules

- Only **your share** of a shared bill counts as spending. What you paid for others is owed to you.
- Transfers, loans and settlements are never spending or income. Refunds reduce spending.
- Splits always add up to the exact total; leftover pennies go to the largest remainders.
- With several tags on a transaction, budgets match any of them; reports use the first.
- Amounts in a currency with no exchange rate are left out of totals, and the app says so.

### Login and sync

Signing in and unlocking are separate. **Google shows who you are; the 12 words unlock the data.** A Google login alone, even a stolen one, gets no data: the server also asks the device for proof that it holds the account key.

- **First device:** sign in, save the words, and an encrypted copy goes to the account.
- **Another device:** sign in, type the 12 words. If it already has data, choose to add that to the account or delete it.
- **Same device again:** Google only, because it still has the key.
- Changes are sent about a second after you make them. Each device looks for new ones when it opens, when it comes back to the front or online, and every minute.
- If two devices change the same record, the later change wins. The times are inside the encrypted records, so the server cannot see or use them.
- A record that is altered, swapped, rolled back or invented by the server is refused, and the device puts its own version back.
- Receipts are fetched the first time they are opened on another device.

**If you lose a device,** open **Account > I lost a device** on one you still have. Turn app lock off first, and have paper ready.

1. ExFin asks for a Google sign-in from the last few minutes, then shows 12 new recovery words.
2. Everything on this device is encrypted again with a new account key. The server deletes its old copy, signs out all other devices and receives the new one. If this is cut off, the next sync finishes it. Keep the page open until it says Up to date: until then, the newest copy is only on this device.
3. On each device you still have, sign in and enter the new words. Changes made there in the meantime are kept.
4. Every group and friend you share bills with gets a new key too. Friends do nothing.

This cannot erase the lost device. What is on it is protected only by app lock and the device's own lock. Earlier backups still open with the earlier words: if someone may have those, make a new backup and delete the old ones.

The server stores: a scrambled Google ID, when the account and its devices were added and last used, the account key locked with the words, and encrypted records and receipts. It stores your email address only in a scrambled form, so that an invitation can find you. Anyone holding a copy can count records, see their rough size, when devices were active and which accounts share with each other, and nothing else.

### Sharing bills with friends

1. You both need to be signed in. Open **Shared > the person > Invite**, type the email they use with Google, and send them the link yourself, for example by WhatsApp. ExFin sends no email.
2. They open the link and sign in with that address. The link works once, for that address only, for 7 days.
3. From then on you both have the bills you are both in, and everything in groups you share, earlier ones too. Either of you can edit or delete them. On an iPhone with ExFin installed, paste the link under **Shared > Enter an invitation**.

| Friends see | Only you see |
|---|---|
| Type, date, description, amount, currency, who paid, who owes, how it was split | Your account, tags, status, note, link and receipt |
| The group's name and members | Everything that is not a shared bill |

- **Both change a bill at once:** changes to different parts are both kept. If both changed the money, the one saved first stands, and the other person sees it on Home with a **Use mine** button.
- **A friend adds a bill you paid:** Home asks which account it was.
- **A friend changes a bill you had reconciled:** Home tells you.
- **Mistakes:** open a bill to see who changed it last and restore any of its last 10 versions. **Shared > Deleted shared bills** brings one back for 30 days.
- **People without ExFin** can still be in a shared group, by name.
- **Stop sharing, or leave a group:** both sides keep their copies, which no longer follow each other. A friend who stops cannot be made to forget what they have seen.
- **If you had both typed in the same bills before connecting,** they count twice. Delete one of each.
- **Restoring a backup** never undoes what friends changed since.

How it is protected: each group, and each set of people who share bills, has its own random key. Every person also has a pair of keys, one public and one private (ECDH on the P-256 curve, built into browsers). A group's key is sent to each member in a box only that member can open. Public keys are themselves locked with a key that came with the link or the group, so the server cannot swap in its own. The secret part of the link comes after `#`, which browsers never send to a server, and the app removes it from the address at once. Each version carries its author inside the encryption, and the server adds who really sent it; if the two differ, it is refused. When someone leaves or is removed, the first of the others to sync makes a new key for those who remain, and the server then refuses anything locked with the old one. Everything from a friend is checked field by field before it is used.

### Backup file

`EXFIN2`, then a short header, then compressed and encrypted data. The header carries the account key locked with the recovery words, so **the file and the 12 words are enough** on any device. On the device that made it, a backup opens without the words. Changing any byte makes it fail to open.

Files from version 1.0 (`EXFIN1`, plain or with a passphrase) can still be restored. Plain ones show a warning first.

A restore checks every record, leaves out damaged ones and tells you how many, then replaces everything in one step. If it fails, your data stays as it was.

### Moving from version 1.0

This happens by itself the first time the new version opens. ExFin encrypts a copy, reads it back, compares every record and receipt, and only then deletes the old readable copy. If anything differs, the old data stays and ExFin says so. The old backup passphrase is not carried over: new backups use the 12 words.

### Offline use and updates

The build creates `sw.js`, which saves every app file on first visit. ExFin then opens without a connection. A new version waits until the person taps **Update**.

## Run it on this computer

```bash
npm install
```

```bash
npm run dev
```

Open http://localhost:5199. To try the real build, including offline use, run `npm run build` and then `npm run preview`, which opens at http://localhost:5198.

### Tests

- `npm test` checks the calculations, imports, encryption, locks, moving old data, backup, sync and sharing. One test lets three friends on four devices make random changes, often offline, and compares their balances. `ROUNDS=400 npm test` makes it longer.
- `npm run local` runs ExFin with its server at http://localhost:5197, with a stand-in for Google, so you can try login and sharing without any setup. Type any address to be that person; use a second browser, or a private window, to be a friend.
- `npm run check` runs formatting, type checks and those tests. Run it before every commit. `npm run format` fixes formatting.
- `npm run test:e2e` drives the whole app in your installed Chrome at desktop, Android and iPhone sizes, with stand-ins for Google sign-in and Google Drive, and ExFin's server on Cloudflare's local runtime.
- To add Safari's engine (about 300 MB on disk), run `npx playwright install webkit` once, then `E2E_WEBKIT=1 npm run test:e2e`.
- To use real Chrome on Android, start the emulator (about 6.5 GB on disk), wait for its home screen, then run the tests:

  ```bash
  ~/Library/Android/sdk/emulator/emulator -avd exfin -no-snapshot
  ```

  ```bash
  npm run build && ADB=~/Library/Android/sdk/platform-tools/adb E2E_ANDROID=1 npx playwright test --project=android-device --workers=1
  ```

  These tests erase what ExFin has stored at `localhost:5197` and `localhost:5198` in that phone's Chrome. A new emulator also needs `adb shell am set-debug-app --persistent com.android.chrome` once.

## Put it on your phone

Phones only install web apps from an `https://` address, so ExFin has to be hosted somewhere first.

The project is set up for Cloudflare Pages, which is free for this use. Only the app's code is uploaded, never your data.

1. Sign in to Cloudflare (create a free account first if you need one). This opens your browser.

   ```bash
   npx wrangler@4.173.1 login
   ```

2. Create the project. This is needed once. If the address is already taken, Cloudflare adds a few letters to it.

   ```bash
   npx wrangler@4.173.1 pages project create exfin --production-branch main
   ```

3. Do the one-time setup in [Turn on login](#turn-on-login). To publish without login, delete the `[[d1_databases]]` part of `wrangler.toml` instead.
4. Build and publish.

   ```bash
   npm run deploy
   ```

   Use the main `….pages.dev` address. Each publish also prints a longer, one-off address; don't enter data there, because every address keeps its own data.
5. Open the address on your phone.
   - **Android (Chrome):** menu, then Install app.
   - **iPhone (Safari):** open the menu beside the address, then Share, View More, Add to Home Screen. Install it **before** you add your accounts. iPhones keep the installed app's data separate from Safari's, so it starts empty. If you already have data in Safari, use Backup > Download backup there, then Restore a backup in the app.

Anyone who finds the address can open the app, but they get their own empty ExFin, not yours.

Pick an address you will keep. Data belongs to the address it was entered at, so a new address starts empty until you restore a backup there. On iPhone, the installed app and the Safari tab also keep separate data: install first, then add your accounts.

## Turn on login

Once, after creating the project and before publishing. Everything here fits Cloudflare's free plan. `ADDRESS` below is your `….pages.dev` address.

1. Create the database. Copy the `database_id` it prints into `wrangler.toml`.

   ```bash
   npx wrangler@4.173.1 d1 create exfin
   ```

2. Create its tables.

   ```bash
   npx wrangler@4.173.1 d1 migrations apply exfin --remote
   ```

3. In the [Google Cloud console](https://console.cloud.google.com/auth/clients), set up the consent screen if asked (audience: External), then create a client of type **Web application**. Under **Authorized redirect URIs** add `https://ADDRESS/api/auth/callback`. While the app's status is **Testing**, only the people you list as test users can sign in.
4. Store three secrets. Each command asks for a value; paste the client ID, then the client secret. The third makes its own value.

   ```bash
   npx wrangler@4.173.1 pages secret put GOOGLE_CLIENT_ID --project-name exfin
   ```

   ```bash
   npx wrangler@4.173.1 pages secret put GOOGLE_CLIENT_SECRET --project-name exfin
   ```

   ```bash
   openssl rand -base64 48 | npx wrangler@4.173.1 pages secret put AUTH_SECRET --project-name exfin
   ```

   Never put these in a file in the project. Don't replace `AUTH_SECRET` later: existing accounts would no longer be found, and each person would have to start a new one from a device that still has their data.

The free plan allows 500 MB for the whole database, shared by everyone who signs in. Receipts use most of it.

Then publish. At most 100 people can create an account; set a `MAX_USERS` variable to change that.

## Connect Google Drive

Google requires every app that uses Drive to have its own free ID. Open **Backup > Set up Google Drive** in ExFin and follow the steps there. Do this at the address you will really use, because Google must be given that exact address. Add one redirect address for each place you run ExFin, for example one for localhost and one for your host.

- ExFin asks only for its own hidden folder in your Drive. It cannot see your other files, and you won't see the backups in the normal file list.
- The client ID is not a secret. Never paste the client *secret*; ExFin doesn't need it.
- The newest seven backups are kept. If your backups suddenly become much smaller, the largest older one is kept too.
- If Drive still holds unencrypted backups from version 1.0, the Backup page marks them and offers to delete them once an encrypted one exists.

## What backup does and doesn't do

- A backup holds everything: accounts, transactions, shared bills, budgets, rules, settings and receipts. Connections with friends are not in it: they come back when you sign in. The Google connection and app lock stay on the device.
- Restoring **replaces** what is on the device. One restore can be undone.
- It is a safety copy. To keep two phones in step, sign in on both. If you are signed in, restoring changes your other devices too.
- Automatic backups run only while ExFin is open. Google access lasts about an hour, so ExFin may show a banner asking you to tap when a backup is due.
- The first backup asks you to save your 12 recovery words. Without them, nobody can open a backup on another device.
- If you make new words, earlier backups still open with the earlier ones. If someone has seen those, make a new backup and delete the earlier backups.
- Clearing the browser's site data deletes ExFin's data on that device. Keep backups.

## Security today

| Protected | Not protected |
|---|---|
| Data, receipts and the Google access token are encrypted on the device | With app lock **off**, the key is on the same device, so anyone who can open your device can open ExFin |
| Every backup is encrypted. Google cannot read it | Anyone who has your 12 words *and* a backup |
| With app lock on, the data needs your passphrase, fingerprint or face, or the 12 words | Someone using the device while ExFin is open, or malware on it |
| ExFin's server holds only encrypted data, and only if you sign in | CSV exports are readable files |
| Friends get only the bills you share. The server cannot read them or pretend to be a friend | A friend can enter a wrong amount, copy what they see, or show it to others. The earlier versions show who changed what |
| An invitation works once, for one email address | Someone who has the link *and* can sign in as that address |
| Someone who leaves or is removed gets nothing more, and the group gets a new key. Even a stolen copy of the server's data shows them nothing later | What they had already seen |
| A stolen Google login gives no data without the 12 words | It can delete the server's copy. Your devices and backups keep theirs |
| A lost device can be shut out for good with a new key (**Account > I lost a device**) | That device keeps the data it already has, and if it is still signed in to Google it could delete your account on the server: sign it out in your Google account too. Plain **Sign out** does not change the key, so such a device could sign back in |
| No third-party scripts; strict browser security rules | Someone who takes over the website and changes the app's code |
| Google access limited to ExFin's own hidden folder | The number and rough size of records |
| Restored files are checked record by record | Traces of old, deleted files may stay on a disk until it reuses the space |

Choose a passphrase of several words. Someone with a copy of the device's storage could try guesses for as long as they like.

This has not had an outside security review. Have one before other people rely on it.

Full list, with priorities: [review](docs/SECURITY-AND-STRUCTURE-REVIEW.md).

## What's next

1. ~~Groundwork: git, one data layer, one file per screen.~~ Done.
2. ~~Encryption on the device and of every backup.~~ Done.
3. ~~Google login, and sync between your own devices.~~ Built and tested on this computer. It needs the setup in [Turn on login](#turn-on-login), and has not been tried with real Google sign-in.
4. ~~Bills shared with friends, who can edit them too.~~ Built and tested on this computer, with stand-ins for Google.
5. Before inviting people: an outside security review, and a privacy notice. New keys when someone is removed or a device is lost are done.

Design, costs and decisions: [plan](docs/PLAN-LOGIN-AND-SHARING.md).

## Using another host

Upload `dist` to any static HTTPS host. `public/_headers` (security policy and caching) is read by Cloudflare Pages and Netlify; other hosts ignore it. Don't add a rule that answers missing files with the home page.

## Updating

Run `npm run deploy` again. Open copies of ExFin show an Update button.
