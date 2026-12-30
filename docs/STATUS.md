# Status of ExFin

What works, how far each part has been tried, and what comes next. As of **30 December 2026**, version 1.1.0.

How each feature works: [main README](../README.md). What changed and when: [changes](../CHANGELOG.md).

## In short

| | |
|---|---|
| **Published at** | https://exfin.pages.dev, for phones and computers, also without internet |
| **Features** | All 27 parts of the list of 22 December are built |
| **Waiting for one step** | Receipts in file storage |
| **Tests** | 413 unit tests and 721 browser tests, run on this computer and by GitHub after every push |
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
| Symbols for tags: by their name, chosen, typed or none | Live |
| One payment from several accounts | Live |
| Transactions as a list or a calendar, with a heat map of nine things | Live |
| Receipts: take a photo, crop, turn, make smaller; or a PDF | Live |
| Rules that tag and clean up transactions | Live |
| Import of CSV, OFX, QFX and QIF; export as CSV | Live |

### Shared bills

| Feature | Status |
|---|---|
| Splitting in six ways, several payers with different amounts, people, groups, settling up | Live |
| Your accounts stay hidden from friends, also when you use several | Live |
| Adding a whole group to an activity | Live |
| Joint groups for a family or a couple: pay and share like a person, parts such as 60 and 40, spending with or without the group. How it works is in [the plan](PLAN-JOINT-GROUPS.md) | Live, partly tried: two real people have not used it yet |
| Joint accounts of such a group: one balance for all, money in and out, income, your part in your net worth | Live, partly tried: two real people have not used it yet |
| Joint budgets of such a group: categories that are the same for everyone, limits, and targets for saving and investing | Live, partly tried: two real people have not used it yet |
| Repeating payments of such a group: seen by all, added once, with reminders and in the forecast | Live, partly tried: two real people have not used it yet |
| Investments of such a group: what it holds, the gain, your part, and all that the group has and owes | Live, partly tried: two real people have not used it yet |
| Joint groups in an activity: each family takes part as one, equally or by the number of people | Live, partly tried: two real families have not used it yet |
| Activities, such as a trip, with dates and a budget; a copy as PDF or web page for people without ExFin | Live |
| **People** as a page of its own: who owes what, adding people, invitations | Live |
| Sharing with a friend's own ExFin: both can edit, earlier versions, bringing back | Live, partly tried: two real people have not used it yet |

### Planning

| Feature | Status |
|---|---|
| Budgets, and targets for saving and investing | Live |
| Repeating payments at any interval, and what they cost per week, month, year or another cycle | Live |
| Forecast and Insights | Live |
| Investments, Retirement, FIRE | Live. Prices are typed in. FIRE is a part of Retirement |
| GST: rate, numbers, totals and CSV. It files nothing | Live |
| Tax: everything with the tag Tax, by tax year, with a file for a spreadsheet | Live. It gathers the figures and works out no tax |

### Notifications

| Feature | Status |
|---|---|
| The bell: friends' changes, your own, reminders, what is new in ExFin | Live |
| Reminders of payments, budgets and targets while ExFin is open | Live |
| Phone notification when a friend changes a shared bill | Live, partly tried: Apple's service and real phones were not tested |
| Reminders while ExFin is closed | Live, partly tried: the clock service runs every 15 minutes. A reminder has not reached a real phone yet |

### Safety, account and backup

| Feature | Status |
|---|---|
| Everything encrypted on the device; the server can't read it | Live. No outside expert has checked it |
| 12 recovery words, app lock, fingerprint or face | Live |
| Lock button at the top of each page, for all open tabs | Live |
| Locks by itself after the chosen time without use; stays open when the page is refreshed | Live |
| Google sign-in, sync between devices, sign-in history, signing out a lost device | Live. Open to everyone with a Google account since 24 December; the administrator approves each new person |
| Backup to Google Drive | Live, partly tried: a real backup worked, restoring one from the real Drive was not tried |
| Backup to a file | Live |
| Backup to a folder, or through the phone's Share button | Live, partly tried: with stand-ins for the folder and the share sheet |
| Receipts in Cloudflare's file storage (R2) | **Waiting** for a payment method at Cloudflare. Receipts are in the database until then |

### The app itself

| Feature | Status |
|---|---|
| Works offline, installs on phones and computers, updates without losing data | Live |
| Smaller updates, smaller photos of receipts, fewer requests from an unused window | Live |
| Choice to sync by itself, only when asked, or never | Live |
| Basic or Everything; 16 designs; 348 colour combinations; light and dark | Live |
| Search box in the menu for pages and their options | Live |
| Button back to the top, Find with Ctrl and K, Help, About, "Your data" | Live |
| Admin page: accounts, use, closing the server, limits on requests | Live |
| Admin page: removing a paused account | Live |
| People the administrator invites start at once, without being approved. Those invited by others still ask | Live |
| A tap lights up the button in its own shape. Add transaction opens without the keyboard and without an account chosen | Live |
| Shorter texts, with a small **i** beside some headings that tells more | Live |
| On Android, the strip below the installed app has the exact colour of the bottom of the screen, in every design | Live. Seen on a real phone with the app from Chrome. Brave only makes an icon, which keeps its first colour |
| **Appearance** tells whether that strip is up to date | Live. “Up to date” was seen on a real phone, with the app from Chrome |
| Back on Home closes the installed app on Android | Live |
| The strip is see-through where Chrome allows it, and **Appearance** has the steps for it | Live. Works on a real phone, with the app from Chrome. Chrome has it only as an experiment |
| Soft movement when pages, forms and messages come and go, a ring for whatever takes time, no flash of light in the dark | Live |
| On a phone, the keyboard waits on the lock screen too, until the box is tapped | Live |
| The installed app opens after every update, also when it is opened in the middle of one | Live |
| On an iPhone, a start picture instead of a black and a white screen | Live. Only when ExFin is added to the Home screen again |
| Holding a button a little longer opens what it says, without the browser's menu | Live |
| Asking for an account: approve or reject new people, with notifications to both | Live, partly tried: with stand-ins for Google and the notification services |
| Buy Me a Coffee button at the top of each page | Live |
| Reading what a new version brings before updating | Live |
| Guide for hosting your own copy | Written. Way A follows how this site was made; the Docker way was not run |
| Questions from an AI app (MCP), on your own computer | Built. Not tried inside a real AI app |
| Hosting without Cloudflare, also with Docker | Built. The server is tested; Docker itself was not run |
| A public page that shows ExFin to others, in its own repository (`exfin-site`) | Live at https://exfinapp.pages.dev |
| Link to the code on GitHub, on the About page | Live. The code is open to everyone |
| Buy Me a Coffee link | Live on the About page since 23 December |

## Offline and online

| | Offline | Online |
|---|---|---|
| **Your data** | Complete on each device | Encrypted copy on the server if you sign in, and in your backups |
| **The app** | Kept on the device after the first visit | Looks for a new version, and starts it when you press **Update**. Safari can also start it when ExFin opens |
| **Needs internet** | Nothing for everyday use | Signing in, sync, friends' changes, Google Drive, notifications |

Changes made offline wait on the device and are sent when it is online again.

## Not tried for real

These work in tests, with stand-ins or simulators:

- ExFin on a real Android phone and a real iPhone, with notifications and reminders
- Restoring a backup from the real Google Drive
- Two devices in step, and two people sharing bills, on the published site
- The backup folder with a real folder, and Share backup on a real phone
- The connection to a real AI app
- Hosting with Docker

## Next steps

**1. Try it for real:** the list above, with real phones first.

**2. Before inviting many people**

- Making the repository public, so that the link on the About page opens for everyone
- A security check by someone from outside
- A lawyer's look at the privacy page (India's DPDP Act, GDPR)

**3. Can be built at no cost**

| Feature | Note |
|---|---|
| Sign-in with Microsoft, then passkeys | Compared in [OPTIONS.md](OPTIONS.md) |
| Copying everything to another device directly (peer-to-peer) | First to find out: whether Safari and real phones connect |
| OneDrive or Dropbox directly | The folder and the Share button already reach both |
| More heat maps: compared with a usual day, or the part of a budget used | |

**4. Needs a decision by the owner**

- Receipts in R2: a payment method at Cloudflare. 10 GB a month are free

**Left out:** Kubernetes, because Cloudflare already does that job. Bank connections, live share prices and live exchange rates need paid services. Sign-in by SMS costs money for every message.

## Keeping this up to date

Change this file in the same commit as the feature, and its date at the top. The numbers of tests come from the [latest full run](../tests/README.md#latest-results).
