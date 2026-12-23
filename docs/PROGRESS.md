# Progress

The features asked for on 22 December 2026, in the order they are being built. Each one is tested, documented and committed before the next one starts.

| # | Feature | State |
|---|---|---|
| 1 | One Google Drive connection for all your devices | Done |
| 2 | Documentation made from comments in the code, and a complete README | Done. The README grows with each feature |
| 3 | Receipts: take a photo, crop it, make it smaller | Done |
| 4 | Home page, colours, welcome page, loading animation | Done |
| 5 | Basic and advanced modes, working offline, sync settings, version and updates | Done |
| 6 | Activities (first called trips) for a group, as PDF and as a copy to share outside ExFin | Done |
| 7 | More insights, FIRE planning, investment analysis, GST | Done |
| 8 | Login history, limits on requests, maintenance switch, admin page | Done |
| 9 | Privacy and "where is my data" pages, hosting with Docker | Done. Docker itself was not run: it is not installed on this computer |
| 10 | Everything tested again on the web, Android and iOS | Done on the web, an Android emulator and an iPhone simulator. Real phones were not tested |
| 11 | Tests run by themselves on GitHub on every push | Done. All five jobs passed on GitHub on 23 December, after two faults in the tests were fixed |
| 12 | Help page on the site: how to use ExFin and how it is built | Done |
| 13 | Faster first load: the first screen no longer waits for all the others | Done |
| 14 | Phone notifications when a friend changes a shared bill | Done. A tap on a notification, real phones and Apple's service were not tested |
| 15 | A logo that follows the theme, all 348 colour combinations of the book, and 15 more designs | Done. Not tried on real phones |
| 16 | Questions about your money from an AI app (MCP): reads backups on your own computer | Built and tested with the official MCP client. Not tried in Claude or another AI app yet |
| 17 | MIT licence, with the licences of all parts | Done |
| 18 | Buy Me a Coffee link on the About page | Done. Hidden until you have a page there and store its name |
| 19 | Automatic backups to a folder on the device | Done. Tested with a stand-in for the browser's own window for choosing a folder. Not tried with a real folder, or one of Dropbox, OneDrive or iCloud |
| 20 | Backup through the phone's Share button | Done. Tested with a stand-in for the phone's share sheet, not on a real phone |
| 21 | FIRE page: what to save each month, and how to spread it | Done |
| 22 | What repeating payments cost, for any cycle, and any repeat interval | Built, not published yet |
| 23 | Saving and investment targets | Built, not published yet |
| 24 | A button back to the top of a long page | Built, not published yet |
| 25 | Transactions as a calendar, with a heat map of nine things | Built, not published yet |
| 26 | Notifications page with every change to transactions, and what is new after an update | Built, not published yet |
| 27 | Reminders of payments, budgets and targets, also while ExFin is closed | Built, not published yet. Needs a small Worker (`wake/`) in the Cloudflare account |

## Left out, and why

| Feature | Why |
|---|---|
| Leaving Google's testing mode, live domain | Needs your own web address, which costs money |
| Receipts in Cloudflare R2 | Built. Needs a payment method at Cloudflare to be switched on |
| Other backup places, other logins, phone number login | Compared in [OPTIONS.md](OPTIONS.md) |
| Kubernetes | Cloudflare already does this job |
| Phone reminders for budgets and payments | Need a program that runs on a timer. Cloudflare has one for free, as a second small service beside ExFin. The server can’t read due dates, so each device would have to tell it when to wake up |
| Peer-to-peer | Tried and planned in [OPTIONS.md](OPTIONS.md) |
