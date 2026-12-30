# ExFin

A finance and shared-expense tracker that runs in the browser and installs on Android, iPhone and desktop. It tracks accounts, spending, budgets, investments and bills split with friends.

**How it works today:** your data lives on your device. Signing in with Google is optional. It keeps your own devices in step, and lets you share bills with friends who can see and edit them. Both go through a small server that stores only encrypted data. Backups go to your own Google Drive, or to a file.

**Encryption:** everything ExFin saves on the device is encrypted, and so is every backup. Two steps are yours: open **Security**, write down your 12 recovery words, and turn on app lock. If you lose the words and the device, nobody can recover your data. The [review](docs/SECURITY-AND-STRUCTURE-REVIEW.md) lists every known weakness.

| Contents | |
|---|---|
| [Features](#features) | What ExFin does, and where each part is in the code |
| [Design](#design) | Decisions and what they cost, the whole system, folders |
| [Implementation](#implementation) | Storage, encryption, calculations, sync, sharing, server, backup |
| [Run it on this computer](#run-it-on-this-computer) | Setup and tests |
| [Put it on your phone](#put-it-on-your-phone) | Publishing and installing |
| [Turn on login](#turn-on-login) | One-time setup of the server and Google sign-in |
| [Connect Google Drive](#connect-google-drive) | Backup setup |
| [Security today](#security-today) | What is and isn't protected |
| [What's next](#whats-next) | Plan and known problems |

**Other documents**

| Document | What is in it |
|---|---|
| [Status](docs/STATUS.md) | **Every feature, how far it was tried, and the next steps** |
| [Changes](CHANGELOG.md) | What changed, newest first |
| Code documentation: run `npm run docs`, then open `docs/code/index.html` | Every file, function and record type, made from the comments in the code |
| [Progress](docs/PROGRESS.md) | Features being added now, and what was left out |
| [Hosting guide](docs/HOSTING.md) | Your own copy on your own web address, step by step |
| [Tests](tests/README.md) | How to run them, what they cover, latest results |
| [Features and architecture](docs/FEATURES-AND-ARCHITECTURE.md) | The feature list and the first design decisions |
| [Security and structure review](docs/SECURITY-AND-STRUCTURE-REVIEW.md) | Known weaknesses, and what was done about them |
| [Plan for login and sharing](docs/PLAN-LOGIN-AND-SHARING.md) | The plan, and where the result differs |

**Want your own copy, on your own web address?** Follow the [hosting guide](docs/HOSTING.md).

## Features

File names are inside `src/`.

### Everyday money

**Home** (`pages/home.tsx`)
- Net worth with a chart of up to 12 months, from when you added your accounts, and the change since last month, this month's income, spending and what is left, and what friends owe you or you owe them.
- Buttons to add an expense, income, shared bill or transfer straight away.
- Accounts, top spending, budgets, what repeats in the next 14 days, and recent transactions.
- Alerts: a budget is over or at 90%, an account is low or forecast to run low within 30 days, a card is near its limit, a large expense in the last week, a repeating entry is due, an exchange rate is missing.
- Shared bills that need a decision from you.

**First screen, About and colours** (`App.tsx`, `pages/about.tsx`, `lib/colours.ts`)
- The first screen says what ExFin does and asks only for the main currency, with INR already chosen. About, also open before that, has the promises, a link to the [public page](https://exfinapp.pages.dev), the logo and colours.
- An animation appears when opening takes longer than about half a second. It is one movement from the first file to the finished page, and fades into it.
- On an iPhone the installed app starts with a picture of its own (`startPicture` in `ui/look.ts`), drawn in the size of the screen. The iPhone takes it only when ExFin is added to the Home screen, and keeps it.
- If a file doesn't arrive, `public/look.js` asks for it again once, and then says that ExFin could not load.

**Appearance** (`pages/look.tsx`, `lib/looks.ts`, `lib/wada.ts`, `designs.css`)
- 16 designs: ExFin's own, and 15 after well-known ideas about design. Each has its own colours, shapes, letters, depth and sometimes layout, in light and dark. They are ExFin's own versions; the companies named have nothing to do with them. Letters come from the device, because no fonts are loaded.
- The design's own colours, four sets with a name, or any of the 348 combinations in Sanzo Wada's *A Dictionary of Color Combinations*, with a search. The logo follows, also in the browser's tab. The icon on a home screen can't: phones keep the one from when ExFin was installed.
- `lib/looks.ts` gives each colour a job and makes it darker or lighter until text on it reaches a contrast of at least 4.5. Tests check this for every combination, and three pages and a form in every design.
- The choice follows you to your other devices. The last look is also kept outside the encrypted storage, so that the lock screen has it. `public/look.js` puts it in place before the browser draws anything.

**The search in the menu** (`ui/MenuSearch.tsx`) is below **Add transaction**, and on phones at the top of **More**. It finds pages and what is on them, also by other words such as “fingerprint” for the app lock, then scrolls there and marks it. What can be found is listed in `lib/places.ts`: when you add a card or a button people may look for, add it there.

**The strip below the installed app on Android** (`installFiles` in `vite.config.ts`, `strip` in `lib/designs.ts`)
- Android colours it from the app's install file, not from the page. The build makes an install file for each design in light and dark, and ExFin points to the one in use. The page then ends in exactly that colour (`--strip`), also below a bar that floats.
- **It is not see-through by default.** Chrome can show an installed app behind the strip, but in December 2026 that is an experiment which is off. ExFin is ready for it: it then draws no colour of its own there, keeps its buttons above the swipe handle, and stays readable behind the clock. **Appearance** has the same steps, below **Make the strip see-through**. To try it on your own phone:
  1. In Chrome, open `chrome://flags/#web-app-short-edges-cutout-mode`. If nothing is found there, your Chrome is too old for it.
  2. Choose **Enabled (Standalone also enabled)**. The plain **Enabled** is only for apps that hide the clock.
  3. Restart Chrome twice, then open ExFin. To undo it, choose **Default** there. It counts for all apps installed with Chrome, and Chrome can change or drop it at any time.
- Chrome looks at the install file about once a day, when ExFin is opened, and changes the app later, while the phone charges on Wi-Fi. So of several looks tried, the one in use at that moment counts. To do it at once: open `chrome://webapks` in Chrome, press **Update** below ExFin, open ExFin, and close it completely. The strip changes within a few minutes.
- **Appearance** tells how far it is (`ui/strip.ts`). A page can't read `chrome://webapks`, but it can ask Chrome whether an app with a certain install file is there. So each install file names itself in `related_applications`, and ExFin asks about the one in use. Chrome answers this only for apps that Google has signed, so it can't be tried on an emulator.
- Brave only puts an icon on the Home screen. It keeps the colour of the day when it was added. To change it, remove the icon and add it again.
- With **Same as device**, ExFin names a colour once the phone has stayed light or dark for three days. Until then, and on phones that change with the time of day, the strip is plain white or dark grey.

**Movement** (`ui/moves.ts`, the part *Movement* in `styles.css`): forms, pages, messages and the first screen come and go softly, in a quarter of a second or less, and nothing waits for it. What closes is only shown for a moment longer and takes no taps. After the phone's Back gesture a page doesn't fade, because the phone moves it already. With less movement chosen on the device there is none. `Wait` in `ui/common.tsx` is the ring beside words for anything that can take time.

**The small i** (`More` in `ui/common.tsx`, or `more` on a `Card`): tells more when the mouse is over it, or when it is pressed. What everyone needs to know, and every warning, belongs on the page itself.

**Find** (`ui/Finder.tsx`): Ctrl and K, or Command and K, goes to a page, adds an entry, searches transactions or changes the design.

**Adding a design:** a name in `lib/designs.ts`, its description and colours in `lib/looks.ts`, and its variables and rules in `designs.css`. `STRIP` needs the colour at the bottom of its screen, and `PAGE` its background. The tests then cover it by themselves, and say which colour is wrong. If its bar floats, the buttons in it need the corners of the bar, less its edge and inner space.

**Help** (`pages/help.tsx`, `lib/help.ts`)
- How to do things, and how ExFin is built, in short topics with a search. Published with the app at https://exfin.pages.dev/#/help, also open before ExFin is set up, and works offline.
- Each topic has its own address, such as `#/help/backup`. `tests/help.test.ts` fails when a button or page the help names is renamed, so change the text with the app.

**Accounts** (`pages/accounts.tsx`)
- Ten types: bank, savings, cash, wallet, card, loan, investment, house, vehicle and other. Each has its own currency.
- Optional credit limit (cards), interest rate (savings) and low-balance warning.
- **Correct balance** adds an entry for the difference, which does not count as spending or income.
- Archiving hides an account but still counts it in net worth. Deleting one keeps its transactions.

**Transactions** (`pages/transactions.tsx`, `ui/TxForm.tsx`)
- Eight types: expense, income, refund, transfer, investment (buy, sell, dividend), shared bill, loan and settlement.
- Tags, a split of one amount over several tags or several accounts (`accountSplits`), a note, a link, a receipt, and a status: cleared, pending or reconciled.
- Receipts: take a photo or choose one, or a PDF. Crop and turn a photo before it is saved. ExFin makes it smaller (at most 2,000 pixels; WebP, or JPEG in Safari, which can't make WebP) and leaves out what the camera adds, such as the place and time. A receipt can be shown inside the form.
- Transfers between currencies suggest the amount that arrives, from your exchange rate.
- Tags are suggested from your rules, or from the last transaction with the same description.
- Search by description, note, tag, person, account, group or amount. Filter by type, account, person, dates, status, tag, or untagged.
- Enter several at once, tag or delete many at once, and undo a delete.
- **List or calendar.** The calendar (`ui/HeatCalendar.tsx`, `lib/heat.ts`) shows a month or a year, with each day coloured by spending, income, income less spending, number of transactions, biggest expense, your part of shared bills, what you paid for friends, repeating payments or money invested. Pressing a day lists its transactions; + adds one for that day. Search and filters apply.

**Tags** (`pages/tags.tsx`)
- Each has a symbol: one that fits its name, one you choose from a list or type, or none (`lib/tagicons.ts`). Friends never see it.
- The page also has the categories of your joint groups, which are the same for everyone in the group.
- Nested, such as Food / Groceries. Deleting one moves its sub-tags up and removes it from transactions and rules, along with its budgets.

**Rules** (`pages/rules.tsx`, `lib/rules.ts`)
- Conditions on description (contains, phrase, starts with, equals, wildcard), amount, date, account or type. All of them must match.
- Actions: add tags, change the description, remove words, set the type or status, or make it a transfer.
- Rules run on imported statements, and suggest tags as you type. They can also be applied to past transactions.

### Shared bills and friends

**Splitting** (`ui/SplitEditor.tsx`, `lib/split.ts`)
- Six ways: equally, by amount, percent, shares, adjustment, or item by item. With items, tax and tip are spread in proportion.
- By amount or percent, whatever the typed ones leave is shared by the others (`fillRest`). Typed ones never change by themselves; an emptied box is filled in again.
- Several people can pay one bill, each a different amount, also someone who has no part in it. What people paid and what they owe are independent.
- Your own payment can come from several accounts. Friends see how much you paid, never from which account or that there were several.
- Shared bills can repeat, such as rent.

**People** (`pages/people.tsx`) and **groups** (`pages/shared.tsx`)
- **People** lists what each one owes you, what you owe them, and who is settled up. Adding people, invitations and sharing with a friend's ExFin start there. **Shared** has groups, activities and all shared bills.
- Friends don't need an account. Add a name, and ExFin tracks who owes what, in each currency.
- A new group or activity can take in everyone from another group at once. Later changes to that group don't follow, except for a joint group that takes part as one.
- Groups show each person's balance and the suggested payments that settle everyone.
- **Settle up** fills in the payment for you. Send a reminder or a summary as text.

**Joint groups** (`lib/joint.ts`, `ui/Scope.tsx`, `pages/shared.tsx`)
- A group is simple, as described above, or joint: for a family or a couple. A joint group pays and shares like one more person, alone or in a bill with others.
- Each member has a part, equal or as weights such as 60 and 40. It counts for all the group's bills, earlier ones too.
- **All mine**, **Without group** or **Whole group** on Home, Transactions, Insights, Budgets, Repeating and Investments shows spending in three ways. The choice stays on the device. Warnings, targets and income budgets of your own are always about all that is yours.
- Its page shows each month's spending, your part, who paid, what it went to, and who pays whom, with friends from outside the group too.
- Whoever pays for the group is owed the amount. A setting of the group turns this off.
- **Joint accounts** of the group: what it pays comes out of them, and everyone in it sees the balance. The group's page has transfers in and out, income, and how much each person put in. Your part of the balance is in your net worth. An account of your own can be made a joint one (`pages/accounts.tsx`).
- **Joint budgets** (`lib/categories.ts`, `ui/Budget.tsx`): the group has categories of its own, limits for what it spends, and targets for what it saves or invests, whoever paid. Everyone in it sees the same numbers and can change them. A payment for the group has one category, which ExFin fills in from the last one with the same description. For what you did not tag yourself, the category counts as your tag.
- **Repeating payments of the group** (`ui/Repeat.tsx`): everyone in it sees them, gets reminders, and can change or stop them. ExFin adds each one once, whichever device opens first. Your part is in your forecast and your costs.
- **Investments of the group** (`ui/Holdings.tsx`, `lib/invest.ts`): an investment account of the group with what it holds, for everyone in it to see and change. The group's page shows the gain, and adds up all that the group has and owes. Your part is in your net worth, on Investments and in Retirement.
- **In an activity**, such as a trip with another family, a joint group takes part as one. Bills are split between the families, equally or by the number of people, and the activity shows what one family owes the other. What a family owes its own people is on its own page only. Each family adds itself, from its own ExFin.
- How each payment counts, and why it is built this way: [docs/PLAN-JOINT-GROUPS.md](docs/PLAN-JOINT-GROUPS.md).

**Activities and copies for others** (`pages/shared.tsx`, `lib/trip.ts`, `lib/pdf.ts`, `ui/tripPdf.ts`)
- An activity, such as a trip, a birthday or a course, is a group with dates and a budget for everyone together. It shows what is left, what each day cost, and your own part by tag. Dates and budget are shared with friends like the group's name.
- A copy of any group for people without ExFin: a PDF, or a web page in one file without scripts. Neither holds accounts, tags, notes or receipts. The copy is **not** encrypted.
- PDF pages are pictures, because the letters built into PDF lack ₹ and most scripts. Text can be selected in the web page.

**Sharing with a friend's own ExFin** (`ui/Friends.tsx`, `sync/share.ts`, `data/shared.ts`)
- Invite by email address. You both then see, edit and delete the bills you are both in, and everything in shared groups.
- The last 10 earlier versions, who changed a bill last, deleted bills brought back for 30 days, and a warning when you both changed the amounts.
- Stop sharing or leave a group at any time. See [Sharing bills with friends](#sharing-bills-with-friends).

**Notifications** (`pages/notices.tsx`, `data/note.ts`, `lib/notices.ts`)
- A bell on every page, with the number of new ones. It shows what friends did with shared bills, and each value they changed; reminders; your own changes; and what came with each version of ExFin.
- The list is made on each device from what arrives there, and never sent anywhere. It keeps the last 300.
- **Reminders** (`lib/reminders.ts`): before a repeating payment, on the day and hour you choose; when 80% of a budget is used and when it is passed; when a target is not reached shortly before its time is up.
- **While ExFin is closed** (`sync/push.ts`, `server/push.ts`): turned on under Account or Notifications, on each device. They say only that there is something new, or that there is a reminder.

### Planning

| Feature | What it does | Where |
|---|---|---|
| **Budgets** | Spending limits or income targets, per week, month or year, for one tag (with its sub-tags) or everything, for you or for a joint group. Can carry over what is left or overspent. Shows how much income is not budgeted yet. **Targets** for saving and investing, for everything or one account: what is still to go, how much a month a yearly target needs, and in how many of the last periods it was reached | `pages/budgets.tsx`, `ui/Budget.tsx` |
| **Repeating** | Daily, weekly, every 2 weeks, monthly, every 3 or 6 months, yearly, or any number of days, weeks, months or years, with an optional end. Added automatically, or with **Add** or **Skip**. Calendar view. What it all costs per week, 2 weeks, month, 3 or 6 months, or year, and how much of the current one is paid | `pages/recurring.tsx` |
| **Forecast** | Expected balance for 30 days to 1 year, the lowest point, and which account will run low | `pages/forecast.tsx` |
| **Insights** | By week, month or year: breakdown by tag with drill-down, comparison with the same point last period, biggest changes, 12-month trend, net worth, where assets are. Share of income kept, how long the money would last, top payees, payments that keep coming back | `pages/insights.tsx`, `lib/reports.ts`, `ui/charts.tsx` |
| **Investments** | Holdings with quantity, price and cost; gain or loss; allocation. Yearly return, dividends, what a fall would cost, distance from a chosen mix. Yours, or those of a joint group. You type the prices, all at once if you like | `pages/investments.tsx`, `ui/Holdings.tsx`, `lib/invest.ts` |
| **Retirement** | Projects savings year by year in today's money, with tax, return, inflation and one-off costs. Says if the money runs out | `pages/retirement.tsx` |
| **FIRE**, a part of Retirement | What to save each month to stop working at a chosen age, from your pay. Plays the plan through 1,000 possible futures with good and bad years; counts inflation, raises, costs, tax, pension, big expenses and an emergency fund. An example of how to spread the savings, now and later | `pages/fire.tsx`, `lib/fire.ts` |
| **GST** | Off until turned on in Settings. Rate, invoice and GST number on incomes, expenses and refunds; totals for a month, quarter or April to March; CSV. Records only: it files nothing | `pages/gst.tsx`, `lib/gst.ts` |
| **Tax** | Gathers everything with the tag Tax (or Taxes, or Income tax) and the tags inside it, by tax year: income, payments and investments, with totals by tag, and CSV. The year begins when it usually does for your main currency, or on a day you choose. It works out no tax | `pages/tax.tsx`, `lib/tax.ts` |

The other calculations are in `lib/planning.ts`. None of this is financial or tax advice, and the pages say so.

### Data, backup and safety

**Import and export** (`pages/import.tsx`, `lib/importers.ts`)
- Reads CSV, OFX, QFX and QIF. Finds the columns and date order itself, and asks when the file doesn't make it clear.
- Shows a preview, skips rows already imported, can turn categories into tags (into a joint account: into the group's categories), and can be undone.
- Exports all transactions as CSV. That file is **not** encrypted.

**Backup** (`pages/backup.tsx`, `backup/`)
- To your own Google Drive, to a folder on your computer, through the Share button, or to a file. Always encrypted.
- Connect Google Drive once: every device signed in to your account uses the same connection and schedule.
- Automatic daily, weekly or monthly backups to Drive and to the folder while ExFin is open. The newest seven are kept.
- A restore shows what is inside first, leaves out damaged records, and can be undone once.

**Security** (`pages/security.tsx`, `ui/Lock.tsx`, `ui/Words.tsx`, `data/vault.ts`)
- 12 recovery words. ExFin asks for three of them to check that you wrote them down.
- App lock with a passphrase of at least 8 characters, and fingerprint or face where the browser supports it. The lock at the top of each page locks all open tabs at once (`data/lock.ts`). On Android, Back on the lock page closes the app.
- Locks by itself after 1, 5 or 30 minutes without a touch, key or scroll, in front of you or in the background. Or as soon as you leave ExFin, and then also after 1 minute without use. Refreshing the page does not lock it. If you forget the passphrase, the words let you choose a new one.

**Account** (`pages/account.tsx`, `sync/`)
- Optional Google sign-in keeps your devices in step.
- Sync status, a list of your devices with **Sign out** for each, **I lost a device**, and **Delete account**.

**Settings** (`pages/settings.tsx`)
- Main currency and exchange rates, commas in amounts (1,00,00,000 or 10,000,000, also while typing), week start, month start (such as your payday), alert levels, light or dark, colours, install, and erase this device.
- **Basic or everything** (`lib/features.ts`): Basic leaves forecast, investments, retirement and rules out of the menu, and investments out of the form. Nothing is deleted.
- **Internet and sync** (`data/network.ts`), for each device: by itself, only on request, or offline. Offline, requests to ExFin's server and Google Drive are refused before they leave the device. Changes wait and are sent later. Two exceptions need a press from you: signing in, and ending ExFin's access at Google.
- **Version** (`ui/update.ts`): the version in use, and looking for a newer one. A new version is loaded completely first and starts when you agree. In Safari it can also start by itself when ExFin opens. The data is not part of it.

**Works like an app**
- Installs on Android, iPhone and desktop, works offline, and says when a new version is ready.
- In the installed app on Android, Back on Home closes ExFin (`homeCloses` in `ui/history.ts`): on coming to Home, the pages seen before are left out of the way back.
- The phone's Back button closes an open form. If you have entered something, ExFin asks before it discards it. Forms stay above the keyboard. On a phone they open without it, and so does the lock screen: it comes when you tap a box.
- A button that is held a little longer is still a press. Browsers answer it with a menu for websites instead (`ui/taps.ts` for Android, `-webkit-touch-callout` in `styles.css` for iPhones). Links to other websites keep that menu.
- Charts have text labels, and line and column charts can be read as a table. Colours follow the device's light or dark setting.
- If a page crashes, you can still save a backup.

Not included: bank connections, alerts by email, live share prices and live exchange rates. Each needs a paid data service or a larger server.

## Design

### Decisions

| Decision | Why | What it costs |
|---|---|---|
| **One web app (PWA)**, no app stores | One codebase for Android, iPhone and desktop | Whoever controls the website could change the code. Background work is limited |
| **Data lives on the device** | Works offline, opens quickly, no account needed | Without sign-in or backups, losing the device loses the data |
| **The server cannot read anything** | If the server is hacked, the data is still locked | No password reset: without the words, nobody can help. No search or reports on the server |
| **Google sign-in and unlocking are separate** | A stolen Google login opens no data | A new device needs the 12 words too |
| **12 words instead of a password** | 128 random bits cannot be guessed, unlike a chosen password | People have to write them down |
| **Only built-in browser encryption** | No encryption library to trust or update | Limited to what all browsers offer: AES-GCM, HKDF, PBKDF2, ECDH P-256 |
| **Everything decrypted into memory at start** | Screens stay simple and fast, and 10,000 transactions open and save quickly | Memory use grows with the data. Encryption happens on every save |
| **The server only numbers the versions** | It can stay small, and needs no knowledge of the data | Conflicts are settled on the devices |
| **Three packages reach the user** | Less code from others to trust | More of our own code to maintain |

The feature list, with notes: [features and architecture](docs/FEATURES-AND-ARCHITECTURE.md).

### The whole system

```mermaid
flowchart TD
  subgraph Device[Your device]
    S[Screens: pages, ui] -->|change| D[All data in memory: data/store]
    D -->|encrypt, then save| DB[(Encrypted database)]
    DB -->|decrypt once, at start| D
    D --> C[Calculations: lib]
    C --> S
    Y[Sync: sync/engine] <-->|encrypted records| DB
  end
  Y <-->|encrypted records| SRV[ExFin server: Cloudflare Pages + D1]
  SRV <-->|encrypted records| O[Your other devices and friends]
  D -->|encrypted backup| G[Your Google Drive, or a file]
  SRV -.->|who are you?| GO[Google sign-in]
```

| Part | Built with |
|---|---|
| App | React 19, TypeScript, Vite 8. React, React DOM and Dexie are the only packages that reach the user |
| Storage on the device | IndexedDB through Dexie |
| Server | One Cloudflare Pages Function in TypeScript, without packages. Database: D1 (SQLite) |
| Tests | Vitest, Playwright, axe |

### Folders

```text
index.html            Page shell
src/
  main.tsx            Start-up; takes the Google Drive sign-in reply out of the address first
  Root.tsx            Opens the encrypted storage, lock screen, locks again after time away
  App.tsx             Navigation, first screen, automatic backup, update notice
  screens.ts          All other screens and the forms, which the build puts in a second file
  styles.css          All styling, light and dark
  crypto/             All encryption. Imports nothing from the rest of the app
    box.ts            Keys, encrypt, decrypt, key pairs
    words.ts          The 12 recovery words (standard list in wordlist.ts)
  data/               The only code that reads or saves data
    tables.ts         The tables of a backup, and their order
    vault.ts          The encrypted database, and what can unlock its key
    lock.ts           Locking at once, in all open tabs
    store.ts          Data in memory, saving changes, keeping open tabs in step
    actions.ts        Changes that touch several records: repeating entries, tags, receipts
    check.ts          Checks on every restored record
    first.ts          What was chosen on the first page, until Start is pressed
    network.ts        When this device may use the internet
    outbox.ts         What has to be sent, and settling conflicts between devices
    track.ts          Notes what friends have to hear about, whichever screen changed it
    shared.ts         Bills shared with friends: keys, sending, merging, earlier versions
    migrate.ts        Moves data from version 1.0, which was not encrypted
  backup/
    format.ts         The form of a backup file
    file.ts           Making and opening backups, restore, undo
    drive.ts          Google sign-in for Drive, upload, list, rotate. The connection is shared by all your devices
    folder.ts         Backups in a folder on this device
    google.ts         Ends ExFin's access at Google
  sync/               Login and sync. Sees only encrypted data
    api.ts            Requests to the server
    engine.ts         When to send and fetch
    account.ts        Creating, joining and leaving an account
    share.ts          Invitations, exchanging bills with friends, new keys when someone leaves
    newkey.ts         A new account key after losing a device
    push.ts           Notifications on this device
  lib/                Calculations only
    types.ts          Shape of every record
    ledger.ts         Balances, debts, net worth
    split.ts          Splitting a bill; suggested payments
    sharing.ts        Which part of a bill is shared, with whom, and how two changes are merged
    planning.ts       Budgets, forecast, insights, retirement, alerts
    joint.ts categories.ts   Joint groups: whose spending it is, their accounts, investments and repeating payments, and their categories beside your tags
    money.ts dates.ts Currencies, amounts, calendar periods
    reports.ts fire.ts invest.ts gst.ts tax.ts   The figures behind Insights, FIRE, Investments, GST and Tax
    tagicons.ts       Symbols of tags
    features.ts       What the basic view leaves out
    trip.ts pdf.ts    An activity as a report and web page; writing a PDF file
    colours.ts wada.ts   The sets of colours with a name; the whole book
    designs.ts looks.ts  The designs, and which colour goes where
    photo.ts          Cropping, turning and shrinking a receipt: the sums
    rules.ts          Matching and applying rules
    importers.ts      Bank statement formats, CSV export
  pages/              One file per screen
  ui/                 Shared parts: forms, split editor, charts, dialogs, Back button, lock and crash screens
server/               The server
  app.ts              Google sign-in, devices, encrypted records
  access.ts           Who may use the server: asking, approving, rejecting
  admin.ts            The admin page: figures, maintenance, pausing or removing an account
  limit.ts            Holds back too many requests
  sharing.ts          Invitations, connections and shared bills
  push.ts             Wakes a friend's devices when a shared bill changed
  common.ts           Parts both use
  node.ts start.ts    The same server without Cloudflare, for hosting ExFin yourself
mcp/                  Lets an AI app on your computer read a backup
  main.ts             Starting, setup, check, forget
  open.ts             Finds and opens the newest backup
  tools.ts            What can be asked, and what is never given out
  keep.ts             Keeps the key, in the Keychain on a Mac
functions/api/        Connects server/ to Cloudflare Pages
migrations/           The server's database tables
public/               Icons, app manifest, the look before the first picture (look.js), security rules (_headers)
tests/                Unit tests, and the README for all tests
e2e/                  Whole-app tests in real browsers
docs/                 Plan, review, design decisions
LICENSE               MIT
CHANGELOG.md          What changed, newest first
vite.config.ts        Build; also generates the offline service worker
wake/                 The clock for reminders: a small Cloudflare Worker
wrangler.toml         Cloudflare Pages settings
Dockerfile, compose.yaml, .env.example, vite.server.config.ts   Hosting ExFin yourself
vite.mcp.config.ts    Builds the program for AI apps
```

A test enforces three rules: only `data/` touches the database, `lib/` and `crypto/` import no screens or storage, and only `crypto/` uses the browser's encryption functions.

## Implementation

### From start to screen

1. `public/look.js` sets the design and colours of the last time, before anything is drawn. Then `main.tsx` removes a Google Drive token or one-time code from the address, if there is one, before anything is shown.
2. `Root.tsx` opens the vault. With app lock on, the lock screen comes first. Data from version 1.0 is moved if it is still there.
3. `data/store.ts` decrypts all records into memory. Receipts stay encrypted on disk until opened.
4. `App.tsx` shows the page named in the address (`#/page/id?filters`). It then adds repeating entries that are due, starts sync, and checks whether a backup is due. Those of a joint group that others can add too wait for the sync (`exchange` in `sync/engine.ts`).

If opening takes more than 5 seconds, ExFin shows **Still opening** and says what helps: closing other ExFin tabs, or the browser.

### Records

| Record | Holds |
|---|---|
| `accounts` | Name, type, currency, starting balance, limits, and the joint group it belongs to |
| `transactions` | Type, date, amount, currency, accounts, tags, status, note, link, receipt, and for shared bills who paid and who owes |
| `people`, `groups` | Friends and the groups they are in. For a joint group also each member's part, whether it keeps debts, its categories and its budgets. For an activity its dates, its budget, and which joint groups take part as one |
| `tags`, `budgets`, `rules` | Tag tree and symbols, limits and targets, conditions and actions |
| `recurring` | A transaction to copy, how often, and how far it has been added. One of a joint group is shared like a bill |
| `holdings` | Investment account, symbol, quantity, price, cost. Those in an account of a joint group are shared like a bill |
| `attachments` | Receipt name and type. The file is stored apart |
| `settings` | Currency, rates, calendar, alerts, theme, design, colours, basic or everything, retirement plan |

These eleven go into backups and to your other devices. The rest do not go into backups:

| Record | Holds | Goes to your other devices |
|---|---|---|
| `links` | Friends you are connected to, and open invitations | Yes |
| `spaces` | The keys of what you share | Yes |
| `self` | Your own pairs of keys | Yes |
| `gone` | Deleted shared bills on their way out | Yes |
| `mirror` | The latest version of each shared bill | No |
| `device` | The Google connection, backup times, sign-in state | No |

- **Amounts are whole numbers** in the currency's smallest unit (₹12.50 is `1250`), so rounding never loses money.
- **A shared bill** is a transaction with `payers` (who paid what) and `shares` (who owes what). You are always `me`.
- **IDs** are random, except for repeating entries, whose ID comes from the series and date. Two open tabs, or two people in a joint group, therefore cannot add the same one twice.

The exact shape of each record is in `lib/types.ts`, `lib/sharing.ts` and `data/store.ts`.

### Storage on the device

One IndexedDB database, `exfin-vault`:

| Table | Holds |
|---|---|
| `rows` | One encrypted record each, under a scrambled name, with a change number and whether it still has to be sent |
| `files` | Encrypted receipts, and the copy that undoes a restore |
| `meta` | The locked account key, the change counter, how far sync has got |

Records are padded to steps of 128 bytes. Reading the database shows only how many records there are, roughly how big they are, and the order they were saved in. A deleted record leaves an encrypted note, so that other devices hear of it.

### Saving a change

Call `change(w => …)` from `data/store.ts`. Everything inside is saved together or not at all.

1. Wait for the browser lock `exfin-vault`, so that only one tab saves at a time, and read what other tabs have changed.
2. Run the function on the copy in memory. It must not wait for anything, and `change` refuses one that does.
3. Note what friends have to be told (`data/track.ts`).
4. Encrypt. This happens **before** the database transaction opens, because a transaction ends while it waits.
5. Write everything in one transaction, update the screens, and tell other tabs.

A tab in the background does not react until you return to it. Phones can pause a background tab at any moment, and one paused while holding the lock would stop every other tab from saving.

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
- The separate keys are made from the account key with HKDF-SHA-256. Names are scrambled with HMAC-SHA-256.
- The passphrase is slowed down with PBKDF2-SHA-256, 600,000 rounds. Fingerprint and face use a secret from the device's reader (WebAuthn PRF). Android gives one only for a passkey, so there ExFin saves one in the phone's password manager. The passkey alone opens nothing: the locked key is only on that phone.
- With app lock off, the key that unlocks the account key is stored in the browser in a form scripts can use but not read out. Turning on app lock deletes it.
- With app lock on, a refresh keeps ExFin open: the service worker holds the account key, encrypted, for at most 10 seconds and in memory only, and gives it once to the same tab. The key to that is in the browser's storage, in a form scripts can use but not read out. Neither opens ExFin without the other, so nothing written to the device opens it. When the browser has no service worker, or the page takes longer, ExFin asks for the passphrase.
- The 12 words are 128 random bits in the standard BIP-39 form. The last word includes a check, so most typing mistakes are noticed.

### Calculation rules

- Only **your share** of a shared bill counts as spending. What you paid for others is owed to you.
- **A joint group** stands in a bill under its own ID, among those who paid or share it. Your part of its share counts as your spending. Parts are weights, always divided in the same order, so everyone's device rounds the same way.
- A bill split by name inside a joint group is the group's spending too. A bill for one person alone is that person's, whoever paid.
- **A joint account** belongs to the group. What goes out of it, the group paid (`jointly` in `lib/joint.ts`, through which every change passes). Of its balance, and of an income into it, your part counts as yours. Money put in or taken out is a transfer, so it is neither spending nor a debt.
- A joint group owes and is owed like a person. What members owe each other and the group is combined; what it owes friends from outside is kept apart, because they don't know the group's members.
- **In an activity that a joint group takes part in as one**, everything its people paid and owe counts for the group (`groupNets` in `lib/ledger.ts`). The difference between each of them and the group is a debt inside the group, and settled there. So both the activity and the group add up to zero by themselves.
- Transfers, loans and settlements are never spending or income. Refunds reduce spending. Dividends are income; buying and selling investments is neither.
- Splits always add up to the exact total; leftover pennies go to the largest remainders.
- Debts within a group are combined: whoever owes most pays whoever is owed most, until everyone is even. Ties go by ID, so everyone sees the same plan.
- **A budget of a joint group** counts all that the group spends in one of its categories, whoever paid. It keeps its own currency and the day its month begins, so everyone sees the same. Only amounts in other currencies use each person's own rates. What the group saves is what its accounts gain, because money its members put in is no income.
- **A category of a joint group** counts as your tag for what you did not tag yourself: as your own tag of the same name, if you have exactly one or one at the top level. The whole group is always counted by its categories, never by anyone's tags.
- With several tags on a transaction, budgets match any of them; reports use the first.
- **Repeating costs** are spread evenly: a yearly bill of 120 is 10 a month. A year counts as 12 months, 52 weeks or 365 days. Of a shared bill, only your own part counts.
- **Saved** is income less spending, so moving money between your accounts changes nothing. For one account it is what you put in, less what you take out.
- **Invested** is what you move to investment accounts, less what you take out. For an investment account that never gets a transfer, what you buy less what you sell counts instead. So the same money isn't counted twice. Changes in price don't count.
- What you invest is also saved. "Left to budget" takes off the larger of the two targets, not both.
- A budget for a sub-tag is not counted again when its parent tag also has one.
- The forecast starts from everyday accounts and cards. It adds future and repeating entries, what is left in each budget spread over its days, and savings interest. Repeating entries that a budget covers are not counted twice.
- An account with holdings is worth what they are worth. If a joint group has the account, all of that is the group's, and your part of it is yours.
- What a joint group buys as an investment it still has. So it lowers neither what the group saved nor what you saved.
- Monthly entries on the 31st use the last day of shorter months, and go back to the 31st afterwards.
- Amounts in a currency with no exchange rate are left out of totals, and the app says so.

### Login and sync

Signing in and unlocking are separate. **Google shows who you are; the 12 words unlock the data.** A Google login alone, even a stolen one, gets no data: the server also asks the device for proof that it holds the account key.

- **First device:** sign in, save the words, and an encrypted copy goes to the account.
- **Another device:** sign in, type the 12 words. If it already has data, choose to add that to the account or delete it.
- **Same device again:** Google only, because it still has the key.

```mermaid
sequenceDiagram
  participant A as Phone
  participant S as Server
  participant B as Laptop
  A->>A: Save a change, encrypted
  A->>S: Encrypted record, based on version 4
  S->>S: Version 4 is the latest, so this becomes 5
  S-->>A: Accepted as version 5
  B->>S: Anything after version 4?
  S-->>B: Encrypted record, version 5
  B->>B: Decrypt, check, keep the later change
```

- Changes are sent about a second after you make them. Each device looks for new ones when it opens, when it comes back to the front or online, and every minute while someone uses it. On **Shared** and **Notifications**, and while an invitation is open, it is every 15 seconds. For 15 minutes after an invitation is made or accepted, every 10 (`timeToAsk`). A window that is only left open asks every 5 minutes, and at once when someone is back.
- The server accepts a change only if it was based on the latest version. Otherwise the device gets that version back and decides.
- If two devices change the same record, the later change wins. The times are inside the encrypted records, so the server cannot see or use them.
- A record that is altered, swapped, rolled back or invented by the server is refused, and the device puts its own version back. A brand-new device cannot tell whether the server gives it an old copy.
- If the server is restored from an old copy, devices notice and send what it lost.
- Receipts are fetched the first time they are opened on another device.
- The Google Drive connection is a record like any other, so a new device has it as soon as it has your data.

**If you lose a device,** open **Account > I lost a device** on one you still have. Turn app lock off first, and have paper ready.

1. ExFin asks for a Google sign-in from the last few minutes, then shows 12 new recovery words.
2. Everything on this device is encrypted again with a new account key. The server deletes its old copy, signs out all other devices and receives the new one. If this is cut off, the next sync finishes it. Keep the page open until it says Up to date: until then, the newest copy is only on this device.
3. On each device you still have, sign in and enter the new words. Changes made there in the meantime are kept.
4. Every group and friend you share bills with gets a new key too. Friends do nothing.

This cannot erase the lost device. What is on it is protected only by app lock and the device's own lock. Earlier backups still open with the earlier words: if someone may have those, make a new backup and delete the old ones.

### Sharing bills with friends

1. You both need to be signed in. Open **People > the person > Invite**, type the email they use with Google, and send them the link yourself, for example by WhatsApp. ExFin sends no email.
2. They open the link and sign in with that address. The link works once, for that address only, for 7 days.
3. From then on you both have the bills you are both in, and everything in groups you share, earlier ones too. Either of you can edit or delete them. On an iPhone with ExFin installed, paste the link under **People > Enter an invitation**.

| Friends see | Only you see |
|---|---|
| Type, date, description, amount, currency, who paid, who owes, how it was split | Your accounts and how you split the money over them, tags and their symbols, status, note, link and receipt |
| The group's name and members; for a joint group also everyone's part; in an activity, which joint group takes part as one, and who is in it | Everything that is not shared |
| For members of a joint group: its joint accounts, with their balance and all that goes through them, its investments, its categories, its budgets and its repeating payments | Which account of yours the money came from or went to |

- **Both change a bill at once:** changes to different parts are both kept. If both changed the money, the one saved first stands, and the other person sees it on Home with a **Use mine** button.
- **A friend adds a bill you paid:** Home asks which account it was. It also asks when a friend changes what you paid and you had used several accounts; until you answer, the new amount is spread over them as before.
- **A friend changes a bill you had reconciled:** Home tells you.
- **Mistakes:** open a bill to see who changed it last and restore any of its last 10 versions. **Shared > Deleted shared bills** brings one back for 30 days.
- **People without ExFin** can still be in a shared group, by name.
- **A joint group:** its members see every bill it pays or shares, also those with friends of yours in them. Such a friend sees that one bill, with the group as one name and one amount, and none of its accounts, investments, categories, budgets or repeating payments.
- **A joint account:** both can change it, and different changes are both kept. If one deletes it while the other uses it, it comes back. Home asks which account it was when someone entered a payment of the group without one.
- **Joint categories and budgets:** everyone in the group can change them, and different changes are all kept. If two change the same budget, the one saved first stands. The others are told about it under **Notifications**.
- **Repeating payments of a joint group:** both can change one, and different changes are both kept. If one stops it while the other changes it, it stays. Each payment is added once, by whichever device is online first.
- **Investments of a joint group:** both can change a holding, and different changes are both kept. Quantity and cost belong together, so of two changes to those the one saved first stands. Of two new prices, the later day counts. A new price is not listed under **Notifications**, everything else is. If one deletes a holding while the other buys more of it, it stays.
- **A joint group in an activity:** two families can join at the same moment. If someone comes into the group, or leaves it, the activity follows on the device where that was changed. Whoever already has bills in the activity stays in it, so that a settled trip stays settled. When a group no longer takes part as one, its people stay by themselves.
- **A friend with an older version of ExFin** sees a joint group as if it were a person. Nothing is lost: after the update ExFin reads everything shared once more.
- **Stop sharing, or leave a group:** both sides keep their copies, which no longer follow each other. A friend who stops cannot be made to forget what they have seen.
- **If you had both typed in the same bills before connecting,** they count twice. Delete one of each.
- **Restoring a backup** never undoes what friends changed since.

**How it is protected**

- **Keys:** each group, and each set of people who share bills, is a *space* with its own random key. Every person also has a pair of keys, one public and one private (ECDH on the P-256 curve). A space's key is sent to each member in a box only that member can open.
- **The link:** its secret part comes after `#`, which browsers never send to a server, and the app removes it from the address at once. Public keys are locked with a key that came with the link or the space, so the server cannot swap in its own.
- **Who changed what:** each version carries its author inside the encryption, and the server adds who really sent it. If the two differ, it is refused.
- **When someone leaves or is removed:** the first of the others to sync makes a new key for those who remain. The server then refuses anything locked with the old one.
- **Friends' data is not trusted:** every field is checked before it is used, and only fields ExFin knows are kept.

### Notifications

1. The browser gives the device an address at the company that made it (Google, Apple, Mozilla or Microsoft). `sync/push.ts` sends that address to the server, and again at each start, because browsers change it now and then.
2. A friend's device sends a change and says whether it is news. Bills that are only sent again, for example after the server lost them, are not.
3. After answering, the server sends an empty message to the devices of the others in that space (`tell` in `server/push.ts`). It is signed with a key pair the server makes the first time someone needs it.
4. The service worker (`vite.config.ts`) shows a fixed sentence. If the window is in sight, it fetches the change too. Only while someone is using it is the notification left out, and ExFin says it on the page.

The addresses and the private half of the pair are encrypted with a key made from `AUTH_SECRET`, so a stolen database can't be used to find or wake anyone's devices. The server sends only to the known services of browsers, whatever address a device claims to have.

**Reminders at a certain time.** The server can't read what is due, so the device works that out (`wakes` in `lib/reminders.ts`) and sends only the moments, 40 at most. Cloudflare Pages can't start anything by itself, so a small Worker (`wake/`) asks `POST /api/wake` every 15 minutes; it has no access to the database and knows no secret. The server then sends the same empty message. The device keeps its moments beside the app's files, and so knows that this one is a reminder. When you host ExFin yourself, the server has its own clock.

### The server

One function answers everything under `/api`. The app itself is plain files. ExFin's code logs only which kind of request failed, never what was in it.

| Table | Holds |
|---|---|
| `users` | Whether the person was approved and, only while they wait for that, their encrypted Google address. Scrambled Google ID, the account key locked with the words, a hash that proves a device has the key, and how many records there are |
| `sessions` | Signed-in devices: hash of the cookie, encrypted device name, scrambled email address, when last used |
| `logins` | Sign-in history of the last 180 days: encrypted device name, when, whether the device had the key, how it ended |
| `state` | Maintenance message, whether new accounts are allowed and have to be approved, and the pair of keys that signs notifications |
| `push` | Devices that want notifications: their encrypted address, whether they had one since ExFin was last open there, the times of their next reminders, and whether the next notification is about an account |
| `records` | Encrypted records |
| `files` | Which parts of each receipt there are, and their size. The encrypted receipts themselves are in R2 file storage (bucket `exfin-files`, never public), or here if the server has none |
| `invites` | Open invitations: scrambled address of the friend, encrypted contents, end date |
| `links` | Pairs of people who share bills, and their encrypted public keys |
| `spaces`, `members`, `shared` | Who is in which space, their encrypted keys, and the encrypted bills |

Someone holding a copy can count records, see their rough size, when devices were active and which accounts share with each other. They cannot read names, amounts, emails or keys. Google IDs and emails are scrambled with HMAC and `AUTH_SECRET`, which is not in the database.

| Requests (after `/api`) | For |
|---|---|
| `GET /auth/google`, `GET /auth/callback`, `POST /auth/signout` | Google sign-in and sign-out |
| `GET /me` | Whether login is set up, who is signed in, and the maintenance message |
| `GET`, `POST`, `DELETE /account`; `POST /account/join`, `POST /account/key`, `PUT /account/lock` | Set up, join, change the key or words, delete |
| `GET`, `DELETE /devices`; `GET /logins` | List devices, sign one out; sign-in history |
| `GET`, `PUT /admin`; `PUT /admin/account`; `POST /admin/access`, `POST /admin/remove` | The admin page |
| `POST /sync`; `GET`, `PUT`, `DELETE /file` | Records and receipts |
| `GET`, `POST`, `DELETE /invites`; `POST /invites/accept`; `DELETE /links` | Connecting with a friend, and stopping |
| `POST /spaces`; `POST`, `DELETE /spaces/members`; `POST /spaces/key`; `POST /pubs` | Who shares what, and their keys |
| `POST /spaces/push`, `POST /shared` | Send and fetch shared bills |
| `GET`, `PUT`, `DELETE /push`; `PUT /push/wakes`; `POST /push/why` | Turn notifications on and off for a device; when to wake it; what a notification was about |
| `POST /wake` | Asked by a clock: sends the reminders that are due. Anyone may ask, and each is sent once |

**Checks on every request**
- Sign-in uses Google's authorization code flow with PKCE, a state and a nonce. It asks only for your ID and email.
- The session cookie cannot be read by scripts, and only its hash is stored. A device that has not been used for 90 days is signed out.
- Requests that change something must come from ExFin's own address and carry its own header.
- Anything touching data needs a device that has proved it holds the account key. Anything touching a space needs a current member.
- Deleting the account or changing its key needs a sign-in from the last 10 minutes.

**Limits**

| What | Limit |
|---|---|
| Accounts on this server | 100 (`MAX_USERS`) |
| Records, and receipts, per account | 100,000 records, about 225 MB of receipts |
| People you can connect to | 200 |
| Requests | 600 a minute per account, 1,500 per internet address, and 30 for signing in |
| Open invitations | 20, each for 7 days |
| Spaces per person, and from any one friend | 500, and 100 |
| People in a space who use ExFin | 20 |
| Shared bills in a space | 50,000 |

Request counts are kept in memory for a minute and never stored (`server/limit.ts`). Cloudflare runs several copies of the server at once, so they are rough. They stop a faulty or greedy program. Large attacks are Cloudflare's job: its free plan includes protection against them, and the app's own files cost nothing to serve. If the free plan's 100,000 requests a day are used up, syncing stops until midnight UTC. ExFin goes on working on every device.

**The admin page** (`pages/admin.tsx`, `server/admin.ts`) is for whoever runs the server: open it from **Account > Manage the server**. The variable `ADMIN_EMAILS` says who that is. Google must have confirmed the address, and the device must hold the account's key. It shows:
- **Asking for an account**: who asks, with **Approve** and **Reject** (`server/access.ts`, see below);
- how many accounts, devices, records and megabytes there are, and days of last use. No names, addresses, amounts or exact times, because the server doesn't know the first three;
- **Close the server**, for maintenance. Everyone else gets your message when they sync or sign in. Changes wait on their devices. Google Drive backups go on;
- whether new people can create accounts, and whether they have to be approved first;
- **Pause** for one account. People find their account number on their Account page. Nothing is deleted;
- **Remove** for a paused account. It deletes everything the server has of it and can't be undone. What is on the person's devices stays.

**Asking for an account.** ExFin needs no permission to work on a device. Signing in with Google for the first time asks for an account on the server:
1. The server notes the request, with the Google address encrypted by a key made from `AUTH_SECRET`. It wakes the devices of those in `ADMIN_EMAILS` that have notifications on. ExFin also shows them a line at the top of each page.
2. Until the answer, the person can only hear it or take the request back. They see a page that says so, and go on offline (`pages/access.tsx`, `sync/access.ts`).
3. The answer deletes the address and wakes the person's devices. Approved: they turn the account on, and everything on the device goes online. Rejected: they stay offline, until the administrator approves them after all.

**Invited by the administrator.** Whoever is invited by someone in `ADMIN_EMAILS` is let in at once, without asking: the invitation is the approval. It counts for the address it was made for, once Google has confirmed it, while the invitation is open (7 days, not used or cancelled). It also lets in someone who is waiting already or was rejected before. Invitations from anyone else change nothing: a new person still has to be approved. **Let new people create accounts** has to be on for both.

Push messages are empty, so the device asks `POST /push/why` what one was about. Whoever had an account before this was built stays in. Nobody has to ask where `ADMIN_EMAILS` is not set, because nobody could answer.

Cloudflare's free plan allows 500 MB for the whole database and 10 GB of R2 file storage. Receipts go to file storage, so the database holds little more than records. Receipts saved before 16 December are moved there the first time a device fetches them.

### Backup file

`EXFIN2`, then a short header, then compressed (gzip) and encrypted data. The header carries the account key locked with the recovery words, so **the file and the 12 words are enough** on any device. On the device that made it, a backup opens without the words. Changing any byte makes it fail to open.

Files from version 1.0 (`EXFIN1`, plain or with a passphrase) can still be restored. Plain ones show a warning first.

A restore checks every record, leaves out damaged ones and tells you how many, then replaces everything in one step. If it fails, your data stays as it was. A file that unpacks to something unreasonably large is refused.

Drive backups go to a hidden folder only ExFin can reach. Older ones are deleted only after the new one has arrived complete.

### Moving from version 1.0

This happens by itself the first time the new version opens. ExFin encrypts a copy, reads it back, compares every record and receipt, and only then deletes the old readable copy. If anything differs, the old data stays and ExFin says so. The old backup passphrase is not carried over: new backups use the 12 words.

### Offline use and updates

The app comes in three files. `libraries` has React and Dexie, which rarely change: a new version of ExFin takes this file over from the version before, so an update loads about half as much (`vite.config.ts`). `index` has what the first screen needs, and `screens` (`src/screens.ts`) has everything else. `ui/screens.ts` starts loading `screens` as soon as ExFin opens, all at once, so changing screens never waits and an update can't take away a screen that an open page still needs. Import a page or form only from `screens.ts` or another screen: one import of it in `App.tsx`, other than a type, moves it back into the first file.

The build creates `sw.js`, which saves every app file on first visit. ExFin then opens without a connection. A new version waits until the person taps **Update**. The files of the version before stay until the update after that: a page of the old version that is just opening still finds them. **What's new** shows its notes first. They come from `CHANGELOG.md` as the file `notes.json`, which is saved together with the version, so they can be read offline (`updateNotes` in `ui/update.ts`). None of this needs an account. ExFin looks for one when it opens and each time it comes back to the front. An iPhone can switch to a new version by itself before ExFin's page has started. So ExFin also compares the file it is running with the one saved for next time, and shows **Update** if they differ. Chrome is told where the saved page is, and opens it without waiting for `sw.js` (`addRoutes`). Safari has a fault: when memory runs low, it stops `sw.js` in the middle of an answer, and the page stays blank. So Safari is told to ask the server for the page at the same time, and to take the first answer. Without a connection, that is the one of `sw.js`. After a release it can be the page of the new version. ExFin notices that and saves the new version at once, without asking. After signing in with Google, the server marks the address with `?from=google` and answers it itself, for older browsers. If a browser has thrown the saved files away, `sw.js` gets them again.

### Browser security rules

`public/_headers` sets them, and the local preview uses the same content policy.

- Scripts only from ExFin's own address, and no script addresses built from text (Trusted Types).
- Connections only to ExFin itself and the Google Drive paths it needs.
- No embedding in other sites, no plug-ins, HTTPS only, and no camera, microphone or location.

### Adding a feature

1. Put the calculation in `lib/`, with a unit test.
2. Save through `change` in `data/store.ts`. Encryption, sync and keeping other tabs in step are then taken care of.
3. Add the screen in `pages/`, list it in `screens.ts`, and add its route and menu entry in `App.tsx`.
4. A new kind of record also goes into `lib/types.ts`, `TABLES` in `data/store.ts`, and `data/check.ts`, or restores will leave it out.
5. Describe what you add with a comment in the style of Doxygen: `/** What it does. @param ... @returns ... */`, with an `@module` comment at the top of a new file. `npm run docs:check` fails if something exported has none.
6. If friends should see a new field of a bill, add it in `lib/sharing.ts`: what is sent, how it is merged, and how it is checked. Anything not listed there stays private.

## Run it on this computer

You need [Node.js](https://nodejs.org) 22.13 or later. On a computer that doesn't have the project yet, copy it first. The repository is private, so you have to be signed in to GitHub with an account that has access:

```bash
gh repo clone jomkuriakose/exfin
```

Then, in the project's folder:

```bash
npm install
```

```bash
npm run dev
```

Open http://localhost:5199. To try the real build, including offline use, run `npm run build` and then `npm run preview`, which opens at http://localhost:5198.

### Tests

```bash
npm run check
```

This runs formatting, type checks and the 413 unit tests in a few seconds. Run it before every commit. `npm run test:e2e` uses the whole app in real browsers, and takes about 20 minutes. GitHub runs all of them on every push too.

On 30 December 2026 all 413 unit tests and 721 browser tests passed, including in Safari's engine. So did 165 in real Chrome on an Android 16 emulator, and 168 in real Safari on an iPhone simulator. A first real Google sign-in and a first real Google Drive backup on the published site worked on 14 December. Syncing two devices and sharing bills there, and real phones, have not been tested.

**[README for the tests](tests/README.md)**: all commands, what each file covers, full results, what is not tested, and how to add a test.

To try login and sharing by hand without any setup, use `npm run local`. It runs ExFin with its server at http://localhost:5197, with a stand-in for Google. Type any address to be that person; use a private window to be a friend.

## Put it on your phone

**ExFin is published at https://exfin.pages.dev** (first on 14 December 2026, version 1.1.0 on 23 December). R2 is not turned on there, so it was published from a copy without the `[[r2_buckets]]` part of `wrangler.toml`; with that part, publishing fails. Receipts there stay in the database. Steps 1 to 3 below are done, so go to step 5 to install it, or use step 4 to publish a change. Google login is set up there too. Google's side is **In production** since 24 December, so anyone can sign in, and the administrator approves each new person.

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

1. Create the database. Copy the `database_id` it prints into `wrangler.toml`. (The one there now belongs to the published site.)

   ```bash
   npx wrangler@4.173.1 d1 create exfin
   ```

2. Create its tables.

   ```bash
   npx wrangler@4.173.1 d1 migrations apply exfin --remote
   ```

3. Turn on R2 once under **R2 Object Storage** in the [Cloudflare dashboard](https://dash.cloudflare.com/) (Cloudflare asks for a payment method, but 10 GB a month are free), then create the bucket for receipts. Leave it private. Without R2, delete the `[[r2_buckets]]` part of `wrangler.toml`, and receipts stay in the database.

   ```bash
   npx wrangler@4.173.1 r2 bucket create exfin-files
   ```

4. In the [Google Cloud console](https://console.cloud.google.com/auth/clients), set up the consent screen if asked (audience: External), then create a client of type **Web application**. Under **Authorized redirect URIs** add `https://ADDRESS/api/auth/callback`. While the app's status is **Testing**, only the people you list as test users can sign in.
5. Store three secrets. Each command asks for a value; paste the client ID, then the client secret. The third makes its own value.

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

Then publish. At most 100 people can create an account; set a `MAX_USERS` variable to change that.

To use the admin page, store your Google address the same way. For more than one, put commas between them. It takes effect the next time you publish.

   ```bash
   npx wrangler@4.173.1 pages secret put ADMIN_EMAILS --project-name exfin
   ```

To tell people who runs the server, store a name and a way to reach you as `OPERATOR` in the same way. **Everyone can read it.**

For reminders while ExFin is closed, publish the clock too, once. Put your own address in `wake/wrangler.toml` first. It is a separate small Worker on the free plan (`exfin-wake`, already running for the published site). A new Cloudflare account has to have a workers.dev name first: open **Workers & Pages** in the dashboard once. You need the Worker because Cloudflare Pages has no clock, and without it reminders appear when ExFin is opened.

   ```bash
   npx wrangler@4.173.1 deploy --config wake/wrangler.toml
   ```

## Connect Google Drive

When you make an account, ExFin asks Google for access to Drive straight afterwards. Allow it, and the first backup is made at once, then one a day whenever ExFin is open. If you refuse, you can connect later under **Backup > Connect Google Drive**.

**You connect once, not on each device.** The connection, how often to back up and when the last backup was made are kept in your account, encrypted. Any device you sign in on has them as soon as your data arrives. Disconnecting on one device disconnects all.

**A new device does not need a restore.** Signing in and typing the 12 words brings your current data from your account, which is newer than any backup. Restoring from Drive is for when the account is gone, or to go back to an earlier day.

**Once, for the owner of the site,** in the same Google project as [login](#turn-on-login):

1. Open the [Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com) and choose **Enable**.
2. Under [Audience](https://console.cloud.google.com/auth/audience), choose **Publish app** when you want everyone to be able to use it. While the app is in **Testing**, only listed test users can connect, and Google ends their Drive access after 7 days, so they have to connect again each week. ExFin asks only for permissions that Google calls [non-sensitive](https://developers.google.com/workspace/drive/api/guides/api-specific-auth), so publishing needs no review. A [check of the name and logo](https://developers.google.com/identity/protocols/oauth2/production-readiness/brand-verification) is needed only to show them on Google's page. Once, on any one of their devices.

No new redirect address or secret is needed.

**How access is kept:** Google's access lasts an hour. To renew it, Google also gives a lasting key, and wants ExFin's own secret each time. So the devices of one account keep the lasting key, encrypted with a key the server never has, and send it to ExFin's server when a renewal is needed. The server passes it to Google and returns an hour of access. It stores and logs neither. Backups themselves go straight from the device to Google, already encrypted.

**What that means if the server is taken over:** nothing stored there gives access to anyone's Drive. Someone who controls the running server could catch keys as they pass, and reach ExFin's hidden folder: the encrypted backups could be copied or deleted, but not read, and no other files can be reached.

**Without ExFin's server,** for example on a simple host of your own, each person still needs their own free Google ID. The Backup page then shows the steps.

- ExFin asks only for its own hidden folder in your Drive. It cannot see your other files, and you won't see the backups in the normal file list.
- **Disconnect** ends the access at Google for all your devices. So does **I lost a device**; connect again afterwards. **Erase this device** ends it only if you never signed in, because your other devices still need it.
- **Delete** beside a backup removes that one from Drive for good.
- The newest seven backups are kept. If your backups suddenly become much smaller, the largest older one is kept too.
- If Drive still holds unencrypted backups from version 1.0, the Backup page marks them and offers to delete them once an encrypted one exists.

## Ask an AI app about your money

An AI app on your computer, such as Claude, can answer questions about your ExFin data: "How much did I spend on food since June?", "Who still owes me for Goa?", "Which subscriptions do I have?". It uses MCP (Model Context Protocol), a common way to connect AI apps to other programs.

**Know this first:** ExFin itself still sends your data nowhere. But whatever the AI app looks up to answer you **goes to the company behind it**, readable. Set this up only if you are fine with that.

**What it can do:** only read. It has no way to add, change or delete anything, and does not use the internet itself. It never gives out receipts, how to reach your friends, GST numbers, links or keys. Descriptions, notes, and the names of friends you share bills with are included.

**How it works:** a small program (`mcp/`) opens the newest encrypted backup in a folder on your computer. It needs no login and no server. So its answers are as new as that backup, and each one says when the backup was made.

You need [Node.js](https://nodejs.org) 22 or newer and this project's code.

1. In ExFin on your computer, open **Backup** and press **Choose a folder**, so that new backups arrive there by themselves. In Safari or Firefox, press **Download backup** instead. Backups in Google Drive are in a hidden folder that other programs can't see, so they don't count here.
2. Build the program, in this project's folder:

   ```bash
   npm run build:mcp
   ```

3. Set it up. It asks for the folder, and for your 12 recovery words. They are not shown, and not kept:

   ```bash
   node build/exfin-mcp.mjs setup
   ```

   **Type your words only there,** in a terminal you opened yourself. Never give them to an AI app or type them in a chat. The program refuses to ask for them when another program starts it.
4. It then prints what to run for Claude Code, and what to add to the settings of Claude Desktop and other apps. Start the app again, and ask something.

For newer answers, make a new backup in the same folder. The program finds it by itself.

| Command | What it does |
|---|---|
| `node build/exfin-mcp.mjs check` | Says which backup is used and whether it opens |
| `node build/exfin-mcp.mjs forget` | Removes the key and the folder from this computer |

**The key:** instead of your words, the program keeps the key they unlock. On a Mac it is in the Keychain, as "ExFin MCP". On Windows and Linux it is in a file, `.exfin/mcp.json` in your home folder, which on Linux only you can read. That key opens all your ExFin backups, so on a computer you share with others, or don't trust, leave this out. A program that runs as you could ask for the key too. After **I lost a device** or with new recovery words, run `setup` again.

| Tool | Answers |
|---|---|
| `overview` | Accounts and balances, net worth, this month, all tags |
| `search_transactions` | Transactions by words, dates, tag, account, person or amount, with totals |
| `spending_report` | Spending or income by tag, month or place |
| `budgets` | What is used and left, also for saving and investing targets, and for the budgets of joint groups |
| `shared_bills` | Who owes whom, groups and activities |
| `upcoming` | Expected payments, low balances, subscriptions |
| `investments` | Holdings, also those of joint groups with your part, yearly return, retirement plan |

## Back up to a folder

For Chrome, Edge and similar browsers on a computer. Safari and Firefox don't let websites keep a folder, so the Backup page doesn't offer it there.

1. Make a folder for it, such as `ExFin`. Inside your Dropbox, OneDrive or iCloud Drive folder, the backups also go to that cloud. They are encrypted, so that company can't read them.
2. In ExFin, open **Backup > Choose a folder** and allow it. The first backup is made at once, then one a day when something changed.
3. After the browser was closed, it may ask again. Choose to allow it on every visit, and it stops asking. Until you answer, a notice in ExFin says that a backup is waiting.

- It needs no account and no internet, and works beside Google Drive.
- It is for that one device. Choose a folder on each computer where you want this.
- The newest seven are kept. ExFin only deletes backups it made in that folder itself, never your other files.
- To restore one, use **Restore from file**.
- Browsers refuse some folders, such as all of Documents or Downloads. One inside them is fine.

## Share a backup from a phone

**Backup > Share backup** makes an encrypted backup and opens the phone's own list of places: Files, iCloud Drive, a cloud app, or an email to yourself. It is not automatic, and ExFin can't see where the file went or whether it arrived.

- The button appears where the browser can share files, also on some computers.
- Chrome shares only kinds of file it knows, so there the name ends in `.exfin.txt`. It is the same encrypted backup, and **Restore from file** opens it.
- With a lot of data, making the backup takes longer than a press counts for. Then the button changes to **Ready: share it now**.

## How FIRE calculates

**Everything is in today's money.** ExFin takes inflation off each return.

1. Six months of spending are kept aside for emergencies, and don't count.
2. The rest grows, and each month's saving is added. The saving rises with your pay.
3. From the age you stop, your spending goes out each year, less a pension or rent. Big expenses go out in their year.
4. This is played through 1,000 possible futures. In each year, shares, bonds and gold do better or worse than their average, each by itself. Costs and tax come off.
5. The answer is the smallest monthly amount with which the money lasts in as many futures as you chose: half, 3 in 4 or 9 in 10.

**Why not simply 25 times your yearly spending?** That rule comes from the United States and 30 years after work. Someone who stops at 40 needs money for 50 years or more. A few bad years just after stopping also matter more than the average return.

| Guess to start from | India (INR) | Elsewhere |
|---|---|---|
| Inflation | 6% | 3% |
| Pay rises | 8% | 3% |
| Shares, bonds and deposits, gold, cash | 11%, 7%, 8%, 5% | 7.5%, 4%, 4%, 2.5% |
| Tax on what savings earn | 12.5% | 15% |
| Costs of funds | 0.5% | 0.5% |

**Nobody knows these numbers.** Change them on the page under "What ExFin assumes". In a typical year, shares are taken to differ from their average by 18 points, gold by 16 and bonds by 6.

**The example of how to spread savings** has more in shares while there is time to wait out a fall, and less near the end, like funds made for a retirement year. "Some" starts with 80% in shares 20 years before stopping, 50% on the day, and 40% from 10 years after.

**Not in it:** inflation that changes, falls that last for years, shares and bonds falling together, new tax rules, or tax that depends on the kind of account. This is a calculation, not financial advice.

## What backup does and doesn't do

- A backup holds everything: accounts, transactions, shared bills, budgets, rules, settings and receipts. Connections with friends are not in it: they come back when you sign in. Neither is the Google connection.
- Restoring **replaces** what is on the device. One restore can be undone.
- It is a safety copy. To keep two phones in step, sign in on both. If you are signed in, restoring changes your other devices too.
- Automatic backups run only while ExFin is open. With your own Google ID, access lasts only about an hour at a time. If Google ends the access, the Backup page says so and shows **Connect again**. On other pages, a banner says so when the next backup is due.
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
| The folder for backups holds only encrypted files | The folder's name is readable in the browser's storage on this device |
| No third-party scripts; strict browser security rules | Someone who takes over the website and changes the app's code |
| Google access limited to ExFin's own hidden folder | Every device of your account can reach that folder until you disconnect or report the device lost. Signing it out is not enough |
| The server can't read your records | The number and rough size of records |
| Restored files are checked record by record | Traces of old, deleted files may stay on a disk until it reuses the space |

Choose a passphrase of several words. Someone with a copy of the device's storage could try guesses for as long as they like.

This has not had an outside security review. Have one before other people rely on it.

Full list, with priorities: [review](docs/SECURITY-AND-STRUCTURE-REVIEW.md).

## What's next

Everything on the first plan is built: encryption, Google login, sync, bills shared with friends, and tests that run by themselves. What is waiting, what was not tried for real, and what could come next: [Status](docs/STATUS.md).

Design, costs and decisions of login and sharing: [plan](docs/PLAN-LOGIN-AND-SHARING.md).

## Host it yourself

**The complete guide, step by step, is in [docs/HOSTING.md](docs/HOSTING.md)**: on your own domain with Cloudflare, Docker or Node, with Google login, updates and copies of the data. Below are the details for hosting without Cloudflare.

ExFin doesn't need Cloudflare. `server/node.ts` runs the same server code on Node, with one database file and a folder for receipts. All data is encrypted by the devices before it gets there, as on Cloudflare.

| Way | You need | Login and sync |
|---|---|---|
| Docker, on a rented or home server | [Docker](https://docs.docker.com/get-started/get-docker/) and a web address that points to it | Yes |
| Node, without Docker | [Node](https://nodejs.org/) 24 or newer | Yes |
| Any host for plain files | An HTTPS address | No. Everything else works |

### With Docker

1. Get the code on the server, and open its folder.
2. Copy the settings file, then open `.env` in an editor and fill in `DOMAIN`. The other lines are explained there and can wait.

   ```bash
   cp .env.example .env
   ```

3. Start it. The first time takes a few minutes. Caddy, which stands in front, gets the HTTPS certificate by itself.

   ```bash
   docker compose up -d --build
   ```

4. Open `https://` and your address. For login, make a Google client as in step 4 of [Turn on login](#turn-on-login), with `https://YOUR-ADDRESS/api/auth/callback`, put its ID and secret in `.env`, and run the command of step 3 again.

To update, get the new code and run the command of step 3. New database tables are made at the start.

These Docker files have been written but **not run**: Docker is not installed on the computer ExFin is developed on. The server inside them is tested as a program of its own (`tests/node.test.ts`, and the account and sharing tests with `--node`).

### With Node

```bash
npm install
```

```bash
npm run host
```

ExFin is then at http://localhost:8080. Settings come from the environment or a file called `.env`:

| Setting | Means | Without it |
|---|---|---|
| `ADDRESS` | The address people type, such as `https://money.example.com` | `http://localhost:8080` |
| `PORT` | The port it listens on | 8080 |
| `DATA` | The folder for the data | `./data` |
| `PROXY` | `1` when a program such as Caddy or nginx stands in front, which you need for HTTPS. Never set it without one | Off |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google login | No login |
| `ADMIN_EMAILS` | Who may open the admin page | Nobody |
| `OPERATOR` | Who runs it and how to reach them, shown on the **Your data** page | Nothing shown |
| `COFFEE` | The name of your Buy Me a Coffee page, for a link on the **About** page | No link |
| `MAX_USERS` | Accounts allowed | 100 |
| `AUTH_SECRET` | Scrambles Google IDs, 32 characters or more | Made at the first start and kept in the data folder |

Browsers only allow the encryption ExFin needs over HTTPS, or on the computer itself at `localhost`.

### Save the server's data

Stop ExFin, copy the whole data folder, and start it again. The folder holds `exfin.db`, `receipts` and `auth-secret`. **Without `auth-secret`, nobody's account is found again.** With Docker, the data is in the volume whose name ends in `_data`.

### As plain files

Upload `dist` to any static HTTPS host. `public/_headers` (security policy and caching) is read by Cloudflare Pages and Netlify; other hosts ignore it. Don't add a rule that answers missing files with the home page.

## Licence

[MIT](LICENSE). Anyone who has the code may use, change and share it, also in something they sell, as long as the licence text stays with it. There is no guarantee. Parts by others, and their licences, are in [public/licences.txt](public/licences.txt), which also goes out with the app. **When you add a package that ends up in the app, add its licence there.**

## Buy Me a Coffee

**About > Support ExFin** shows a link to your page, but only once you have set its name. It is an ordinary link: no script, picture or cookie of theirs is in ExFin.

1. Make a page on [Buy Me a Coffee](https://buymeacoffee.com) and connect a way to be paid. In India that goes through Stripe Express, which asks who you are and for your bank account. Your page stays hidden until then. They keep 5%, and Stripe takes its own fee on top.
2. Store the last part of your page's address. For `buymeacoffee.com/exfin`, that is `exfin`:

   ```bash
   npx wrangler@4.173.1 pages secret put COFFEE --project-name exfin
   ```

3. Publish again. To take the link away, delete the value and publish again.

When you host ExFin yourself, it is the setting `COFFEE`. Money from supporters can count as income, so ask someone who knows the tax rules where you live.

## Privacy and the law

**More > Your data** (`pages/privacy.tsx`) tells each person where their data is at that moment, what the server knows, how to take the data out and how to delete it. It opens before ExFin is set up too.

What ExFin does towards laws such as India's DPDP Act and the European GDPR:

| Asked for | In ExFin |
|---|---|
| Collect little | The server gets no name, address or amount in readable form |
| Keep it safe | Encrypted on the device, with keys the server never gets |
| See, correct, move and delete | The person does it alone, at once: export, edit, Delete account, Erase this device |
| Say how long things are kept | Sign-ins 180 days, unused devices 90 days, invitations 7 days, everything else until deleted |
| Say who is responsible | Set `OPERATOR` to a name and a way to reach you |

**This is not legal advice, and no lawyer has checked it.** If you let people outside your family use your server, you are responsible for their data. Ask a lawyer about a full privacy notice, consent, children and reporting a breach.

**Where the published copy is:** in Cloudflare's Asia-Pacific region (`npx wrangler@4.173.1 d1 info exfin` shows it). Cloudflare chose it when the database was made. It can't be moved afterwards, only made again in another region or, for the European Union, with a fixed jurisdiction.

## Updating

1. Add a line to the [change log](CHANGELOG.md) and run `npm run check`.
2. Save the change in git and push it to GitHub. Pushing only stores the code; it does not publish ExFin.
3. If there is a new file in `migrations/`, update the published database **before** publishing. Syncing fails if the new version runs without it.

   ```bash
   npx wrangler@4.173.1 d1 migrations apply exfin --remote
   ```

4. Run `npm run deploy` to publish. Open copies of ExFin then show an Update button.
