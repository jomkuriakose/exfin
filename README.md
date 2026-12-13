# ExFin

A finance and shared-expense tracker that runs in the browser and installs on Android, iPhone and desktop. It tracks accounts, spending, budgets, investments and bills split with friends.

**How it works today:** your data lives on your device. There is no ExFin server and no login. Backups go to your own Google Drive, or to a file.

**Before you rely on it:** data on the device is not encrypted by ExFin, and backups are encrypted only if you set a passphrase on the Backup page. Set one. The [review](docs/SECURITY-AND-STRUCTURE-REVIEW.md) lists every known weakness.

**Planned, not built:** login by email or Google, encryption everywhere, and bills that friends can see and edit. See the [plan](docs/PLAN-LOGIN-AND-SHARING.md).

| Contents | |
|---|---|
| [Features](#features) | What ExFin does, and where each part is in the code |
| [How it is built](#how-it-is-built) | Structure, data, calculations, backup, offline use |
| [Run it on this computer](#run-it-on-this-computer) | Setup and tests |
| [Put it on your phone](#put-it-on-your-phone) | Publishing and installing |
| [Connect Google Drive](#connect-google-drive) | Backup setup |
| [Security today](#security-today) | What is and isn't protected |
| [What's next](#whats-next) | Plan and known problems |

Other documents: [feature list and design decisions](docs/FEATURES-AND-ARCHITECTURE.md). ## Features

| Feature | What it does | Where |
|---|---|---|
| **Home** | Net worth, this month's spending and income, money owed, budgets, what is coming up, alerts | `pages/core.tsx` `Home` |
| **Accounts** | Bank, savings, cash, wallet, card, loan, investment, house, vehicle, other. Any currency. Archive, correct a balance | `pages/core.tsx` `Accounts` |
| **Transactions** | Expense, income, refund, transfer, investment, shared bill, loan, settlement. Tags, notes, links, receipts, status, search, filters, bulk changes, undo | `pages/core.tsx` `Transactions`, `ui/TxForm.tsx` |
| **Shared bills** | Split equally, by amount, percent, shares, adjustment or item. Several payers, groups, fewest payments to settle up, send a reminder as text | `ui/SplitEditor.tsx`, `lib/split.ts`, `pages/core.tsx` `SharedPage` |
| **Budgets** | Weekly, monthly or yearly; spending or income; roll over what is left; include sub-tags | `pages/plan.tsx` `Budgets`, `lib/planning.ts` |
| **Insights** | Breakdown by tag, biggest changes, 12-month trend, net worth, where assets are | `pages/plan.tsx` `Insights`, `ui/charts.tsx` |
| **Repeating** | Daily to yearly, on a calendar, added automatically or when you confirm | `pages/plan.tsx` `RecurringPage`, `lib/dates.ts` |
| **Forecast** | Expected balance from repeating entries and budgets, with low-balance warnings | `pages/plan.tsx` `Forecast`, `lib/planning.ts` |
| **Investments** | Holdings, gain or loss, allocation. You type the prices | `pages/plan.tsx` `Investments` |
| **Retirement** | Projects savings in today's money | `pages/plan.tsx` `Retirement` |
| **Rules** | When a transaction matches, tag it, rename it or make it a transfer | `pages/manage.tsx` `Rules`, `lib/rules.ts` |
| **Tags** | Nested, such as Food / Groceries | `pages/manage.tsx` `Tags` |
| **Import and export** | CSV, OFX, QFX and QIF in, without adding the same row twice. CSV out | `pages/manage.tsx` `ImportPage`, `lib/importers.ts` |
| **Backup** | Google Drive (newest seven kept) or a file; optional passphrase; undo a restore | `pages/manage.tsx` `BackupPage`, `lib/backup.ts`, `lib/drive.ts` |
| **Settings** | Currency and rates, week and month start, alerts, light or dark, erase | `pages/manage.tsx` `SettingsPage` |

Not included: bank connections, email or push alerts, live share prices and exchange rates. Each needs a server or a paid data service.

## How it is built

A static web app (PWA) in React 19 and TypeScript, built with Vite. Data is stored in the browser's IndexedDB through Dexie. React, React DOM, Dexie and its React helper are the only packages that reach the user.

```mermaid
flowchart LR
  S[Screens: pages, ui] -->|save| DB[(IndexedDB on the device)]
  DB -->|every change reloads| D[All data in memory]
  D --> C[Calculations: lib]
  C --> S
  DB --> B[Backup file: compressed, optionally encrypted]
  B --> G[Your Google Drive]
  B --> F[A file]
```

### Folders

```text
index.html            Page shell
src/
  main.tsx            Start-up; takes the Google sign-in reply out of the address first
  App.tsx             Navigation, welcome screen, automatic backup, update notice
  styles.css          All styling, light and dark
  lib/                No screens in here
    types.ts          Shape of every record
    db.ts             Storage, repeating entries, receipt clean-up
    ledger.ts         Balances, debts, net worth
    split.ts          Splitting a bill; fewest payments
    planning.ts       Budgets, forecast, insights, retirement, alerts
    money.ts dates.ts Currencies, amounts, calendar periods
    rules.ts          Matching and applying rules
    importers.ts      Bank statement formats, CSV export
    backup.ts         Backup file format, encryption
    check.ts          Checks on every restored record
    drive.ts          Google sign-in for Drive, upload, list, rotate
  ui/                 Shared parts: forms, split editor, charts, dialogs, Back button, crash screen
  pages/              core.tsx (daily use), plan.tsx (planning), manage.tsx (rules, import, backup, settings)
public/               Icons, app manifest, security rules (_headers)
tests/                Unit tests
e2e/                  Whole-app tests in real browsers
docs/                 Plan, review, design decisions
vite.config.ts        Build; also generates the offline service worker
wrangler.toml         Cloudflare Pages settings
```

### Data

Each kind of record has its own table in a database named `exfin`: `accounts`, `transactions`, `people`, `groups`, `tags`, `budgets`, `recurring`, `rules`, `holdings`, `attachments` and `settings`. These go into backups. A twelfth, `local`, holds things for this device only: the Google connection, the backup key and the undo copy.

- **Amounts are whole numbers** in the currency's smallest unit (₹12.50 is `1250`), so rounding never loses money.
- **A shared bill** is a transaction with `payers` (who paid what) and `shares` (who owes what). You are always `me`.
- **IDs** are random, except for repeating entries, whose ID comes from the series and date. Two open tabs therefore cannot add the same one twice.

### Calculation rules

- Only **your share** of a shared bill counts as spending. What you paid for others is owed to you.
- Transfers, loans and settlements are never spending or income. Refunds reduce spending.
- Splits always add up to the exact total; leftover pennies go to the largest remainders.
- With several tags on a transaction, budgets match any of them; reports use the first.
- Amounts in a currency with no exchange rate are left out of totals, and the app says so.

### Backup file

`EXFIN1`, one byte for plain or encrypted, then for encrypted files a 16-byte salt and 12-byte nonce, then compressed JSON. Encryption is AES-256-GCM with a key made from the passphrase by PBKDF2-SHA-256, 600,000 rounds. A restore checks every record, leaves out damaged ones and tells you how many, then replaces everything in one step. If it fails, your data stays as it was.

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

- `npm test` checks the calculations, imports and backup.
- `npm run test:e2e` drives the whole app in your installed Chrome at desktop, Android and iPhone sizes, with a stand-in for Google Drive.
- To add Safari's engine (about 300 MB on disk), run `npx playwright install webkit` once, then `E2E_WEBKIT=1 npm run test:e2e`.
- To use real Chrome on Android, start the emulator (about 6.5 GB on disk), wait for its home screen, then run the tests:

  ```bash
  ~/Library/Android/sdk/emulator/emulator -avd exfin -no-snapshot
  ```

  ```bash
  npm run build && ADB=~/Library/Android/sdk/platform-tools/adb E2E_ANDROID=1 npx playwright test --project=android-device --workers=1
  ```

  These tests erase what ExFin has stored at `localhost:5198` in that phone's Chrome. A new emulator also needs `adb shell am set-debug-app --persistent com.android.chrome` once.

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

3. Build and publish.

   ```bash
   npm run deploy
   ```

   Use the main `….pages.dev` address. Each publish also prints a longer, one-off address; don't enter data there, because every address keeps its own data.
4. Open the address on your phone.
   - **Android (Chrome):** menu, then Install app.
   - **iPhone (Safari):** open the menu beside the address, then Share, View More, Add to Home Screen. Install it **before** you add your accounts. iPhones keep the installed app's data separate from Safari's, so it starts empty. If you already have data in Safari, use Backup > Download backup there, then Restore a backup in the app.

Anyone who finds the address can open the app, but they get their own empty ExFin, not yours.

Pick an address you will keep. Data belongs to the address it was entered at, so a new address starts empty until you restore a backup there. On iPhone, the installed app and the Safari tab also keep separate data: install first, then add your accounts.

## Connect Google Drive

Google requires every app that uses Drive to have its own free ID. Open **Backup > Set up Google Drive** in ExFin and follow the steps there. Do this at the address you will really use, because Google must be given that exact address. Add one redirect address for each place you run ExFin, for example one for localhost and one for your host.

- ExFin asks only for its own hidden folder in your Drive. It cannot see your other files, and you won't see the backups in the normal file list.
- The client ID is not a secret. Never paste the client *secret*; ExFin doesn't need it.
- The newest seven backups are kept. If your backups suddenly become much smaller, the largest older one is kept too.
- After you set a passphrase and make a new backup, the Backup page offers to delete older unprotected ones.

## What backup does and doesn't do

- A backup holds everything: accounts, transactions, shared bills, budgets, rules, settings and receipts. The Google connection and passphrase stay on the device.
- Restoring **replaces** what is on the device. One restore can be undone.
- It is backup, not sync. Two phones do not merge their changes. To move devices, back up on one and restore on the other.
- Automatic backups run only while ExFin is open. Google access lasts about an hour, so ExFin may show a banner asking you to tap when a backup is due.
- If you set a passphrase and lose it, nobody can open those backups.
- Clearing the browser's site data deletes ExFin's data on that device. Keep backups.

## Security today

| Protected | Not protected yet |
|---|---|
| No server holds your data | Data on the device is not encrypted |
| No third-party scripts; strict browser security rules | Backups are plain unless you set a passphrase |
| Google access limited to ExFin's own hidden folder | Anyone who can open your unlocked device can open ExFin |
| Passphrase backups use strong encryption | The Google access token (valid about an hour) is stored as it is |
| Restored files are checked record by record | |
| **Erase everything** also disconnects Google Drive | |

Full list, with priorities: [review](docs/SECURITY-AND-STRUCTURE-REVIEW.md).

## What's next

1. Put the project in git and finish the groundwork listed in the [review](docs/SECURITY-AND-STRUCTURE-REVIEW.md).
2. Encrypt data on the device and all backups.
3. Add login by email or Google, and sync between your own devices.
4. Share bills with friends, who can edit them too.

Design, costs and decisions: [plan](docs/PLAN-LOGIN-AND-SHARING.md).

## Using another host

Upload `dist` to any static HTTPS host. `public/_headers` (security policy and caching) is read by Cloudflare Pages and Netlify; other hosts ignore it. Don't add a rule that answers missing files with the home page.

## Updating

Run `npm run deploy` again. Open copies of ExFin show an Update button.
