# Host ExFin on your own web address

A complete guide for anyone who wants to run their own copy of ExFin, for a family, a group or the public. You need no programming, only patience with a terminal: copy each command, change what is written in CAPITALS, and press Enter.

Your copy is separate from https://exfin.pages.dev. It has its own accounts, its own database and its own rules, and you are responsible for it.

## 1. Choose a way

| Way | Costs | Login, sync and sharing | Choose it when |
|---|---|---|---|
| **A. Cloudflare Pages** | Free for a small group. A domain of your own costs extra, a `….pages.dev` address does not | Yes | You want the least work. This is how ExFin itself is published |
| **B. Docker** on a server | The server, and a domain | Yes | You have a server and want all data on it |
| **C. Node** on a server | The same | Yes | As B, without Docker |
| **D. Plain files** on any web host | Often free | No. Each device works alone, with encrypted backups | You want only the app |

Way A is used every day. The server program of B and C is tested, but **the Docker files have not been run yet**, so tell us if something is missing.

## 2. What you need

- A computer with [Git](https://git-scm.com/downloads) and [Node](https://nodejs.org/) 24 or newer.
- For login: a Google account, for the free sign-in setup in the Google Cloud console.
- For way A: a free [Cloudflare](https://dash.cloudflare.com/sign-up) account.
- For your own domain: a domain name from any seller. `money.example.com` stands for it below.

**Decide on the address first and keep it.** A browser keeps data for each address separately. If you change the address later, everyone has to move (see [Change the address later](#change-the-address-later)).

## 3. Get the code

1. Copy it to your computer and open its folder.

   ```bash
   git clone https://github.com/jomkuriakose/exfin.git
   ```

   ```bash
   cd exfin
   ```

2. Install what it is built with.

   ```bash
   npm ci
   ```

3. Check that it works here. All tests should pass.

   ```bash
   npm run check
   ```

4. Try it on your computer, with a stand-in for Google. Open http://localhost:5197, and stop it with Ctrl and C.

   ```bash
   npm run local
   ```

## Way A: Cloudflare Pages

### A1. Name your copy

1. Choose a name of small letters, digits and dashes, such as `smith-money`. It is `YOUR-NAME` below.
2. In `wrangler.toml`, change the first line to `name = "YOUR-NAME"`.
3. Sign in to Cloudflare. This opens your browser.

   ```bash
   npx wrangler@4.173.1 login
   ```

4. Create the project.

   ```bash
   npx wrangler@4.173.1 pages project create YOUR-NAME --production-branch main
   ```

   It prints your free address, such as `https://YOUR-NAME.pages.dev`. If the name was taken, a few letters are added to the address.

### A2. Make the database

1. Create it.

   ```bash
   npx wrangler@4.173.1 d1 create exfin
   ```

2. It prints a `database_id`. In `wrangler.toml`, put it in place of the one under `[[d1_databases]]`. The one there belongs to another copy and doesn't work for you. Leave `binding = "DB"` as it is.
3. Create the tables.

   ```bash
   npx wrangler@4.173.1 d1 migrations apply exfin --remote
   ```

### A3. Choose where receipts go

- **The simple way:** in `wrangler.toml`, delete the four lines from `[[r2_buckets]]` to `bucket_name`, and the note above them. Receipts then go into the database, encrypted. If you leave these lines in without the next step, publishing fails.
- **With room for many receipts:** turn on **R2 Object Storage** in the Cloudflare dashboard. It asks for a payment method. Then create the bucket, and never make it public.

  ```bash
  npx wrangler@4.173.1 r2 bucket create exfin-files
  ```

### A4. Connect your own domain

Skip this to use the `….pages.dev` address.

1. In the Cloudflare dashboard, open **Workers & Pages**, your project, **Custom domains**, and choose **Set up a custom domain**.
2. Type your address and choose **Continue**.
   - **An address with something in front**, such as `money.example.com`: if the domain's DNS is not at Cloudflare, add a record where you bought the domain. Type `CNAME`, name `money`, content `YOUR-NAME.pages.dev`.
   - **The bare domain**, such as `example.com`: add the domain to your Cloudflare account first, and change its nameservers to the ones Cloudflare shows.
3. Wait until the dashboard shows the domain as active. The certificate for `https://` is made for you.

Do it in this order. A CNAME record without step 1 gives [error 522](https://developers.cloudflare.com/pages/configuration/custom-domains/). From here on, give people only this address: the `….pages.dev` one goes on working, but keeps separate data in the browser.

### A5. Set up Google login

Do [section 4](#4-google-login), then come back with the client ID and the client secret.

### A6. Store the settings

Each command asks for a value. Paste it and press Enter. **Never write these values into a file of the project.**

1. The two values from Google:

   ```bash
   npx wrangler@4.173.1 pages secret put GOOGLE_CLIENT_ID --project-name YOUR-NAME
   ```

   ```bash
   npx wrangler@4.173.1 pages secret put GOOGLE_CLIENT_SECRET --project-name YOUR-NAME
   ```

2. A long random text. Make one, **save it in your password manager**, then store it. Never change it: without it, nobody's account is found again.

   ```bash
   node -e "console.log(require('crypto').randomBytes(48).toString('base64'))"
   ```

   ```bash
   npx wrangler@4.173.1 pages secret put AUTH_SECRET --project-name YOUR-NAME
   ```

3. Your own Google address, so that you become the administrator. For more than one, put commas between them. **Without this, everyone who signs in gets an account at once,** because nobody could approve them.

   ```bash
   npx wrangler@4.173.1 pages secret put ADMIN_EMAILS --project-name YOUR-NAME
   ```

4. Who runs this copy and how to reach you. Everyone can read it, on the **Your data** page.

   ```bash
   npx wrangler@4.173.1 pages secret put OPERATOR --project-name YOUR-NAME
   ```

5. If you like, the last part of your own [Buy Me a Coffee](https://buymeacoffee.com) address, for the coffee button:

   ```bash
   npx wrangler@4.173.1 pages secret put COFFEE --project-name YOUR-NAME
   ```

Settings take effect the next time you publish.

### A7. Publish

```bash
npm run deploy
```

Open your address. The command also prints a longer, one-off address. Don't enter data there.

### A8. Reminders while ExFin is closed

Cloudflare Pages has no clock, so a second small program wakes devices every 15 minutes. Without it, reminders appear when ExFin is opened.

1. In `wake/wrangler.toml`, put your address after `APP =`, with `https://` and no slash at the end.
2. A new Cloudflare account needs a workers.dev name first. Open **Workers & Pages** in the dashboard once to get one.
3. Publish it.

   ```bash
   npx wrangler@4.173.1 deploy --config wake/wrangler.toml
   ```

Now go to [section 5](#5-first-start).

## Way B: Docker on your server

You need a server with [Docker](https://docs.docker.com/get-started/get-docker/), with ports 80 and 443 open to the internet.

1. Where you bought the domain, add an `A` record from your address to the server's IP address.
2. Get the code on the server, as in the first step of [section 3](#3-get-the-code).
3. Copy the settings file.

   ```bash
   cp .env.example .env
   ```

4. Do [section 4](#4-google-login).
5. Open `.env` in an editor and fill it in. `DOMAIN` is your address without `https://`. Fill in `ADMIN_EMAILS` too: without it, everyone who signs in gets an account at once.
6. Start it. The first time takes a few minutes. The certificate for `https://` is made for you.

   ```bash
   docker compose up -d --build
   ```

Go on with [section 5](#5-first-start).

## Way C: Node on your server

1. Get the code on the server and install it, as in [section 3](#3-get-the-code).
2. Do [section 4](#4-google-login).
3. Make a file called `.env` in the folder, with your own values:

   ```text
   ADDRESS=https://money.example.com
   PORT=8080
   PROXY=1
   GOOGLE_CLIENT_ID=...
   GOOGLE_CLIENT_SECRET=...
   ADMIN_EMAILS=...
   OPERATOR=...
   ```

4. Put a program such as [Caddy](https://caddyserver.com/docs/quick-starts/reverse-proxy) or nginx in front for `https://`, and let it pass requests on to port 8080. Browsers don't allow the encryption ExFin needs without `https://`. Set `PROXY=1` only when there is such a program.
5. Build and start it. Set your server up to start it again after a restart.

   ```bash
   npm run host
   ```

All settings are in the [README](../README.md#with-node). Go on with [section 5](#5-first-start).

## Way D: Plain files

1. Do [section 3](#3-get-the-code).
2. Build the app.

   ```bash
   npm run build
   ```

3. Upload everything inside `dist` to a host with `https://`.
4. Set the headers from `public/_headers` at your host. Cloudflare Pages and Netlify read that file by themselves. These rules protect the page against foreign scripts, so don't leave them out.
5. Don't add a rule that answers missing files with the home page.

Everything works except login, sync and sharing. Nobody needs an account.

## 4. Google login

1. Open the [Google Cloud console](https://console.cloud.google.com/), and create a project at the top.
2. Open [Branding](https://console.cloud.google.com/auth/branding) and fill it in. If Google asks for the kind of audience, choose **External**.
   - **App name:** the name of your copy. **User support email** and **Developer contact information:** your address.
   - **App logo:** leave it empty. With a logo, Google has to check the app first.
   - **Application home page:** `https://money.example.com/`
   - **Application privacy policy link:** `https://money.example.com/#/privacy`
   - **Authorized domains:** `example.com`, or `YOUR-NAME.pages.dev` if you have no domain of your own.
3. Open [Clients](https://console.cloud.google.com/auth/clients), choose **Create client**, and the type **Web application**. Under **Authorized redirect URIs** add exactly this, with your address:

   ```text
   https://money.example.com/api/auth/callback
   ```

4. Copy the client ID and the client secret into your password manager.
5. For backups to Google Drive, open the [Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com) and choose **Enable**.
6. Open [Audience](https://console.cloud.google.com/auth/audience). While the status is **Testing**, only people you list there can sign in, and Drive has to be connected again every 7 days. When your copy is ready, choose **Publish app**, then **Confirm**. ExFin asks only for permissions Google calls [non-sensitive](https://developers.google.com/workspace/drive/api/guides/api-specific-auth), so this needs no review.

## 5. First start

1. Open your address and set up ExFin.
2. On **Account**, press **Sign in with Google** with the address from `ADMIN_EMAILS`, then **Save words and turn on**. Write down the 12 recovery words. Nobody can replace them, not even you as the administrator.
3. Still on **Account**, check that **Manage the server** is there. If not, the address in `ADMIN_EMAILS` is a different one: correct it and publish again.
4. Press **Turn on notifications** on each device where you want to hear that someone asks for an account.
5. Sign in with a second Google account in a private window. It should say **Waiting for approval**. Approve it under **Manage the server**. People you invite yourself, on **People**, don't have to wait for this.
6. Install ExFin on your phone. Android: the browser's menu, then **Install app**. iPhone: Share in Safari, then **Add to Home Screen**.

Under **Manage the server** you can also stop new accounts, pause or remove one, and close the server for maintenance. At most 100 people can have an account; the setting `MAX_USERS` changes that.

## 6. Make it yours

- `src/lib/links.ts` holds the link to ExFin's public page, shown at the start and on **About**. Put your own page there.
- `CODE` in `src/pages/about.tsx` is the link to the source code. If you change the code, link to your version.
- The [MIT licence](../LICENSE) lets you use, change and even sell it. Keep the licence text with it.
- You are responsible for the data of the people who use your copy. Read [Privacy and the law](../README.md#privacy-and-the-law).

## 7. Get new versions

1. Save your own changes, get the new code, and put your changes back.

   ```bash
   git stash
   ```

   ```bash
   git pull
   ```

   ```bash
   git stash pop
   ```

2. Read what is new in the [change log](../CHANGELOG.md).
3. Way A: install, update the database, then publish. **Always the database first.** It is safe to run when there is nothing to do.

   ```bash
   npm ci
   ```

   ```bash
   npx wrangler@4.173.1 d1 migrations apply exfin --remote
   ```

   ```bash
   npm run deploy
   ```

   Way B: run `docker compose up -d --build`. Way C: run `npm ci`, stop ExFin, and run `npm run host`. Both update the database at the start. Way D: build and upload `dist` again.

**What people see:** also those without an account get new versions. ExFin loads one in the background when it is opened, or comes back to the front, with a connection. It then says that a new version is ready. **What's new** shows the notes, and **Update** starts it. Their data stays.

## 8. Keep a copy of the server's data

What is in it is encrypted, so a copy reveals no names or amounts.

- **Way A:** save the database to a file. Keep it outside the project.

  ```bash
  npx wrangler@4.173.1 d1 export exfin --remote --output ../exfin-copy.sql
  ```

- **Ways B and C:** stop ExFin and copy the whole data folder. It includes `auth-secret`, without which nobody's account is found again. With Docker, it is the volume whose name ends in `_data`.

Everyone should also make their own backup, on **Backup**.

## Change the address later

1. Connect the new address (A4, or `DOMAIN` or `ADDRESS` in `.env`).
2. Add the new address to **Authorized redirect URIs** and to **Branding** at Google. Keep the old one for now.
3. Put it in `wake/wrangler.toml` and publish that again (way A).
4. Publish, and tell everyone:
   - **With an account:** press **Sync now** at the old address. Then sign in at the new one and type the 12 words. Everything is there.
   - **Without an account:** press **Download backup** at the old address, and restore it at the new one.
   - Install the app again from the new address, and turn on notifications and app lock again.

Keep `AUTH_SECRET` and the database as they are.

## If something doesn't work

| What you see | What to do |
|---|---|
| Google says `redirect_uri_mismatch` | The address under **Authorized redirect URIs** must match letter for letter, with `https://` and `/api/auth/callback` |
| Google says access is blocked, or the app is being tested | The status is **Testing**. List the person as a test user, or publish the app |
| No **Sign in with Google** in ExFin | One of `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` or `AUTH_SECRET` is missing, or was stored after the last publish. Publish again |
| Publishing fails and names R2 or `exfin-files` | Delete the `[[r2_buckets]]` part (A3) |
| Publishing fails and names the database | The `database_id` in `wrangler.toml` is not yours (A2) |
| Error 522 on your domain | Add the domain under **Custom domains** in the dashboard first (A4) |
| Syncing fails after an update | The database was not updated. Run the `migrations apply` command |
| New people get in without asking | `ADMIN_EMAILS` is not set, or **New people have to be approved by me first** is off |
| New people can't get in at all | **Let new people create accounts** is off, or `MAX_USERS` is reached |
