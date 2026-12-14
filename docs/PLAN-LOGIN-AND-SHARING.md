# Plan: login, encryption and shared bills

Status (14 Dec 2026): **phases 0 to 3 are built**: encryption on the device and in backups, recovery words, app lock, Google login, sync between your own devices, and bills shared with friends. Phase 4 is open. Where the result differs from this plan, see the two lists of differences in section 9; the [README](../README.md#sharing-bills-with-friends) describes what exists. You chose Google only, so there is no email sign-in and no domain name is needed. Known weaknesses in this plan and in today's app are in [SECURITY-AND-STRUCTURE-REVIEW.md](SECURITY-AND-STRUCTURE-REVIEW.md).

## 1. What you asked for, and the answer

| You asked for | Plan |
|---|---|
| Sign in with email or Google | Email with a 6-digit code (no password to steal), or Google. Both can open the same account. |
| Everything encrypted; a hack must not leak information | Data is encrypted on your phone or computer **before** it is sent. The server never has the key. A stolen database contains no readable bills, names, amounts or receipts. Section 3 lists what it does reveal. |
| Encrypted backups | Always encrypted, no option to turn it off. |
| Add someone's email, and bills with them appear in their account | Add the email and send them a link once. After they accept, existing and future bills with them appear automatically. |
| They can edit bills you added | Yes. Every connected person in a bill can edit or delete it. Changes show who made them and can be undone. |

### The one thing to understand first

Signing in proves **who you are**. It cannot unlock encrypted data: if Google or an email code were enough to decrypt, then whoever controls the server could decrypt too. So there are two separate things:

1. **Sign-in**: Google or an email code. Easy to recover.
2. **Recovery key**: 12 random words made on your device, shown once, for you to write down. The server never sees them.

Day to day you use neither: a device you have already set up stays unlocked or opens with your fingerprint or face. You need the 12 words only to set up a new device when no old one is at hand, or to open a backup.

**The cost:** if you lose every device and the 12 words, nobody can recover the data. That is what "a hack cannot leak it" requires.

## 2. Architecture

```mermaid
flowchart LR
  subgraph A["Your device"]
    UI[ExFin screens] --> M[Data in memory]
    M --> C[Encrypt / decrypt]
    C --> L[(Encrypted local storage)]
  end
  C <-->|encrypted records only| S[ExFin server on Cloudflare]
  S --> D[(D1 database + R2 receipts)]
  C -->|encrypted file| G[Your Google Drive]
  subgraph B["Friend's device"]
    C2[Encrypt / decrypt]
  end
  S <-->|encrypted records only| C2
```

| Part | Choice | Why |
|---|---|---|
| App | The current one | Its calculations and screens stay |
| Server | Cloudflare Pages Functions, at `/api` on the app's own address | Already our host; same address means strict cookies and no cross-site access |
| Database | Cloudflare D1 | Small encrypted rows; included in the free plan |
| Receipts | Cloudflare R2, encrypted | Files are too big for database rows |
| Encryption | The browser's built-in Web Crypto only: AES-256-GCM, X25519, Ed25519, HKDF | No third-party cryptography to trust or update |
| Sign-in | A maintained library (Better Auth is the candidate; confirm in phase 2 that it can store only hashed emails), not our own | Sign-in code has many subtle traps |

Cloudflare now points *new* projects to Workers instead of Pages. Pages still supports everything needed here. Because stored data and Google sign-in belong to the exact address, decide the final address before phase 2.

### Costs and accounts needed

- **A domain name** is needed to send sign-in codes by email. It also gives ExFin a permanent address.
- **Sending email** through Cloudflare needs the Workers Paid plan. It includes 3,000 emails a month. Another email provider also works.
- **Free plan limits**, if you launch with Google sign-in only: 100,000 requests a day, 100,000 database rows written a day, 5 GB of database storage.
- **Google**: one client ID for the whole app replaces today's "everyone sets up their own". While Google lists the app as "Testing" it allows 100 named users. The Drive permission ExFin uses is in Google's *non-sensitive* group, the lightest review.

## 3. What a hacker could get

| Attack | Can they read your finances? | What they do get |
|---|---|---|
| Steals the database or receipts | **No** | Number, size and time of records; which accounts share with each other; hashed emails |
| Steals a Google or email login | **No.** They also need an unlocked device or the 12 words | Could delete server copies, so deletion waits 7 days and Drive backups are separate |
| Steals your Google Drive backup | **No** | File sizes and dates |
| Reads network traffic | **No** | That you use ExFin |
| Takes over the server's data service while you use it | **No**, but it can withhold or delay updates, and collect emails typed at sign-in | As for a stolen database |
| Takes over the website and changes the app's code | **Yes, for people who open the altered app** | This is the limit of every web app. See below |
| Has your unlocked phone, or malware on it | **Yes** | App lock and the phone's own lock are the defence |
| Is a friend you share with | Only the bills you share with them | They can also copy or screenshot those |

**Altered code is the remaining big risk.** No web app can remove it, because the browser runs whatever the site sends. We reduce it: hardware-key or passkey login on the Cloudflare and GitHub accounts, releases only from a reviewed build, no third-party scripts, strict browser security rules, and an outside check that the published files match the build. Removing it needs a store-installed app, where the code ships inside the app. The current code can be wrapped that way later.

So the accurate promise is: *a stolen database, backup or login does not reveal your finances.* Don't advertise "unhackable".

## 4. Sign-in

**Email:** type the address, receive a 6-digit code, type it in.
- The code is valid for 10 minutes, one use, 5 attempts. Only its keyed hash is stored.
- Limits per address and per network. The reply is the same whether or not the address is registered, so nobody can test who uses ExFin.
- A code, not a link, because links open in Safari instead of the installed iPhone app, which keeps separate data.

**Google:** the standard server-side flow (authorization code, PKCE, `state`, `nonce`), asking only for `openid email`.
- The account is recognised by Google's permanent ID (`sub`), never by email, which can change hands.
- Google sign-in joins an existing email account automatically only when Google is authoritative for that address (Gmail, or Workspace with `hd` and a verified email). Otherwise the person must also enter an email code.
- Drive permission is a separate request, made only when someone turns on Drive backup.

**Sessions:** a random token in a `__Host-`, `HttpOnly`, `Secure`, `SameSite=Lax` cookie; only its hash is stored. Every change also checks the `Origin` header. Settings lists signed-in devices, each with **Sign out**. Deleting the account or changing the recovery key asks for a fresh sign-in.

**Emails on the server** are stored as a keyed hash, with the key kept outside the database. The server sees the address for a moment while it sends a code. Your own address and friends' addresses are shown from your encrypted data.

**Using ExFin without an account stays possible.** Sign-in is needed only for sync and sharing.

## 5. Encryption

```mermaid
flowchart TD
  W[12 recovery words] -->|unlocks| K[Account key, random 256-bit]
  P[Device key, with app lock] -->|unlocks| K
  K --> V[Personal data key]
  K --> B[Backup key]
  K --> I[Your private identity keys]
  I -->|opens| S1[Key of shared space 1]
  I -->|opens| S2[Key of shared space 2]
```

- **Account key:** random, made on the device. The server holds it only in locked form, and only locked with the recovery words (128 random bits). There is deliberately **no user-chosen password protecting anything on the server**: after a hack, those can be guessed offline at leisure. 128 random bits cannot.
- **Records:** each is encrypted separately with AES-256-GCM and a fresh random nonce. Its space, ID, version and key number are authenticated with it, so a server cannot swap or relabel records unnoticed. Sizes are rounded up so that length says less.
- **Signatures:** every shared change is signed by its author. The server or another member cannot forge "Ravi changed this".
- **New device:** scan a QR code from a device you already use, or type the 12 words.
- **App lock:** fingerprint, face or a passphrase, offered at setup and recommended. Without it, the key to the local data sits on the same device as the data, so local encryption then adds little beyond the phone's own encryption. Fingerprint unlock relies on a newer browser feature (WebAuthn PRF) that some browsers and password managers lack, so a passphrase must always be available. That passphrase protects this device only.
- **Lost device:** *Settings > Devices > Lost* signs it out, makes a new account key, new identity keys and new shared keys, and issues new recovery words.
- **Never in logs, error messages or addresses:** keys, recovery words, emails or bill contents.

## 6. Shared bills

### What is shared, and what stays yours

This split is the most important part of the design. A bill becomes two records:

| Shared with everyone in the bill | Private to you |
|---|---|
| Description, date, total, currency | Which of your accounts paid |
| Who paid what, who owes what, split method, items | Your tags and tag split |
| Group | Cleared / reconciled status |
| Shared note and receipt, only if you choose to share them | Your own note, link and receipt |
| Who changed it and when | Import and repeat details |

Today these sit in one record, so account names and private notes would leak to friends if it were shared as it is.

### Connecting someone

1. In **Shared > Person**, add their email and tap **Invite**. Your phone's share sheet opens with a link for WhatsApp, email or any other app.
2. They open it, sign in **with that email**, and see "Asha wants to share bills with you". They accept.
3. Their account shows all your bills together, from their side: your "Ravi owes you ₹300" is their "You owe Asha ₹300".
4. You are shown the list of existing bills before the first invite, and choose **share all** (the default) or **only new ones**.

Details that keep this safe:
- The link holds a secret after `#`, the part browsers never send to a server. It proves to both devices that the server has not swapped anyone's keys.
- The link alone is useless without signing in as the invited email. It works once and expires in 7 days.
- Nobody can push bills into a stranger's account: the first connection always needs **Accept**. After that, new bills need nothing.
- Both people can compare a short safety code in the person's page.
- Friends who never join still work exactly as they do now, as a name only. If they join later, their old bills follow them.

### Spaces

Bills live in an encrypted **space**. Each group is one space. Bills outside groups go into a space for that exact set of people, created automatically. So a person can only ever receive the keys of bills they are in.

- **Changing who is in an ungrouped bill** moves it to the right space and removes it from the old one.
- **Removing someone from a group** makes a new key for everything after that. They keep what they had already seen; no system can take that back.
- **Adding someone to a group** shows them the group's existing bills. The app says so first.

### Editing together

- Anyone connected in the bill can edit or delete it. The bill shows "Edited by Ravi, 5 min ago", and **History** shows the last 20 versions with **Restore**.
- Deleted bills can be restored for 30 days.
- Two people editing at once: the server accepts a change only if it was based on the latest version. Otherwise the app merges and retries. If they changed different things (one the date, one the description), both are kept. **Amount, payers and split always move together as one unit**, so a merge can never make a bill that does not add up. If both changed the money, the one saved first stands and the second person is asked to choose.
- Editing offline works. Changes are sent when the connection returns.
- If a friend adds a bill that *you* paid, ExFin asks which of your accounts it came from. Until you answer, it counts in your balances with friends but not in an account.
- If a friend changes the amount of a bill you marked **reconciled**, your account balance would change silently. ExFin flags it on Home instead of hiding it.

### Both sides must see the same numbers

Today every calculation is from one person's view, with the fixed ID `me`. Two changes are needed before sharing:

1. **Real member IDs.** Shared records use one permanent ID per person. Each device turns its own ID into `me` when reading, so the calculation code stays almost unchanged.
2. **One shared calculation of who owes whom.** Tests found that two people would sometimes see different answers. With three payers and three others, 56% of random bills gave two people amounts that differed by one paisa. With ties, the suggested group payments could name different people (about 5% of random cases). Both are now worked out in one way for everyone, with ties broken by ID. This takes full effect with the real member IDs above.

## 7. Sync

- Each record has a version; each space has a running change number. A device asks "what changed since number N?" and gets only that.
- Sync runs when the app opens, returns to the front, regains a connection, after each change, and every 30 seconds while open. Instant updates can come later.
- Your personal data syncs the same way, in a space with only you in it. So **two phones finally stay in step**, which today's backup cannot do. For personal records the latest change wins.
- The app remembers the latest change number for each space and warns if the server ever presents older data.
- Deletions are kept as markers, so a device that was offline for a month cannot bring deleted bills back.

### Server tables

| Table | Holds |
|---|---|
| `users` | Random ID, hashed email, hashed Google ID, public keys, locked account key |
| `sessions`, `login_codes` | Hashes, expiry, attempt counts |
| `spaces`, `members` | Who is in which space, and that space's key locked separately for each member |
| `records` | Space, random ID, version, key number, encrypted content, signature, deleted marker |
| `invites` | Hashed email, encrypted invitation, expiry |

### Server requests

| Request | Purpose |
|---|---|
| `POST /api/auth/email`, `/auth/verify`; `GET /api/auth/google`, `/auth/google/callback`; `POST /api/auth/signout` | Sign in and out |
| `GET /api/me`, `DELETE /api/me`; `GET` and `DELETE /api/devices` | Account and devices |
| `POST /api/sync` | Send changes and fetch new ones |
| `POST /api/spaces`, `/spaces/:id/members`, `/spaces/:id/rotate` | Create a space, change members, change its key |
| `POST /api/invites`, `/invites/:id/accept`; `DELETE /api/invites/:id` | Invitations |
| `PUT` and `GET /api/files/:id` | Encrypted receipts |

Every request that names a space first checks membership, in one shared place in the code, not separately in each handler. Sizes, counts and rates are limited.

### Friends' data is untrusted

A friend's device can send anything. After decrypting, and before saving, each bill is checked: exact fields, lengths, real dates, whole-number amounts within range, only members of that space, payers and shares each adding up to the total. Bills that fail are set aside and reported, not applied. Text is always shown as text.

## 8. Backups

- New file format `EXFIN2`, always encrypted. The file carries its own locked key, so **the file plus the 12 words is enough**, even if the server no longer exists.
- The whole header is protected, so nobody can swap an encrypted backup for a plain one unnoticed (today's format allows that).
- Old `EXFIN1` files can still be restored. Unencrypted ones show a warning first.
- After the first encrypted backup is confirmed, ExFin offers to delete the old unencrypted ones from Drive.
- **Restoring must not undo your friends' changes.** Shared bills come from the server; a restore brings back personal data only. Shared bills in the file are used only if the server copy is gone.
- Restoring keeps an undo copy, encrypted.
- CSV export is readable by design, so it warns before saving.

With sync, Drive becomes the safety copy, not the way to move between phones.

## 9. Build order

Each phase ends with something usable. Do not start a phase until the one before it passes.

| Phase | Contents | Done when |
|---|---|---|
| **0. Foundations (done)** | Put the project in git. Fix the confirmed flaws in the review (done, except those that need phase 1). Move all saving out of the screens into one data layer. Shared "who owes whom" calculation (done). Split the biggest files | All current tests pass; both-sides test finds no differences in 10,000 random bills |
| **1. Encryption on the device (done)** | Keys, 12 words, app lock, encrypted local storage, `EXFIN2` backups, moving existing data over | Searching the browser's storage and backup files for known text finds none; old backups still restore; 10,000 transactions still open quickly |
| **2. Accounts and your own devices (done, Google only)** | Server, email and Google sign-in, sync, devices page, account deletion | Two devices stay in step, including after being offline; searching a full copy of the server's database for known text finds none |
| **3. Shared bills (done)** | Private/shared split, invites, spaces, editing together, history | Two people on different phones see matching balances after random edits, conflicts, removals and time offline |
| **4. Before inviting others** | Independent security review, privacy notice, rate-limit and recovery drills | Reviewer's serious findings are fixed |

Phases 0 and 1 improve the app even if you stop there, and need no server or payment. Phase 3 is the largest.

**Moving existing data (phase 1, built):** encrypt a copy, read it back and compare, then delete the old unencrypted copy. If anything differs, the old data stays in use.

**A trap to avoid:** browser database transactions end while they wait for encryption. All encryption must finish before a transaction opens. Encrypting inside Dexie's hooks would look right and lose data.

**Speed:** decrypting 10,000 records took about 0.08 seconds on this Mac. Opening the whole app with 10,000 transactions took about 0.9 seconds in desktop Chrome and 0.9 to 1.2 seconds in Chrome on the Android emulator. Real phones have not been measured. ExFin now keeps decrypted data in memory and updates only what changed.

**Left for later phases:** making new recovery words keeps the same account key, so someone with the *old* words and an *old* backup can still work out the key to newer ones. The app says to delete earlier backups in that case. **Now closed** by *Account > I lost a device*, which makes a new account key as well as new words.

### What was built differently in phase 2

| Plan | Built | Why |
|---|---|---|
| Email code or Google | Google only | Your decision |
| Better Auth library | About 150 lines of our own (`server/app.ts`) | With Google only, a library would add more code than it saves. Forged sign-ins are tested |
| Receipts in R2 | In the D1 database, encrypted, in parts | R2 asks for a payment card, D1 does not. Limit: about 220 MB of receipts per account, and 500 MB for everyone together on the free plan |
| Deleting an account waits 7 days | Immediate, after a sign-in in the last 10 minutes | Every device keeps its own full copy, so a thief with the Google login cannot destroy the data |
| Hashed email stored | Not stored at all | Not needed until friends are invited (phase 3) |
| QR code for a new device | 12 words only | Can be added later |
| New account key after losing a device | The device is signed out, the key stays | It fetches nothing more, unless its browser is still signed in to Google and it signs back in. **Built after phase 3:** see below |

### What was built differently in phase 3

| Plan | Built | Why |
|---|---|---|
| Signatures, and a safety code to compare | The author is written inside the encryption and confirmed by the server. Public keys (added with the key changes below) are authenticated by the key in the invitation link | Less code to get wrong, and nothing for people to compare. Neither the server alone nor a friend alone can fake an author; **the two together could** |
| New key when someone leaves or is removed | Built after phase 3: see below | |
| Choose "share all" or "only new ones" | Always all bills you are both in, listed before you invite | Balances match only if both have all of them |
| The last 20 versions of a bill | The last 10 | Keeps bills small |
| Sync every 30 seconds while open | Every 60 seconds, and about a second after a change | Fewer requests on the free plan |
| Shared notes and receipts, if you choose | Always private | Can be added later |
| Bills that fail the checks are set aside and reported | Ignored, and the device keeps its own version. Not reported | Nothing is damaged, but you are not told |
| Email changes and typing in the same bill twice | The app warns when accepting; it does not find duplicates | Guessing which bills are the same could delete a real one |

### New keys (added after phase 3)

**Someone leaves a group or stops sharing.** The server counts who was given the current key. When one of them is gone, it tells the others. The first to sync makes a new key and one box per remaining member, and the server takes it only if those boxes are for exactly the people who are members at that moment, and nobody changed the key in between. From then on it refuses records locked with an older key. Older records are not encrypted again: the person who left had already seen them. Public keys are needed because the one who leaves may be the only one who was connected to everybody.

**A device is lost.** The device in your hand first takes a complete copy, then encrypts everything again with a new account key in one step, and then tells the server, which replaces the lock, signs out every other device and deletes what the old key opens, also in one step. The device repeats that request until it is confirmed. It also makes a new pair of keys and new keys for everything shared.

| Choice | Why |
|---|---|
| Needs a Google sign-in from the last 10 minutes | Otherwise a thief with an open phone could lock you out at once |
| New words, not the old ones | They may be written down on the lost device |
| Other devices must enter the new words | Anything sent to them automatically, the lost device could open too |
| App lock has to be turned off first | Its passphrase and fingerprint locks hold the old key, and have to be made again |

**What remains:** a thief who can sign in as you at Google can still delete the account on the server, or change the key first. Your devices keep their data either way. A member of a group can send the others a broken new key, which stops that group until it is left and made again; they could also simply delete its bills.

## 10. Decisions for you

| Decision | Recommended | Alternative |
|---|---|---|
| If someone loses all devices and the 12 words | Data is lost, and the app says so plainly. **Built this way; can still change before phase 2** | The server keeps a spare key. Easier, but then a hack can expose data |
| Domain name | **Decided: `pages.dev`, Google sign-in only** | Buy one later. A new address means signing in again and typing the words on each device |
| Who can edit a shared bill | Everyone connected in it, as you asked | Only the person who added it, with others suggesting changes |
| Earlier bills when someone joins | Share all, after showing you the list | Only new bills |

## Sources

Checked 13 Dec 2026: [D1 limits](https://developers.cloudflare.com/d1/platform/limits/) and [enforcement](https://developers.cloudflare.com/changelog/post/2026-09-01-d1-free-tier-limit-enforcement/), [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/), [Pages](https://developers.cloudflare.com/pages/), [Email Service pricing](https://developers.cloudflare.com/email-service/platform/pricing/) and [setup](https://developers.cloudflare.com/email-service/get-started/send-emails/), [Drive permission groups](https://developers.google.com/workspace/drive/api/guides/api-specific-auth), [Google test-user limit](https://support.google.com/cloud/answer/15549945), [Google ID token checks](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token), [PRF support](https://www.corbado.com/blog/passkeys-prf-webauthn) (third party, so test on real phones), [X25519 support](https://caniuse.com/mdn-api_subtlecrypto_derivekey_x25519).
