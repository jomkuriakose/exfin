# Changes

What changed in ExFin, newest first. Every change is also in the git history (`git log`). The code in brackets is its commit.

**When you change something:** add a line under **Not released yet**, in words a user would understand. When you publish, replace that heading with the date.

## Not released yet

**Changed** (built, but switched off on the published site until R2 file storage is turned on; receipts stay encrypted in the database until then)
- Receipts are kept in Cloudflare's file storage instead of the database, which has room for far more of them for free. Receipts from before move over by themselves the first time a device fetches them.

## 30 December 2026: ExFin opens in Safari without a connection again

**Fixed**
- On an iPhone and in Safari, ExFin did not open without a connection after Safari had been closed completely, and it did not notice new versions any more. Pressing **Update** could even bring back the older one. This came with the version of 28 December. Now both work again. A device with that version repairs itself the next time you open ExFin with a connection. Your entries were never affected.
- ExFin now looks for a new version each time it opens, in every browser. On an iPhone and in Safari, a new version can also start by itself when you open ExFin.

## 30 December 2026: a family in an activity, as one

**Added**
- **A family in an activity, as one:** on a trip with another family, press the name of your joint group in the form of the activity. Bills are then split between the families, and the page of the activity shows what one owes the other, whoever of them paid.
- What your family owes you for it is on the page of your group, and the other family doesn't see it.
- **Split by the number of people**, in the form of an activity, gives a larger family a larger share of each new bill.
- The page of a joint group lists the activities it takes part in, and its share of each.

**Changed**
- The first page keeps the currency and the other choices when it is loaded again before you press Start.
- On a narrow phone, a long sum beside a heading takes a second line, and the heading stays whole.

## 28 December 2026: joint groups for a family or a couple

**Added**
- **Joint groups**, for a family or a couple. When you add a group, choose **Simple group**, which splits bills as before, or **Joint group**. A joint group can pay and share like one more person: press its name under **For**, **Paid by** or **Split between**, also in a bill with friends.
- Everyone in a joint group has the same part, or for example 60 and 40. Your part of what the group spends counts as your own spending, in budgets and reports too.
- **All mine, Without group, Whole group:** a new choice on Home, Transactions, Insights and Budgets shows your spending with the group, without it, or all that the group spends. It appears once you have a joint group.
- The page of a joint group shows what it spent each month, your part, who paid, what it went to, and who pays whom.
- Whoever pays for the group is owed the amount until you settle up. Families that don't settle up can turn this off in the group.
- A group you have now can become a joint one, with all its bills: press **Edit** on its page.
- **Joint accounts:** a joint group can have a bank account, a card or cash of its own. Choose it under **From account**, and the group has paid. Everyone in the group sees its balance and all that goes through it, but never the accounts of your own.
- **Put money in** and **Take money out** on the group's page, with who did it. The page shows the balance, your part of it, and how much each person put in. An income into a joint account belongs to the group.
- Your part of a joint account is in your net worth, your income and your forecast. With **Without group** and **Whole group**, Home and Insights show your net worth without it, or all that the group has.
- An account you have now can become a joint one: open it and press **Make it a joint account**. Its earlier transactions stay yours.
- **Joint budgets:** a joint group can have limits for all it spends or for one category, and targets for saving together. They count what the group spends, whoever paid, and everyone in it sees what is left. Press **Add budget** on the group's page, or choose the group under **Belongs to** on Budgets.
- **Categories of the group**, such as Groceries or School, are the same for everyone in it. Choose one when you add a payment for the group. ExFin remembers it for the next payment with the same description. Your own tags stay private. Without one of your own, the category counts as your tag.
- Home warns when a budget of the group is nearly used or over, and reminders tell you too. When someone changes a category or a budget, the others find it under Notifications.
- **Repeating payments of a joint group**, such as rent: press **Add repeating payment** on the group's page. Everyone in the group sees them, gets reminders, and can change or stop them. ExFin adds each payment once, whichever phone opens first.
- Your part of what the group pays again and again is in your forecast and in what your repeating payments cost. Repeating also has the choice between all mine, without the group, and the whole group.
- **Investments of a joint group:** press **Add investment account** on the group's page, then add the shares, funds or gold that you own together. Everyone in the group sees what each is worth and what it gained. When one of you enters a new price, all of you have it.
- Your part of it is in your net worth, on Investments and in Retirement. Investments now also has the choice between all mine, without the group, and the whole group.
- The page of a joint group adds up all that it has: in everyday accounts, in investments, in house and vehicles, and what it owes on cards and loans.
- **Add target** on the group's page can now count what the group invests, too.
- An investment account of yours can become a joint one, with what it holds.
- One person can import the bank statement for everyone. What someone else has already entered in a joint account is left out.

**Better**
- The page of an investment account now lists its holdings, where you can add and change them. The button **Manage holdings** is gone.
- The type and currency of an account can't be changed while it has holdings, because their prices would then be wrong.

**Fixed**
- On an iPhone, a button that you held for two seconds or longer did nothing when you let go. It now does what it says, however long you hold it, as on Android. To change your mind, slide your finger away before you let go.
- A backup made while a change to something shared was still waiting to be sent, and restored later, could leave you and your friend with different versions of it. Now the change is sent, or what your friend did since stands.
- On a phone, the buttons **Edit** and **Stop** of a repeating payment could stand below each other when the amount was long. They now stay side by side.
- With a screen reader, the days in the calendar on **Repeating** now say what is on them, not only how many entries there are.
- In Safari on a Mac, a mouse that rested where the answers of **Find** or of the search in the menu appear chose the one below it, so that Enter could open another page. Now only a mouse that moves chooses.
- On a very narrow phone, a bill split by amounts, percent or shares was wider than the screen, so that the end of each line was cut off.
- In Safari, ExFin could stay blank when a phone ran short of memory just as it opened, or as it came back from signing in with Google. You had to open it again. Now it opens another way, which is also a little faster.
- When a browser has thrown away the files that let ExFin open without a connection, ExFin gets them again by itself. Your entries are stored apart from these files.
- On an iPhone, holding the words beside a checkbox ticks it too. Before, it marked a word.

## 27 December 2026: ten repairs after a full check

**Fixed**
- When the file with ExFin's colours and layout did not arrive at the first try, ExFin could stay plain and unformatted, mostly in Safari. It now always asks for the file again by itself, and says so if it still does not come.
- In the design Skeuomorphic, the bar at the bottom of the installed app on Android was see-through, so that its words lay over the text of the page. It is solid again.
- On a tablet, the top of the menu and of the page lay under the clock of the installed app. They now begin below it, in every design, and the end of the page stays clear of the swipe handle.
- In the design Digital garden, a thick dashed box was drawn around accounts and dates, where only a thin line belongs. Links there now have a plain line below them: the wavy one looked like a spelling mistake.
- In the calendar on a phone, the amount on a day could be cut off, so that ₹12.3K looked like ₹12.3. It is now shorter, such as 12K, and always whole. The plus on the chosen day no longer covers the number of the day.
- After **Erase everything**, the first page showed for a moment and did not react to a tap. ExFin now starts again cleanly.
- In the installed app on Android, Home opened where you had last scrolled to. It now opens at its top.

**Better**
- On a phone and a tablet, small buttons and links take a tap over a larger area, 44 points high, as Apple advises. They look the same as before, or a little higher.
- The hint in the search box for transactions is short enough for every phone, and on the page About the headline has the whole width of the screen.

## 26 December 2026: steps for a see-through strip

**New**
- On Android, in the installed app, **Appearance** has the steps to make the strip at the bottom of the screen see-through, and how to undo it. Look for **Make the strip see-through** below **Strip at the bottom**.

## 26 December 2026: no halo, Back closes the app, and the strip tells its status

**New**
- On Android, in the installed app, **Appearance** now tells how far the strip at the bottom of the screen is: up to date, or still waiting for Chrome. It also says how to have it in a few minutes.
- In the installed app on Android, Back on Home closes ExFin, also with a swipe, wherever you have been before. Elsewhere, Back still goes to the page before, and closes an open form first.

**Fixed**
- In the designs with a floating bar at the bottom, a light line around the bar looked like a halo. It is gone.
- When you tried several looks quickly, an earlier one could stay. Now the one you chose last always counts.

**Changed**
- If your Chrome draws installed apps behind Android's swipe handle, the strip is see-through and ExFin goes on behind it. In December 2026 that is an experiment in Chrome that you would have to turn on yourself. The README tells how.

## 25 December 2026: smooth movement, and a bottom edge that matches

**Changed**
- Everything that opens or closes now moves softly. A form comes up from the bottom of a phone and slides back there, pages and messages fade, and a new design fades in. If your device is set to less movement, nothing moves.
- On a phone, the lock screen and other boxes for a passphrase wait until you tap them. The keyboard no longer opens by itself. On a computer you can type at once.
- A small ring turns beside words such as “Opening…” or “Backing up…” when something takes longer than a moment. Buttons that delete or restore now say that they are working, and can't be pressed twice.
- On an iPhone, the installed app starts with ExFin's green and its coin instead of a black and a white screen. The iPhone takes this picture when ExFin is added to the Home screen. If you added it before today, it keeps the old start. To change that, remove it and add it again, but **make a backup first**: on an iPhone the data goes with the app.

**Fixed**
- An installed app that was opened just after an update could stay on a bare page with a black square, for good. The files of the version before are now kept until the next update, so it opens as always.
- If a file doesn't arrive at the start, ExFin asks for it again by itself. If that doesn't help either, it says so.
- Holding a button a little longer now opens what it says. On an iPhone it brought up Safari's preview (Open, Add to Reading List, Copy Link), on Android Chrome's menu, and the page didn't open.
- In the designs with a floating bar at the bottom, the first and last button lit up beyond the round ends of the bar. The light now follows its shape.
- On Android, the strip below the installed app is now exactly the colour of the bottom of the screen in every design, also with other colours than the design's own.
- With **Same as device**, that strip gets the exact colour too, once your phone has stayed light, or dark, for three days. On a phone that changes with the time of day it stays plain white or dark grey.
- With Dark chosen on a phone set to light, a light screen flashed at each start, refresh and lock.
- “Opening ExFin…” could start over or vanish suddenly. It is now one movement that fades into the page.
- After the right passphrase, the button changed back to **Unlock** for a moment before ExFin opened. And the fingerprint button came a moment after the rest of the lock screen.
- Some forms opened with a frame around the X.
- On a phone, the two buttons in **A new version of ExFin is ready** stood apart. They are now side by side.

## 25 December 2026: shorter texts, a small i, and a strip in your colour

**New**
- A small **i** beside some headings tells more: hold the mouse over it, or tap it. The pages themselves say less. Warnings, and what happens to your data, stay in sight.
- On Android, the strip below the installed app takes the colour of your design, not one fixed colour. Choose **Light** or **Dark** for it: with Same as device it is plain white or dark grey. Android looks for this about once a day, so it can take a day or two.

**Changed**
- Shorter, clearer texts on most pages.
- If ExFin stays at **Still opening**, the page now also says what helps: close the browser or the app completely, and open ExFin again.
- On a phone, the buttons below a page's title use the whole line, so Shared, People, a group and a person need one line less.

**Fixed**
- On an iPhone with app lock on, refreshing the page asked for the passphrase each time. Now ExFin stays open, as on other devices.
- When the connection dropped just after the first screen, ExFin could stay at “Opening ExFin…” for good. Now it says so and offers **Try again**.
- A minus sign could stand at the end of a line, with its amount on the next.
- On an iPhone, a long press on a button marked its words.
- On a phone, the title of a page with buttons below it was a little higher than the lock and the bell.
- On a phone, a notice with two buttons squeezed its text into a narrow column. The buttons now go below it.

## 25 December 2026: taps you can see, a calmer form, quicker invitations

**Fixed**
- On Android, a square flashed around everything you tapped. It is gone. What you press now lights up softly in exactly its own shape, and fades.
- After saving a plan on Retirement and going to FIRE at once, FIRE could still show the old ages, and saving there brought them back. The same the other way round.
- On a phone, the keyboard no longer jumps up when you add a transaction, a person, an account or anything else. You see the whole form first, and the keyboard opens when you tap a box. A search and a passphrase still open it at once.

**Changed**
- A new transaction starts as an expense with no account chosen, instead of your first one. The same goes for Add several. Without an account it counts as spending or income, but no balance changes. Transfers still suggest two accounts, and Add transaction on an account's own page still uses that account.

**New**
- Someone invited by the administrator of the server can start at once, without asking for an account and waiting for approval. If they were waiting already, the invitation approves them. People invited by anyone else still have to be approved. The page of the person you invited says which it is.

## 25 December 2026: Back and the lock screen, with a form open

**Fixed**
- When ExFin locked while a form was open, it stayed on “Still opening” until you refreshed the page. Now the lock screen comes. Your data was already off the screen.
- After ExFin was loaded again with a form open, as Update now in What's new does, the Back button needed a few extra presses. The same after going to another page from an open form.

## 25 December 2026: no dead spots, no silent waiting

**Fixed**
- In the list of transactions, a tap on one spot of the first one did nothing: an unseen heading for screen readers lay over it.
- A press on a button did nothing if the form moved at that moment, as it does when a phone's keyboard opens or closes. The button is now pressed all the same.
- When another tab of ExFin holds up saving, as a tab that an iPhone has paused can, ExFin says so, and saves once you close that tab. Before, it seemed to do nothing.

## 24 December 2026: every tap counts

**Fixed**
- On a computer, a click on the menu did nothing if the mouse moved slightly while pressing, or right after a form had closed.
- On an iPhone, a button could need several taps: iOS drops a tap made while it is still busy with the one before. ExFin now notices such a tap and presses the button itself. Buttons also show that they are pressed.
- On newer iPhones, the bar above the keyboard could cover the button at the bottom of a form. ExFin now leaves room for it.
- On a phone, a message at the bottom no longer blocks the buttons under it.
- Pressing Save twice in a row could add a group, an activity, a holding or a balance correction twice.
- On Android, the strip at the very bottom of the installed app stayed green, whatever design you had chosen. It is now light or dark, as your phone is. Android changes this by itself some time after the update, which can take a few days.
- On a phone, a button no longer stays lit after a tap, and boxes and buttons reached with a keyboard or a screen reader no longer hide under the bar at the bottom.
- On a phone, all choices in the bars on Forecast and Notifications fit on the screen. On Forecast, “1 year” was hidden on an iPhone. With larger text, a bar continues on a second row.
- On a slow connection, the list of backups in Google Drive could leave out the newest one until the page was opened again. The backup itself was there.
- On some phones, charts and the calendar wrote T for thousand with Indian commas, as in ₹4T. It is always K now.
- A link to a topic in Help shows the topic from its title on, also when it is taller than the screen.
- The Tax page opens faster with many transactions.

## 24 December 2026: people, and a lock that knows when you are away

**New**
- **People**, a page of its own: what each person, landlord, shop or company owes you, and what you owe them. Adding people, invitations and sharing with a friend's ExFin are there now.

**Changed**
- **Shared** has groups, activities, and a list of all bills you share.
- **FIRE** is a part of **Retirement** now. Your data is the same as before, and old links still work.
- With app lock on, ExFin locks by itself after the chosen time without use, also while it is open in front of you. Before, it did so only in the background.

**Fixed**
- Refreshing the page no longer locks ExFin. A new tab, or opening ExFin again after closing it, still asks for your passphrase.

## 24 December 2026: update notes

**New**
- **What's new** beside **Update** shows what a new version brings before you start it, also offline.
- A step-by-step guide for hosting your own copy: `docs/HOSTING.md`.

## 24 December 2026: asking for an account

**New**
- New people ask for an account by signing in with Google. Whoever runs the server gets a notification and approves or rejects them. Meanwhile, and also without an account, ExFin works offline on the device.
- A Buy Me a Coffee button beside the lock at the top of each page.
- The start page links to ExFin's website.

**Fixed**
- The lock button showed the start page for a moment, and the lock page then lost your colours and design.
- On an Android phone, Back on the lock page closes ExFin.

## 24 December 2026: a lock button

**New**
- A lock at the top of every page locks ExFin at once, in all its open tabs. Unlocking brings you back to the same page.
- For whoever runs the server: **Remove** deletes a paused account from the admin page.

## 24 December 2026: notifications on a Mac

**Changed**
- While you are using ExFin, a short message on the page says that something is new in the bills you share.

**Fixed**
- The switch for notifications follows what you allow in the browser at once, without a refresh.
- On a computer, a notification was hidden when the ExFin window was only in sight behind your work, and a second one made no banner while the first was still in the list. Both now show.

## 24 December 2026: fingerprint on Android, faster shared bills

**Changed**
- Splitting a bill by amounts or percent: type what one person owes, and the rest is shared by those you have not typed anything for. What you typed stays as it is.
- Changes to shared bills arrive faster while you are on Shared or Notifications.

**Fixed**
- Fingerprint or face could not be added on Android phones. ExFin now saves a passkey there, because Android gives the key to unlock with only for those.
- After a friend accepted an invitation, the bills could take minutes to appear unless you refreshed the page. They now come by themselves, usually within half a minute, when both have ExFin open.

## 24 December 2026: commas in amounts, net worth by month

**Added**
- Commas appear by themselves while you type an amount. ExFin writes 1,00,00,000 unless you choose 10,000,000 under **Settings**, **Currency**, **Commas in amounts**. The choice holds for every amount on screen, whatever the language of the device.

**Changed**
- Savings is already chosen when you add an account.

**Fixed**
- Net worth by month showed the amount of a new account in every month of the year. An account now counts from the day you added it, or from its first transaction if that is earlier. The chart begins with the first month ExFin knows about.

## 24 December 2026: rupees first

**Changed**
- When you set up ExFin, INR is already chosen as the main currency, and is first in every list of currencies. You can still choose another. If you use ExFin already, your currency stays.

## 24 December 2026: deleting backups

**Added**
- A Delete button beside each backup in Google Drive.

## 24 December 2026: tax, symbols, and several accounts

**Added**
- Tags have symbols, such as 🛒 for Groceries. ExFin picks one that fits the name. On the Tags page you can choose another, type any emoji, or have none.
- One payment can come from several accounts, such as part cash and part card. This works for expenses, income, refunds, loans, settling up, and what you paid of a shared bill. Friends see how much you paid, never from which accounts.
- A Tax page. Give a transaction the tag Tax, or a tag inside it such as Tax / Insurance, and it is gathered there by tax year, with totals and a file for a spreadsheet. It works out no tax.
- When you add an activity or a group, you can add everyone from another group at once.
- Someone who has no part in a bill can have paid it.
- The About page links to ExFin's code on GitHub. The link opens for others once the code is public.

**Changed**
- When several people paid a bill, you type what one of them paid and ExFin fills in the rest. One button says that everyone paid the same.

## 24 December 2026: a public page

**Added**
- The About page has a link to the public page, https://exfinapp.pages.dev, which shows ExFin to others.

## 23 December 2026: smaller and quieter

**Changed**
- Updates load about half as much: 149 KB instead of 277 KB. What did not change is taken over from the version before.
- Photos of receipts take a quarter to a third less room (a fifth on an iPhone), and are as easy to read.
- A window that is only left open asks the server for news every 5 minutes instead of every minute. It asks at once when you are back.

## 23 December 2026: search in the menu

**Added**
- A search box in the menu, below Add transaction, and on phones at the top of More. It finds pages and the options on them, such as “fingerprint” or “currency”, and takes you there.

## 23 December 2026: receipts

**Fixed**
- A receipt could be left out without a word, if you saved the transaction in the moment ExFin was still reading the picture. Saving now waits for it.

## 23 December 2026: a calendar, notifications and reminders

**Added**
- Transactions can be shown as a calendar, for a month or a year. The days are coloured by what you spent on them, or by income and seven other things you can choose. Press a day to see its transactions, or its + to add one.
- A bell on every page opens Notifications: what friends added, changed or deleted in the bills you share, and exactly which values; your own changes; and what is new in ExFin after each update.
- Reminders before a repeating payment is due, when a budget is nearly used or passed, and when a target is not reached shortly before its time is up. If notifications are on for your phone, they also come while ExFin is closed. The server learns only when to wake your phone, not why.

## 23 December 2026: targets, repeating costs, and back to the top

**Added**
- Repeating shows what your repeating payments cost, per week, 2 weeks, month, 3 or 6 months, or year, and how much of it is paid already.
- A payment can repeat every 6 months, or after any number of days, weeks, months or years.
- Targets on the Budgets page: what to save and what to invest each week, month or year, for everything or for one account. FIRE can set your monthly saving target.
- A button that goes back to the top, once you have scrolled down a long page.

**Fixed**
- Bills could stay invisible to a friend for good. It took a rare order of events: you replaced your key twice, after losing devices, while that friend's ExFin was closed, and shared something new in between. The balances of the two of you then differed.
- The bars on the Budgets page fill the whole card. They were squeezed into its middle.
- On wide screens the last two dates under a chart no longer overlap.
- Boxes on the FIRE and Retirement pages stand in line, also when a label takes two lines.
- Sync now could miss a press made just after the Account page opened, because a line above it appeared a moment later and moved it.
- On small phones, the Tags box of a rule has room to type, and no choice of a transaction's type is cut off.

## 23 December 2026: FIRE, and Share backup

**Added**
- FIRE has a page of its own: what to save each month, from your pay, to stop working at the age you choose. It counts inflation, raises, costs, tax, a pension, big expenses and money for emergencies, and plays your plan through 1,000 possible futures with good and bad years. It also shows an example of how to spread your savings, now and later. It replaces the FIRE part of the Retirement page, which used one fixed rule for everybody.
- Share backup: hands an encrypted backup to Files, a cloud app or an email, through your phone's Share button.

## 23 December 2026: backups to a folder

**Added**
- Backups to a folder on your computer, by themselves, in Chrome and Edge. In a folder that Dropbox, OneDrive or iCloud Drive keeps, they are in that cloud too. No account needed.

## 23 December 2026: licence

**Added**
- ExFin has the MIT licence. It is on the About page, with the licences of the parts made by others.
- The About page can show a Buy Me a Coffee link, once whoever runs the server sets one.

## 23 December 2026: the Update button

**Fixed**
- With ExFin open in two tabs or windows, pressing Update in one left a button in the other that did nothing. It now opens the new version there too.
- Update sometimes did nothing: the notice went away and the version before stayed. It happened to a device that looked for an update in the moments while a release was still spreading, and got the old page with it. ExFin now checks that both belong together before it offers the update.

## 23 December 2026: questions from an AI app

**Added**
- Ask an AI app, such as Claude, about your money. A small program on your own computer reads your newest backup and answers over MCP. It can only read. See "Ask an AI app about your money" in the README, also for what the AI company gets to see.

## 23 December 2026: designs, colours and a calendar

**Added**
- 15 more designs besides ExFin's own, each after a well-known idea about design: Human Interface, Material, Fluent, Yaru and Vanilla, Less but better, Industrial, High craft, Swiss, Skeuomorphic, Flat, Web brutalism, Neo-brutalism, Bento, Glass and Digital garden. Choose under Settings, Design and colours. Your other devices follow.
- All 348 colour combinations from Sanzo Wada's book, with a search by number or colour name. They work with every design, in light and dark. A colour is made darker or lighter where text on it would be hard to read.
- Find: Ctrl and K, or Command and K on a Mac, goes to any page, adds an entry, searches transactions or changes the design.

**Changed**
- The logo in the app and in the browser's tab takes your colours, and in dark its coin and slice change places. The icon on a home screen stays green.
- Light or dark, and colours, moved from Settings to a page of their own, Appearance.
- Dates open ExFin's own calendar, in your colours and design. In Chrome on a computer you can still type a date.
- Splitting an amount across tags: a line without an amount gets what is left, and a line can be removed.

**Fixed**
- Split across several tags: the box for the tag was squeezed to almost nothing, and its list was cut off.

## 23 December 2026: notifications

**Added**
- Notifications: hear when a friend adds or changes a bill you share, also while ExFin is closed. Turn them on under Account, on each device. They never say who or how much. On an iPhone they need the installed app.

**Fixed**
- Deciding against a receipt photo no longer pushes the form out of place, with its title and Close button out of reach.

## 23 December 2026: faster first load

**Changed**
- ExFin opens faster the first time: about 1.5 instead of 2 seconds on a slow phone connection. The other screens load in the background. In Chrome, a first visit also downloads about half as much.

## 23 December 2026: activities and Help

**Added**
- Help, in the menu and on the first screen: how to do things, what ExFin can’t do, and how it is built, with a search.

**Changed**
- Trips are now called activities, because they can be anything you do together: a trip, a birthday, a course. Trips you already have stay as they are.
- On phones, the list of transactions is called History instead of Activity.

## 23 December 2026: version 1.1.0

**Added**
- A new Home page: net worth, how much it changed since last month, and this month's income, spending and what is left are together at the top. Below are buttons to add an expense, income, shared bill or transfer straight away.
- Four sets of colours to choose from in Settings: green, blue, russet and plum. Each is a combination from Sanzo Wada's A Dictionary of Color Combinations (Japan, 1933).
- A new first screen that says what ExFin does, and an About page with its promises, logo and colours.
- Basic or everything: Basic leaves forecast, investments, retirement and rules out of the menu. You choose when you start, and can switch in Settings. Nothing is deleted. If you already use ExFin, everything stays visible.
- Internet and sync, in Settings: sync by itself, sync only when you press Sync now, or work offline. Each device has its own choice. Home shows how many changes are waiting.
- Version, in Settings: which version you have, and a button to look for a newer one.
- Trips: a group with dates and a budget for all of you. Shows what is left, what each day cost, and what your own part went to. Friends who share the trip in ExFin see the dates and budget too. A group you already have can be made a trip.
- A copy of a trip or group for people without ExFin, as a PDF or as a web page in one file. It has all bills, everyone's part and who pays whom, but none of your accounts, tags, notes or receipts.
- Insights: how much of your income you keep, how long your money would last, where you spend most, and payments that keep coming back, such as subscriptions, with their cost in a year.
- Retirement: when you could stop working (FIRE). Shows the amount that is enough, at what age you reach it, and how spending less, spending more or saving more changes that.
- Investments: the return in a year, dividends, the largest holding, what a fall in prices would cost, and how far you are from the mix you aim for. All prices can be updated together.
- GST records for businesses in India, if you turn them on in Settings: rate, invoice and GST number on incomes and expenses, totals for a month, quarter or financial year, and a file for your accountant.
- Sign-in history on the Account page: every sign-in in the last 180 days, also ones that did not get past the recovery words. Device names are encrypted, and no places or addresses are kept.
- For whoever runs the server: a page with how much it is used, a switch to close it for maintenance with a message, a switch for new accounts, and pausing an account. It shows no names, addresses or amounts.
- Fixed: after deleting an account from the Add this device screen, the page could go on showing it.
- The server refuses anyone who sends far more requests than ExFin needs.
- A page called Your data: where your data is at this moment, who can read it, what the server knows, and how to take it out or delete it.
- ExFin can be hosted without Cloudflare: with Docker, or with Node alone.
- An animation while ExFin opens or fetches your data, shown only if that takes a moment.

**Fixed**
- Sync now on the Account page responds as soon as it is pressed.
- On an iPhone, Back sometimes went one page too far after a form had opened another page, for example with Make a rule.

### 22 December 2026

**Added**
- Receipts: take a photo with the phone's camera, crop and turn it, and look at it again inside the form. Photos are made much smaller before they are saved, and the place and time added by the camera are left out.
- Code documentation. Every file and everything it offers to the others has a comment that says what it does, and `npm run docs` turns them into pages you can browse and search.

**Changed**
- Google Drive backup now belongs to your account, not to one device. Connect once, and every device you sign in on uses the same connection, schedule and last backup. ExFin asks for it straight after your account is made, and you can refuse. Turning it off, or connecting again after Google ended it, also counts for all devices.
- One device makes the backup for all of them. It first fetches what the others have changed, and a new device makes none until it has everything.
- Erasing one device no longer ends the Google Drive access of the others. Reporting a lost device does end it, so that the lost device can't reach the backups.

**Fixed**
- When Google had ended ExFin's access to your Drive, the Backup page still said Connected. It now says that access has ended and backups have stopped, with a Connect again button. The reminder on the other pages also says that backups have stopped.

## Released 16 December 2026

The Google Drive changes were published on 14 December, the running totals on 16 December.

### 14 December 2026

**Changed**
- Google Drive backup needs no setup any more: press Connect and allow access. ExFin offers it after you sign in.
- Connecting makes the first backup straight away and turns on daily backups. They now really run by themselves: Google access is renewed without asking you.
- The server keeps a running total of each account's records instead of counting them all for every new one. An account with many records no longer uses up the free plan's daily allowance.

**Fixed**
- The limits on records in an account and in a shared space could be passed by a changed copy of the app that called a new record an edit.

## Released 14 December 2026

First published, at https://exfin.pages.dev. Google login was turned on the same day. It holds everything below.

### 14 December 2026

**Added**
- Forms ask before they discard what you entered, for Back, Escape and the X (`a527ab2`).
- Documents: this list, a [README for the tests](tests/README.md), and every feature, the design and the implementation in the [main README](README.md) (`dc16403`).

**Changed**
- The Android icon has more space around it (`a527ab2`).

**Fixed**
- In the app on an iPhone's Home Screen, the bar above the keyboard could cover the save button.
- In that app, a new version could start late without the Update button being shown.
- In Safari, pressing a tag or a friend in the suggestion list chose nothing (`a527ab2`).
- ExFin stopped saving when an iPhone had paused another of its tabs (`933d03a`).

### 13 December 2026

**Added**
- New keys when someone leaves a group or a device is lost (`f0ca8f1`).
- Bills shared with friends, who can see and edit them (`3878604`).
- Google login, and sync between your own devices (`25a06ab`).
- Encryption of everything on the device and in every backup, 12 recovery words, and app lock (`a7ab5b3`).
- The first version: accounts, transactions, shared bills, budgets, repeating entries, forecast, insights, investments, retirement, rules, import and export, and backup to Google Drive (`81055db`).

**Changed**
- Data saved by version 1.0, which was not encrypted, is moved into encrypted storage by itself (`a7ab5b3`).

**Fixed**
- The flaws found in the [security review](docs/SECURITY-AND-STRUCTURE-REVIEW.md), A1 to A12 (`81055db`, `a7ab5b3`).
