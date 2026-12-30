# Tests

How ExFin is tested, how to run the tests, and how to add one. About the app itself: [main README](../README.md).

There are two sets:

| Set | Folder | Tests | Time | What it does |
|---|---|---|---|---|
| **Unit tests** | `tests/` | 413 | 10 seconds | Runs the calculations, encryption, sync and server code directly, without a browser |
| **Browser tests** | `e2e/` | 721, plus 55 that don't apply | 20 minutes | Uses the whole app in real browsers, as a person would |

## Run them

You need Node.js 22.13 or later, Google Chrome, and `npm install` done once. The first browser run also downloads Wrangler, Cloudflare's tool for running the server.

| Command | What it runs |
|---|---|
| `npm run check` | Formatting, type checks and unit tests. **Run it before every commit** |
| `npm test` | Unit tests only |
| `npm run test:e2e` | Builds the app, then runs the browser tests at desktop, Android and iPhone size |
| `npx vitest run tests/core.test.ts` | One file of unit tests |
| `npx playwright test -g "split a bill"` | Browser tests whose name contains these words. Run `npm run build` first |
| `npx playwright test --project=desktop` | One screen size: `desktop`, `android` or `iphone-size` |

`npm run format` fixes formatting. The browser tests start their own servers on ports 5196, 5197 and 5198. **If something already runs there, they use it**, so stop an older copy first.

No account, password or internet service is needed. Google sign-in and Google Drive are replaced by stand-ins, and the server runs on this computer with an empty database each time.

### By themselves, on GitHub

`.github/workflows/tests.yml` runs everything on each push: formatting, types, unit tests, comments in the code and known security problems in one job, and the browser tests in four more, one for each screen size and one for Safari's engine. It holds no secrets and publishes nothing.

- **See the result:** the **Actions** tab of the repository, or the tick or cross beside a commit. GitHub can email you when a run fails.
- **When a browser test fails**, the run keeps its pictures for 7 days, at the bottom of its page. A test that fails once and then passes is listed as **flaky**: worth a look, but it does not fail the run.
- **Cost:** a private repository gets 2,000 free minutes a month on GitHub's free plan. The five jobs run at the same time, but each one's minutes count. A run takes about 9 minutes and uses about 26 of them. A newer push stops the older run of the same branch.
- **To change the file**, your GitHub login needs the `workflow` permission: `gh auth refresh -s workflow`.

### Safari's engine

Needs about 300 MB, once:

```bash
npx playwright install webkit
```

```bash
E2E_WEBKIT=1 npm run test:e2e
```

### Real Chrome on Android

Start an emulator or connect a phone, and wait for its home screen. The emulator on the original computer is called `exfin`:

```bash
~/Library/Android/sdk/emulator/emulator -avd exfin -no-snapshot
```

```bash
npm run build && ADB=~/Library/Android/sdk/platform-tools/adb E2E_ANDROID=1 npx playwright test --project=android-device --workers=1
```

**This erases what ExFin has stored** at `localhost:5197` and `localhost:5198` in that phone's Chrome. A new emulator also needs this once:

```bash
adb shell am set-debug-app --persistent com.android.chrome
```

On a new emulator, first wait until Google Play has finished its updates: Chrome closes when Google Play services is updated. Choose "No thanks" if Chrome asks to send notifications.

To run the tests again on the same phone, first delete the files the last run left in Downloads. Otherwise Chrome asks "Download file again?" and the test waits for nothing.

### Try it by hand

`npm run local` runs the app with its server at http://localhost:5197. Type any address at the stand-in for Google to be that person. Use a private window to be a friend.

To test the server for hosting ExFin yourself in place of Cloudflare's, build both and leave the server running in one terminal, then run the account and sharing tests in another. They use the server that is already there.

```bash
npm run build && npm run build:server && node e2e/local.mjs --fresh --node
```

```bash
npx playwright test account sharing --grep-invert @alone
```

## What is covered

### Unit tests

| File | Tests | Covers |
|---|---|---|
| `core.test.ts` | 41 | Splits, balances, budgets, forecast, repeating entries, rules, statement formats, currencies |
| `share.test.ts` | 30 | Bills shared with friends: who sees what, two people changing one bill, leaving, new keys, false data from a friend or the server |
| `worker.test.ts` | 7 | The offline worker: where Chrome and Safari get the page from, the way back from Google, files that the browser has thrown away, and when a version starts without being asked |
| `sync.test.ts` | 31 | Login and sync: offline work, lost replies, a server that tampers or goes back in time, stolen sign-ins |
| `crypto.test.ts` | 18 | Recovery words, app lock, staying open on a refresh, nothing readable on disk, moving data from version 1.0, several tabs. Also the [rules about folders](../README.md#folders) |
| `backup.test.ts` | 18 | Backup files, restoring, undo, Google Drive, old formats |
| `stress.test.ts` | 12 | Thousands of random bills, dates, currencies and files, checked against rules that must always hold |
| `review.test.ts` | 12 | Flaws found in the [security review](../docs/SECURITY-AND-STRUCTURE-REVIEW.md), by their number there |
| `admin.test.ts` | 13 | Sign-in history, limits on requests, closing the server, pausing an account, and that the figures name nobody |
| `planning.test.ts` | 17 | Insights, financial independence, investment returns and mix, GST |
| `targets.test.ts` | 5 | Any repeat interval, what repeating payments cost, and targets for saving and investing, without counting money twice |
| `heat.test.ts` | 2 | The calendar's value for each day, and how strong its colour is |
| `notices.test.ts` | 14 | Reminders, what is noted on which device about whose change, and waking a device at the right time, once |
| `help.test.ts` | 3 | Every button and page the Help page names exists; its links and search |
| `places.test.ts` | 3 | The search in the menu knows every page, finds pages and their parts, and leaves out what is hidden |
| `push.test.ts` | 9 | Notifications: who gets one and who doesn't, that they say nothing, and that a stolen database can't send any |
| `accounts.test.ts` | 8 | One payment from several accounts, symbols of tags, and the tax years and totals of the Tax page |
| `joint.test.ts` | 16 | Joint groups: whose spending a bill is, parts, debts, three people through the server, older versions, false data from a friend |
| `jointaccounts.test.ts` | 25 | Joint accounts: balances, net worth, spending and income in three ways, transfers in and out, imports, what others see and never see, random work by two people on three devices |
| `jointbudgets.test.ts` | 22 | Joint budgets: categories beside my own tags, limits and targets that are the same for everyone, two changes at once, what a friend from outside never sees, random work by two people |
| `jointrepeats.test.ts` | 28 | Repeating payments of a joint group: whose they are, my part of them, added once by whichever device is first, two changes at once, stopping, leaving, an account that goes, old backups, false data, random work by two people on three devices |
| `jointinvestments.test.ts` | 21 | Investments of a joint group: my part and the whole, buying, selling and dividends, targets, two changes at once, deleting and Undo, moving a holding between accounts, an account of mine made joint, leaving, old backups, false data, random work by two people on three devices |
| `jointactivities.test.ts` | 18 | Joint groups in an activity: what one family owes the other and what each owes its own people, joining and leaving, by the number of people, two families that join at once, older versions, false data, random work by four people of two families |
| `trip.test.ts` | 5 | Dates and budgets of activities, and the copies as PDF and web page |
| `node.test.ts` | 6 | The server for hosting ExFin without Cloudflare |
| `mcp.test.ts` | 13 | Questions from an AI app: right figures, what is never given out, old and new versions of MCP, wrong words, damaged files |
| `photo.test.ts` | 4 | Receipt photos |
| `looks.test.ts` | 12 | The book of colours, readable text in all 348 combinations, also on the calendar’s colours, the designs, and the colour of the strip |

Helpers: `helpers.ts` (sample records), `vault.ts` (a fresh encrypted database), `server.ts` (the real server code, a stand-in for Google, and as many devices as a test needs).

### Browser tests

| File | Covers |
|---|---|
| `flows.e2e.ts` | Everyday use: accounts, transactions, splits, groups, budgets, rules, repeating, search |
| `platform.e2e.ts` | Screen sizes, accessibility, offline use, installing, updates, Back button, keyboard, hostile text, crash screen, 10,000 transactions, every design and the colours, the strip below the installed app and its status, Back on Home, movement, held buttons, a start with missing files, the start picture for iPhones, the small i, Find, the search in the menu |
| `data.e2e.ts` | Import, export, backup, restore, Google Drive, the backup folder, the Share button |
| `security.e2e.ts` | App lock, fingerprint (simulated), moving from version 1.0, two tabs |
| `account.e2e.ts` | Sign-in, two devices, losing a device, deleting the account |
| `sharing.e2e.ts` | Two people with two browsers: invite, edit, conflict, groups, two families in one activity, leaving |

Helpers: `helpers.ts` (common steps such as adding an account), `local.mjs` (the local server and the stand-in for Google).

**Every browser test also fails if the page logs an error or crashes**, whatever the test was about.

## Latest results

Last full run on the computer, the emulator and the simulator: 30 December 2026, on version 1.1.0 with everything in the [change log](../CHANGELOG.md), joint groups, joint accounts, joint budgets, repeating group payments, joint investments and families in an activity included.

| Where | Passed | Skipped | Failed |
|---|---|---|---|
| Unit tests | 413 | 0 | 0 |
| Chrome at desktop, Android and iPhone size, and Safari's engine | 721 | 55 | 0 |
| Android 16 emulator, real Chrome | 165 | 23 | 0 |
| iPhone 17 simulator (iOS 27.3), real Safari | 168 | 27 | 0 |

**What the check after publishing on 30 December found:** a fault that had been live since 28 December, and that no test had noticed. The protection against a blank page (see below) tells the browser where the page is kept, so that it needs no offline worker. Once Safari has been closed completely, it finds nothing there. So ExFin did not open without a connection, and Safari did not look for new versions any more. It showed when a device with the version of 28 December was updated on the published site, and then every time, in Safari's engine and in real Safari on the iPhone simulator. All tests until then had kept the browser open. Now Safari asks the server and the offline worker at the same time and takes the first answer, and the page itself looks for a new version. With Safari's own signal for low memory at the moment of opening, the page stayed blank 1 time out of 19 on the iPhone simulator, and 12 out of 27 without any protection. A first repair, which used the old way only while the worker runs, was given up after this trial: 5 out of 6. Devices with entries on each published version were then updated to this one, and all 14 kept their entries, showed the new version and opened without a connection. Two tests watch this: one closes the browser completely, opens ExFin without a connection and then finds a new version, and the other opens a page that is newer than the one kept for offline use. With the old code the first one fails in Safari's engine. Real Safari on the simulator, closed completely and opened without a connection, showed a white page with the published version, and ExFin with this one. The older tests of **Update** only changed `sw.js`, while the page stayed the same. For the new code that is the same version, so they now serve one with file names of its own, as every real version has.

**What the check of 26 December found:** ten faults, all fixed. The first three were seen in daily use, on real devices.
- In the design Skeuomorphic, the bar at the bottom of the installed app was see-through.
- On a tablet, the page began under the clock.
- In the design Digital garden, a thick dashed box lay around accounts, and links had a wavy line.
- When the file with the styles failed to load at the start, the page could stay plain.
- On a narrow phone, the amount on a day of the calendar was cut off.
- The hint in the search box was cut off on a phone.
- On the page About, the headline had little room on a phone.
- Small buttons and links took a tap only on their drawn shape.
- After Erase everything, the first page showed for a moment and ignored a tap.
- In the installed app on Android, Home opened where it had last been scrolled to.

**How the runs are counted:** on the computer, all passed in the full run. On Android and on the iPhone, one test each failed in the full run, and both times the test was at fault, not ExFin. One opened a second window, which Chrome on Android does not let the tests do. The other counted how often a page loaded, and on the iPhone the message about the first load came too late. Both were corrected and then passed each time: 8 out of 8 on Android, 3 out of 3 on the iPhone, and in all four setups on the computer. With ExFin broken on purpose, the second one failed 3 times out of 3, as it should.

**What the runs of 28 December found** before the last ones passed completely:
- The test server took no more new accounts. All tests together now sign up more than 100 people, so it takes 1,000.
- The test of quick presses looked for the new page after a twentieth of a second. That was too soon on a busy computer, though the press had counted. It now waits up to a second.
- In Safari's engine, the page once did not come back from the stand-in for Google. This was **a real fault**, found by chance. When memory runs low, Safari stops the offline worker in the middle of its answer, and the page stays blank. Sending Safari its own signal for low memory at that moment shows it: 9 of 42 returns stayed blank on the computer, and 9 of 9 on the iPhone simulator. Opening ExFin from another website stayed blank 6 times out of 13. So the browser was told to open the saved page without the worker, and the server answers after Google: 0 of 96, 0 of 27 and 0 of 13. The first of the two had a side effect in Safari, see 30 December above. The report of a failed test now also says what is left of the worker's files.
- On the Android emulator, a test went on to the next page while a form was still closing, and another deleted a folder while ExFin wrote into it. Both now wait.
- The test of cropping a receipt measured the photo while its window was still sliding open. It now waits too.
- The test of the server's limits failed once, because the server counts by the minute on the clock and the test ran over the end of one. It now waits for the next minute when that is near.

**The run on the computer of 27 December found** one fault, now fixed: in Safari's engine, a mouse that rested where the answers of Find appear chose the one below it. The test of Find failed 2 times out of 20 with the old code, and 0 out of 20 with the new one. A test of its own now watches this: it failed 12 times out of 12 with the old code.

**The check of 25 December found** six faults, all fixed: a page that loaded again by itself after a file had failed, an empty page right after an update, menus of Safari, Chrome and Windows for a button that is held, and a last row of the screen in another shade without a graphics card.

**On the Android emulator on 25 December:** Back on Home and the swipe from the edge close the installed app, and the status of the strip is shown. For this, a stand-in takes the place of an installed app, because only Google can sign a real one. So the tests get the answer “Up to date” from a simulated browser. After publishing, it was seen on a real phone too.

A temporary tool runs these tests in Safari. It is not part of this project, so the run cannot be repeated with a command from here. It taps by script, not with a finger. Of the 25 skipped tests, some are left out from the start: they need a second tab side by side, a hardware keyboard, or something Safari does not have. The others were tried and cannot pass with that tool: they need a mouse pointer, a clock that can be set, the setting for less movement, a download, a click that Safari itself makes, or a page without the tool's own script. They pass in Safari's engine on the computer wherever they apply. Three of those things were done by hand instead, with real touches: a pressed button lights up in its own shape, the calendar closes when its button is pressed again, and a held button opens what it says.

**On Android** the held button needs a real finger. It was done by hand, see below, and is skipped there.

**After a jam in Safari:** the temporary tool erased ExFin's storage many times in a row, and once Safari never finished doing so. ExFin then showed "Still opening" until Safari was closed completely. It was not seen in normal use. The page now says that this helps.

**Three failures without an explanation.** "app lock: refreshing the page does not lock it" (`android-device`) stopped once on 27 December, in one of ten rounds on the emulator: the part of ExFin that makes it work offline was not ready within two minutes. It was ready every time in all later tries: 60 fresh starts, 45 rounds of the same test and 159 of the moment between two tests on the emulator, and 240 of those on the computer. The cause is not known. If this happened to a person, ExFin would work, but not without a connection until it is opened again.

"A new transaction starts as an expense" (`iphone-webkit`) failed twice around midnight on 25 December, each time as the first test of a run beside three others. The currency chosen on the first page was lost, because the page had loaded a second time, 5 seconds after the first. The same test then passed more than 100 times, and the first page alone kept the choice in more than 250 starts. The cause is not known. It is not a file of the start that fails, comes late or hangs, not the automatic lock, and not the start picture: each of these was tried. It was never seen on GitHub or in real Safari. Nothing that was saved can get lost by it. When a test fails, the report now says how often its page was loaded. On 28 December it happened once more, to "login: two devices stay in step": the page loaded a second time after 3 seconds, again in the first test of a freshly started engine. No file had failed. It did not come back in 84 fresh starts beside busy browsers, nor in 48 runs of that test, 24 of them with Safari told that memory is low. So the cause is still open, but it does no harm any more: the first page now keeps what was chosen on it when it is loaded again, and a test watches that.

"login: two devices stay in step" (`iphone-webkit`) has stood still a few times for 8 seconds after pressing Continue on the stand-in for Google, and then passed every time when it was run again, last 18 times out of 18. The server had answered within a second. The cause could be the stand-in or the browser engine. "login: a lost device is shut out by a new key" stood still on the same page for 20 seconds in the full run of 27 December, and then passed 24 times out of 24 with six at a time.

**Why tests are skipped:** each needs something that browser doesn't have, such as a simulated fingerprint reader, a phone menu, or a second separate browser.

**By hand, with real taps:**
- iPhone simulator, on 27 December, in Safari: Start, the form for a transaction, a tap just below a small button, the date calendar and the small i with a tap beside them, the plus on a day of the calendar, saving with the keyboard open, and held buttons. All worked, but a button held for two seconds opened nothing. A recording of what Safari reports showed why: after about a second it makes no click any more. Fixed the same day, and tried again with Start, a button in the bottom bar and a checkbox held for two seconds, and the round button held for four.
- iPhone simulator, on 25 December, as an app on the Home Screen: starting, starting in the middle of an update, updating, the lock screen and its keyboard, unlocking, forms with the keyboard open, held buttons, a design with a floating bar, and the change from light to dark. The start and the press on a button were filmed and looked at picture by picture. This found two faults, both fixed: the app could stay on a bare page after an update, and a held button brought up Safari's preview.
- iPhone simulator, on 25 December: setting up, the form for a transaction with its keyboard, an amount with commas and Backspace, the calendar, and a held button.
- iPhone simulator, on 23 December, version 1.1.0: setting up, the Your data page, adding an account, and an expense with a photo from the gallery, cropped by dragging a corner.
- Android emulator, on 25 December, with touches of `adb shell input swipe`: a button in the bottom bar, a tile and the round button, each held for a second or more. Each lit up, brought up no menu, and opened what it says when it was let go. A script in the browser can't do this on a phone, because Chrome makes no long press of its touches.
- Android emulator, on 14 December at `a527ab2`: installed from Chrome with its icon, updated, used in flight mode, restarted, all pages opened, Back button.
- The published site on the Android emulator, on 14 December, without signing in: 38 browser tests passed in real Chrome and 5 were skipped. The update test failed because it edits a file on this computer, so it cannot apply there. One other failed once through a fault in the test, since fixed. By hand in the installed app: adding an expense, the question before discarding, restarting in flight mode, and reaching Google's page for login and for Drive.
- iPhone simulator, on 14 December: ExFin added to the Home Screen with its icon, typing, the question before discarding, signing in with the stand-in for Google, updating, and opening with the server off. This found two faults, both fixed: see the [change log](../CHANGELOG.md).

## Not tested

- Restoring from real Google Drive, its renewal after an hour, and syncing two devices or sharing bills through the published server. (On 14 December the published site was checked without an account. One real Google sign-in and one real Drive backup there worked.)
- Real phones, and real fingerprint or face readers.
- Whether a person outside the project can break the security.

## Add a test

1. **A calculation or rule:** add it to the matching file in `tests/`. Try the awkward values: zero, odd pennies, the 31st, a currency without decimals.
2. **Something people do on screen:** add it to `e2e/`. Start with `start(page)` and use the helpers. Find things by their visible name, as a person would, for example `getByRole('button', { name: 'Split a bill' })`.
3. **A bug:** write the test first and see it fail, then fix the bug.
4. If the test needs the computer to itself, add `@alone` to its name.

Never use real names, accounts or keys. Addresses end in `@example.com`.

### Finding out why one failed

- The message names the line. A browser test also saves a picture in `test-results/`.
- Add `--headed` to watch the browser, or `--debug` to go step by step.
- `ROUNDS=400 npm test` makes the random test with three friends and four devices longer.
- The random tests in `stress.test.ts` use the same numbers every time, so a failure repeats. Those in other files use new ones, so run them several times.
