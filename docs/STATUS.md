# Status of ExFin

What works, how far each part has been tried, and what comes next. As of **23 December 2026**, version 1.1.0.

How each feature works: [main README](../README.md). What changed and when: [changes](../CHANGELOG.md).

## In short

| | |
|---|---|
| **Published at** | https://exfin.pages.dev, for phones and computers, also without internet |
| **Features** | All 27 parts of the list of 22 December are built |
| **Waiting for one step** | Reminders while ExFin is closed, and receipts in file storage |
| **Tests** | 248 unit tests and 425 browser tests, run on this computer and by GitHub after every push |
| **Not tried yet** | Real phones, and a few things that need real accounts. See [Not tried for real](#not-tried-for-real) |
| **Costs** | Nothing: Cloudflare's free plan, and Google sign-in |

**What the words below mean**
- **Live:** published, and covered by the automatic tests.
- **Live, partly tried:** published, but one part could only be tested with a stand-in.
- **Waiting:** built, and needs one step outside the code.

## Features

### Everyday money

| Feature | Status |
|---|---|
| Home: net worth, this month, alerts, what comes next | Live |
| Accounts of ten types, in any currency | Live |
| Transactions of eight types, tags, one amount over several tags, search and filters | Live |
| Transactions as a list or a calendar, with a heat map of nine things | Live |
| Receipts: take a photo, crop, turn, make smaller; or a PDF | Live |
| Rules that tag and clean up transactions | Live |
| Import of CSV, OFX, QFX and QIF; export as CSV | Live |

### Shared bills

| Feature | Status |
|---|---|
| Splitting in six ways, people, groups, settling up | Live |
| Activities, such as a trip, with dates and a budget; a copy as PDF or web page for people without ExFin | Live |
| Sharing with a friend's own ExFin: both can edit, earlier versions, bringing back | Live, partly tried: two real people have not used it yet |

### Planning

| Feature | Status |
|---|---|
| Budgets, and targets for saving and investing | Live |
| Repeating payments at any interval, and what they cost per week, month, year or another cycle | Live |
| Forecast and Insights | Live |
| Investments, Retirement, FIRE | Live. Prices are typed in |
| GST: rate, numbers, totals and CSV. It files nothing | Live |

### Notifications

| Feature | Status |
|---|---|
| The bell: friends' changes, your own, reminders, what is new in ExFin | Live |
| Reminders of payments, budgets and targets while ExFin is open | Live |
| Phone notification when a friend changes a shared bill | Live, partly tried: Apple's service and real phones were not tested |
| Reminders while ExFin is closed | **Waiting** for the clock service. See [Next steps](#next-steps) |

### Safety, account and backup

| Feature | Status |
|---|---|
| Everything encrypted on the device; the server can't read it | Live. No outside expert has checked it |
| 12 recovery words, app lock, fingerprint or face | Live |
| Google sign-in, sync between devices, sign-in history, signing out a lost device | Live. The app is in Google's testing mode, so only people you list there can sign in |
| Backup to Google Drive | Live, partly tried: a real backup worked, restoring one from the real Drive was not tried |
| Backup to a file | Live |
| Backup to a folder, or through the phone's Share button | Live, partly tried: with stand-ins for the folder and the share sheet |
| Receipts in Cloudflare's file storage (R2) | **Waiting** for a payment method at Cloudflare. Receipts are in the database until then |

### The app itself

| Feature | Status |
|---|---|
| Works offline, installs on phones and computers, updates without losing data | Live |
| Choice to sync by itself, only when asked, or never | Live |
| Basic or Everything; 16 designs; 348 colour combinations; light and dark | Live |
| Button back to the top, Find with Ctrl and K, Help, About, "Your data" | Live |
| Admin page: accounts, use, closing the server, limits on requests | Live |
| Questions from an AI app (MCP), on your own computer | Built. Not tried inside a real AI app |
| Hosting without Cloudflare, also with Docker | Built. The server is tested; Docker itself was not run |
| Buy Me a Coffee link | Built, and hidden until there is a page for it |

## Offline and online

| | Offline | Online |
|---|---|---|
| **Your data** | Complete on each device | Encrypted copy on the server if you sign in, and in your backups |
| **The app** | Kept on the device after the first visit | Looks for a new version, and starts it when you press **Update** |
| **Needs internet** | Nothing for everyday use | Signing in, sync, friends' changes, Google Drive, notifications |

Changes made offline wait on the device and are sent when it is online again.

## Not tried for real

These work in tests, with stand-ins or simulators:

- ExFin on a real Android phone and a real iPhone, with notifications
- Restoring a backup from the real Google Drive
- Two devices in step, and two people sharing bills, on the published site
- The backup folder with a real folder, and Share backup on a real phone
- The connection to a real AI app
- Hosting with Docker

## Next steps

**1. Finish what is waiting**

| Step | Who |
|---|---|
| Open **Workers & Pages** in the Cloudflare dashboard once. That gives the account a workers.dev name, which Cloudflare asks for before a clock may run | Owner |
| Start the clock for reminders: `npx wrangler@4.173.1 deploy --config wake/wrangler.toml` | After that |

**2. Try it for real:** the list above, with real phones first.

**3. Before inviting many people**

- A security check by someone from outside
- A lawyer's look at the privacy page (India's DPDP Act, GDPR)
- An own web address, which costs money. Google asks for one before everybody may sign in

**4. Can be built at no cost**

| Feature | Note |
|---|---|
| Sign-in with Microsoft, then passkeys | Compared in [OPTIONS.md](OPTIONS.md) |
| Copying everything to another device directly (peer-to-peer) | First to find out: whether Safari and real phones connect |
| OneDrive or Dropbox directly | The folder and the Share button already reach both |
| More heat maps: compared with a usual day, or the part of a budget used | |
| A public page about ExFin | Today there is only About, inside the app |

**5. Needs a decision by the owner**

- Receipts in R2: a payment method at Cloudflare. 10 GB a month are free
- Buy Me a Coffee: make a page there, then store its name

**Left out:** Kubernetes, because Cloudflare already does that job. Bank connections, live share prices and live exchange rates need paid services. Sign-in by SMS costs money for every message.

## Keeping this up to date

Change this file in the same commit as the feature, and its date at the top. The numbers of tests come from the [latest full run](../tests/README.md#latest-results).
