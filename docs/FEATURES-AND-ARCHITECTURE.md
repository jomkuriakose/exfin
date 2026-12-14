# ExFin: features and architecture

## Features

| Feature | In ExFin | Notes |
|---|---|---|
| Accounts: checking, savings, card, loan, investment, house, vehicle; archive | Yes | Plus cash and wallet |
| Transactions: expense, income, refund, transfer, investment, IOU | Yes | Tags, memo, link, attachment, status |
| One transaction split across several tags | Yes | |
| Add multiple transactions at once | Yes | |
| IOUs: shared bill, paid for friend, loan, settlement; several payers; groups | Yes, extended | Six split methods and simplified group debts |
| Nested tags | Yes | |
| Budgets: weekly/monthly/yearly, expense/income, rollover | Yes | |
| Repeating transactions and calendar | Yes | Shared bills can repeat too (rent) |
| Rules: filters, then actions | Yes | |
| Insights: breakdown, timeline, top movers, trend, net worth, allocation | Yes | |
| Forecast with low-balance warnings | Yes | No double counting of budgets and reminders |
| Investments: holdings, gain/loss, allocation | Yes | Prices typed in by hand |
| Retirement planner | Yes | |
| Alerts | In-app only | Email and push alerts need a sending service |
| Upload statements | CSV, OFX/QFX, QIF | Excel: save as CSV first |
| Automatic backups | Google Drive | Restore, history, always encrypted |
| Multiple currencies | Yes | Exchange rates typed in by hand |
| Bank sync | No | Needs a paid bank-data provider and a server |
| Access control | In part | Friends see and edit only the bills you share with them. Nobody else can open your accounts |
| Developer API | No | The server cannot read the data |
| Favourites | No | Low value with this navigation |

## Decisions

**Frontend: installable web app (PWA), React + TypeScript + Vite.** One codebase for Android,
iPhone and desktop; installs from the browser; no app stores.

**Backend (original decision: none; a small optional one was added for login and sync, see the README).** Data lives on the device, encrypted, in IndexedDB (via Dexie). Nothing requested needs a
server, and leaving it out means no hosting bill, full offline use, and no third party holding
financial records. The build output is static files that any HTTPS host can serve.

**Backup: the browser talks directly to Google Drive.** Files go into Drive's hidden
app-data folder using the narrow `drive.appdata` permission, so ExFin cannot see any other Drive
file. This is the same place WhatsApp-style backups live. Files are compressed and always encrypted
before leaving the device. The 12 recovery words open them anywhere.

### What this costs you
- **Sync needs signing in.** Without an account, move between devices with backup, then restore.
- **Friends see only shared bills, and only if you invite them.** With others you track balances and send a summary by share sheet.
- **Automatic backup runs when the app is open.** Google access lasts about an hour at a time
  without a server, so a due backup may need one tap. WhatsApp avoids this by being a native app.

The calculation code in `src/lib` has no UI or storage dependency, so it can be reused, for example in a
store-installed app.

## Accounting rules
- Amounts are integers in the currency's smallest unit; splits always add up to the exact total.
- Only **your share** of a shared bill counts as spending. What you paid for others is a debt owed to you.
- Transfers, loans and settlements never count as spending or income. Refunds reduce spending.
- With several tags on one transaction, budgets match any of them; reports use the first one.
- Amounts in a currency with no exchange rate are left out of totals, and the app says so.
