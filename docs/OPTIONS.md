# Other backup places, other logins, and peer-to-peer

Compared on 23 December 2026. Only the folder on the device and the Share button are built. Prices and rules were found by searching the web, partly in other people's summaries. **Check a company's own page before relying on one.** Rows marked * are from general knowledge and were not looked up.

## Backup places

Today: Google Drive, a folder on the device, and a file you download.

| Place | Costs you | Account at a company | Works on | Work | Notes |
|---|---|---|---|---|---|
| **1. A folder on the device** | Nothing | None | Chrome and Edge on a computer, and newer Chrome on Android. Not Safari or Firefox | Small | Choose a folder once; ExFin puts each backup there. If Dropbox, OneDrive or iCloud already keeps that folder, the backup is in that cloud too. Also gives the [AI connection](../README.md#ask-an-ai-app-about-your-money) fresh data. **Built.** Chrome can [remember the permission](https://developer.chrome.com/blog/persistent-permissions-for-the-file-system-access-api) if the person allows it on every visit |
| **2. The phone's Share button** * | Nothing | None | iPhone and Android | Small | **Built.** Save to Files, iCloud Drive, or any app. By hand each time |
| 3. OneDrive | Nothing found | Microsoft, as a developer | Everywhere | Medium | Can be limited to a folder of ExFin's own. To find out: whether personal accounts can use that, and what Microsoft now asks of new developers |
| 4. Dropbox | Nothing found | Dropbox, as a developer | Everywhere | Medium | A folder of its own too. Once 50 people have linked it, Dropbox must approve ExFin within two weeks, or nobody new can link |
| 5. Nextcloud and other WebDAV * | Nothing | None | Everywhere | Large | Such servers usually refuse requests from other websites, and ExFin's security rules only allow addresses known in advance |
| 6. iCloud directly * | About $99 a year | Apple, as a developer | Everywhere | Large | The Share button gets there for free |

**Suggestion:** 1 and 2, which are built. Together they reach nearly every cloud, with no company to ask.

## Logins

Today: Google. A login only says who someone is. The 12 words stay necessary with every one of them, because no login may open the data.

**What makes this more than a button:** a friend is invited by email address, and only someone who proves that address can accept. A login that gives no proven address needs another way to invite. And one person with two logins must not end up with two accounts by accident.

| Login | Costs you | Account at a company | Gives an email address | Work | Notes |
|---|---|---|---|---|---|
| **1. Microsoft** * | Nothing | Microsoft, as a developer | Yes | Medium | Most like the one for Google. Only for personal accounts at first: in company accounts, an administrator can put in any address |
| **2. Passkey** (fingerprint, face or device PIN) * | Nothing | None | No | Medium | No company learns that someone uses ExFin. Belongs to one web address, so choose your own address first if you want one |
| 3. Telegram | Nothing | Telegram, a bot | No, but a proven **phone number** if the person agrees | Medium | The free way to a phone number. Only for people who use Telegram |
| 4. GitHub * | Nothing | GitHub | Yes | Small | Mostly for programmers |
| 5. Code by email * | Nothing for small numbers | A company that sends mail, and in practice your own web address | Yes | Medium | Works for everyone |
| 6. Apple * | About $99 a year | Apple, as a developer | Yes, sometimes a stand-in | Medium | |
| 7. Phone number, code by SMS | **Every message** | Google Firebase or another sender | No | Medium | See below |

**Suggestion:** Microsoft, then passkeys.

### Is login with a phone number and a code possible without extra cost?

**Not dependably.** Every SMS has to be paid by someone.

| Way | Price found | Catch |
|---|---|---|
| Firebase (Google) | First 10 messages a day free, then about $0.07 each to India | Needs a payment method on file. The free part is per day: 50 people on one day cost about $2.80, and tries that fail or repeat count too |
| WhatsApp code | About ₹0.12 each for a business in India, plus tax and the provider's fee | A business account at Meta, and a payment method |
| Telegram | Nothing | The person needs Telegram |

Other reasons to leave SMS out:

- **Fraud:** programs request thousands of codes to numbers that earn money from them. Whoever runs ExFin gets that bill.
- **Safety:** someone who takes over a phone number gets the codes. The 12 words would still protect the data, but they could delete the account on the server.
- **Privacy:** ExFin's server would have to pass on phone numbers, which it does not have today.

## Peer-to-peer

Two devices talk directly, and the data does not pass through ExFin's server.

**Tried on 23 December 2026:** two Chrome windows on one computer, under ExFin's own security rules, connected directly and passed 5 MB in 5 seconds. **Not settled:** Safari's engine did not connect. A question from macOS was open at the time, so this may be a permission and not the engine. Two real devices, and two different networks, were not tried.

| Use | Worth it? |
|---|---|
| **A. Copy everything to your other device,** without an account | Yes. Useful for people who don't want to sign in at all. Both devices are in your hands, so being online together is no problem |
| B. Keep two devices in step without the server | Partly. Only while ExFin is open on both |
| C. Share bills with friends directly | No. Both have to be online together, each sees the other's internet address, and the server can't read the bills anyway |

**How A would work:**

1. The old device shows a QR code and a short number. The new one scans or types it.
2. The devices need to find each other once. ExFin's server passes on two small sealed notes, and deletes them after a few minutes. No login is needed, so requests must be limited.
3. They connect directly. The code from step 1 also proves that nobody is in between.
4. The old device sends one encrypted backup. The new one checks and restores it as it does today.

**Costs:** nothing on the same Wi-Fi. Across networks, a service has to tell each device its own outside address: Cloudflare has a free one, which then sees that address. Some networks allow no direct connection at all. A relay would solve that, and Cloudflare's has a free amount, but its pages disagree on when it applies. Without a relay, ExFin would say so and offer the backup file.

**Work:** large, compared with the rest of this page. **Suggestion:** first try Safari and two real phones. Build A only if they connect.

## Sources

- SMS: [Google's price table](https://cloud.google.com/identity-platform/pricing), [Firebase limits](https://firebase.google.com/docs/auth/limits), [Firebase plans](https://firebase.google.com/docs/projects/billing/firebase-pricing-plans)
- WhatsApp: [Meta](https://developers.facebook.com/docs/whatsapp/pricing), [a comparison](https://www.authgear.com/post/whatsapp-api-pricing)
- Telegram: [login](https://core.telegram.org/bots/telegram-login)
- Folder on the device: [which browsers](https://caniuse.com/mdn-api_window_showdirectorypicker)
- OneDrive: [app folder](https://learn.microsoft.com/en-us/graph/onedrive-sharepoint-appfolder)
- Dropbox: [developer guide](https://www.dropbox.com/developers/reference/developer-guide)
- Cloudflare: [finding addresses and relaying](https://developers.cloudflare.com/realtime/turn/faq/), [prices](https://developers.cloudflare.com/realtime/sfu/pricing)
- Buy Me a Coffee: [countries](https://help.buymeacoffee.com/en/articles/6258038-supported-countries-for-payouts-on-buy-me-a-coffee)
