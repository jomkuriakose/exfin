import AxeBuilder from '@axe-core/playwright';
import type { Browser, Page } from '@playwright/test';
import {
  addAccount,
  dlg,
  expect,
  fakeGoogle,
  newTx,
  noDrive,
  open,
  openAnew,
  pressSync,
  saveTx,
  start,
  takeWords,
  test,
  still,
} from './helpers';

/** ExFin with its server and a stand-in for Google (e2e/local.mjs). */
const SITE = 'http://localhost:5197';
test.use({ baseURL: SITE });
test.beforeEach(({}, info) => {
  const two = /own data|by choice/.test(info.title);
  test.skip(two && info.project.name === 'android-device', 'Needs a second, separate browser.');
});

const someone = () => `${crypto.randomUUID()}@example.com`;
async function google(p: Page, email: string) {
  await p.getByRole('button', { name: 'Sign in with Google' }).click();
  await p.getByLabel('Email').fill(email);
  // The stand-in's own page. With six browsers at work on one computer, leaving it once took more than 8 seconds.
  await p.getByRole('button', { name: 'Continue' }).click({ timeout: 20_000 });
  // Without the mark that the server puts there for the offline worker.
  await expect(p).toHaveURL(/^http:\/\/localhost:5197\/#\//);
}
async function firstDevice(p: Page, email: string, drive = false) {
  await start(p, 'GBP', SITE);
  await addAccount(p, 'Bank', '100');
  await open(p, 'account');
  await google(p, email);
  await expect(p.getByText(`Signed in as ${email}. This account is new.`)).toBeVisible();
  await p.getByRole('button', { name: 'Save words and turn on' }).click();
  const words = await takeWords(p);
  if (!drive) await noDrive(p);
  else {
    await p.getByRole('button', { name: 'Continue' }).click();
    await expect(p.getByText('Connected as test@example.com')).toBeVisible();
  }
  await open(p, 'account');
  await expect(p.getByText(/Up to date/)).toBeVisible();
  await expect(p.getByText(`Google account: ${email}`)).toBeVisible();
  return words;
}
const another = async (browser: Browser) => (await browser.newContext({ locale: 'en-GB', baseURL: SITE })).newPage();
async function join(p: Page, email: string, words: string) {
  await p.goto(SITE);
  await google(p, email);
  await p.getByLabel('Your 12 recovery words').fill(words);
  await p.getByRole('button', { name: 'Add this device' }).click();
}

test('login: two devices stay in step', async ({ page, browser }) => {
  const email = someone(),
    words = await firstDevice(page, email),
    other = await another(browser);
  // No word of this in any address, then or later.
  expect(page.url()).not.toContain('@');
  await join(other, email, 'abandon '.repeat(11) + 'about');
  await expect(other.getByText('not the recovery words for this account')).toBeVisible();
  await other.getByLabel('Your 12 recovery words').fill(words);
  await other.getByRole('button', { name: 'Add this device' }).click();
  await expect(other.getByText('£100.00').first()).toBeVisible();

  await newTx(other);
  await dlg(other).getByLabel('Amount').fill('30');
  await dlg(other).getByLabel('Description').fill('Lunch');
  await saveTx(other);
  await other.waitForTimeout(2500); // sends by itself, a moment after the change
  await open(page, 'account');
  await pressSync(page);
  await open(page, 'transactions');
  await expect(page.locator('main')).toContainText('Lunch');

  // Offline on one, then back.
  await page.context().setOffline(true);
  await addAccount(page, 'Cash', '8');
  await open(page, 'account');
  await expect(page.getByText(/Offline\. 1 change will be sent/)).toBeVisible();
  await page.context().setOffline(false);
  await expect(page.getByText(/Up to date/)).toBeVisible();
  await open(other, 'account');
  await pressSync(other);
  await open(other, 'accounts');
  await expect(other.locator('main')).toContainText('Cash');

  // Signing the other device out from here.
  await page
    .getByRole('listitem')
    .filter({ hasNotText: 'This device' })
    .getByRole('button', { name: 'Sign out' })
    .click();
  await dlg(page).getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(1);
  await other.reload();
  await expect(other.getByText(/This device is signed out/)).toBeVisible();
  await expect(other.locator('main')).toContainText('Cash');
  // It still has the key, so coming back takes Google only.
  await open(other, 'account');
  await google(other, email);
  await expect(other.getByText(/Up to date/)).toBeVisible();
  await other.context().close();
});
test('login: a window that is only left open asks for news less often', async ({ page }) => {
  await firstDevice(page, someone());
  await page.clock.install();
  await page.reload();
  await expect(page.getByText(/^Up to date/)).toBeVisible();
  let asked = 0,
    open = 0;
  const sync = (r: { url(): string }) => r.url().endsWith('/api/sync');
  page.on('request', r => {
    if (sync(r)) (asked++, open++);
  });
  for (const e of ['requestfinished', 'requestfailed'] as const)
    page.on(e as 'requestfinished', r => void (sync(r) && open--));
  // The answer comes in real time. ExFin does not ask again before it has the last one.
  const answered = async () => {
    await page.waitForTimeout(100);
    await expect.poll(() => open).toBeLessThanOrEqual(0);
    await page.waitForTimeout(50);
  };
  const pass = async (minutes: number) => {
    asked = 0;
    for (let i = 0; i < minutes; i++) {
      await page.clock.runFor(60_000);
      await answered();
    }
    return asked;
  };
  await answered();
  await page.mouse.click(600, 5);
  expect(await pass(2)).toBe(2); // in use
  await pass(10);
  const idle = await pass(30);
  console.log(test.info().project.name, `${idle} requests in 30 minutes`);
  expect(idle).toBeGreaterThanOrEqual(5);
  expect(idle).toBeLessThanOrEqual(7);
  // Someone is back: it asks at once.
  await page.clock.runFor(61_000);
  asked = 0;
  await page.mouse.click(600, 5);
  await expect.poll(() => asked).toBe(1);
});
test('login: works after the app is installed for offline use, and with app lock', async ({ page }) => {
  await start(page, 'GBP', SITE);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload(); // from here on the offline copy answers
  const email = someone();
  await firstDeviceFrom(page, email);
  await open(page, 'security');
  await page.getByRole('button', { name: 'Turn on app lock' }).click();
  await dlg(page).getByLabel('New passphrase').fill('correct horse');
  await dlg(page).getByLabel('Type it again').fill('correct horse');
  await page.waitForTimeout(500); // Android's keyboard is still moving the button
  await dlg(page).getByRole('button', { name: 'Turn on' }).click();
  await expect(dlg(page)).toBeHidden();
  await open(page, 'account');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await openAnew(page); // as when signing in at Google takes a while
  await google(page, email);
  await page.getByLabel('Passphrase').fill('correct horse');
  await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(page.getByText(/Up to date/)).toBeVisible();
});
async function firstDeviceFrom(p: Page, email: string) {
  await open(p, 'account');
  await google(p, email);
  await p.getByRole('button', { name: 'Save words and turn on' }).click();
  await takeWords(p);
  await noDrive(p);
  await expect(p.getByText(/Up to date/)).toBeVisible();
}
test('login: a device with its own data chooses; cancelling Google; deleting the account', async ({
  page,
  browser,
}) => {
  const email = someone(),
    words = await firstDevice(page, email),
    other = await another(browser);
  await start(other, 'GBP', SITE);
  await addAccount(other, 'Piggy bank', '5');
  await open(other, 'account');
  await other.getByRole('button', { name: 'Sign in with Google' }).click();
  await other.getByRole('link', { name: 'Cancel' }).click();
  await expect(other.getByText('Google sign-in was cancelled.')).toBeVisible();
  await google(other, email);
  await other.getByLabel('Your 12 recovery words').fill(words);
  await expect(other.getByRole('button', { name: 'Add this device' })).toBeDisabled();
  await other.getByLabel(/This device already has/).selectOption({ label: 'Add them to my account' });
  await other.getByRole('button', { name: 'Add this device' }).click();
  await expect(other.getByText('£105.00').first()).toBeVisible();

  await page.getByRole('button', { name: 'Delete account' }).click();
  await dlg(page).getByRole('button', { name: 'Delete account' }).click();
  await expect(page.getByRole('button', { name: 'Sign in with Google' })).toBeVisible();
  await open(page, 'accounts');
  await expect(page.locator('main')).toContainText('Bank');
  await other.context().close();
});
test('login: working offline by choice, then only on request, then by itself again', async ({ page, browser }) => {
  const email = someone(),
    words = await firstDevice(page, email),
    other = await another(browser);
  await join(other, email, words);
  await expect(other.getByRole('heading', { name: 'Home' })).toBeVisible();
  const mode = async (label: string) => {
      await open(page, 'settings');
      await page.getByLabel('On this device').selectOption({ label });
    },
    spend = async (what: string) => {
      const d = await newTx(page);
      await d.getByLabel('Amount').fill('3');
      await d.getByLabel('Description').fill(what);
      await saveTx(page);
    },
    fetchOther = async () => {
      await open(other, 'account');
      await pressSync(other);
      await expect(other.getByText(/^Up to date/)).toBeVisible();
      await open(other, 'transactions');
    };
  await mode('Work offline');
  let calls = 0;
  page.on('request', r => {
    if (/\/api\/|google/.test(r.url())) calls++;
  });
  await spend('On a plane');
  await open(page, 'home');
  await expect(page.getByText(/You are working offline\. 1 change will be sent later\./)).toBeVisible();
  await page.reload();
  await expect(page.getByText(/You are working offline\. 1 change will be sent later\./)).toBeVisible();
  expect(calls).toBe(0);
  await fetchOther();
  await expect(other.getByText('On a plane')).toHaveCount(0);

  await page.getByRole('button', { name: 'Go online' }).click();
  await expect(page.getByText(/working offline/)).toHaveCount(0);
  await open(page, 'account');
  await expect(page.getByText(/^Up to date/)).toBeVisible();
  await fetchOther();
  await expect(other.getByText('On a plane')).toBeVisible();

  await mode('Sync only when I press Sync now');
  await spend('By hand');
  await open(page, 'account');
  await expect(page.getByText('1 change not sent yet.')).toBeVisible();
  await pressSync(page);
  await expect(page.getByText(/^Up to date/)).toBeVisible();
  await fetchOther();
  await expect(other.getByText('By hand')).toBeVisible();
});
test('login: a new device without an account is told to set up first', async ({ page }) => {
  await page.goto(SITE);
  await google(page, someone());
  await expect(page.getByText('If you expected your data here')).toBeVisible();
  await page.getByRole('button', { name: 'Set up ExFin' }).click();
  await expect(page.getByRole('button', { name: 'Start' })).toBeVisible();
});
test('login: without a server, ExFin says so and works as before', async ({ page }) => {
  await page.goto('http://localhost:5198/');
  await expect(page.getByRole('button', { name: 'Start' })).toBeVisible();
  await expect(page.getByText('Already use ExFin')).toHaveCount(0);
  await start(page, 'GBP', 'http://localhost:5198/');
  await open(page, 'account');
  await expect(page.getByText('Login is not set up at this address')).toBeVisible();
});

test('login: a lost device is shut out by a new key, and another one comes back with the new words', async ({
  page,
  browser,
}) => {
  test.setTimeout(90_000);
  const email = someone(),
    words = await firstDevice(page, email),
    other = await another(browser);
  await join(other, email, words);
  await expect(other.getByText('£100.00').first()).toBeVisible();
  await other.context().setOffline(true);
  await addAccount(other, 'Added offline', '5');

  // The last sign-in was too long ago.
  await page.evaluate(() => {
    const real = window.fetch;
    window.fetch = async (u, i) =>
      String(u).endsWith('/api/me')
        ? Response.json({ ...(await (await real(u, i)).json()), fresh: false })
        : real(u, i);
  });
  await page.getByRole('button', { name: 'I lost a device' }).click();
  await expect(dlg(page).getByText('You get 12 new recovery words')).toBeVisible();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${test.info().project.name}-lost.png` });
  await dlg(page).getByRole('button', { name: 'Continue' }).click();
  await expect(dlg(page).getByText('Sign in again first')).toBeVisible();
  await dlg(page).getByRole('button', { name: 'Sign in with Google' }).click();
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'I lost a device' }).click();
  await dlg(page).getByRole('button', { name: 'Continue' }).click();
  const fresh = await takeWords(page);
  expect(fresh).not.toBe(words);
  await expect(page.getByText('Your key was changed')).toBeVisible();
  await expect(page.getByText(/^Up to date/)).toBeVisible();
  await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(1);
  await open(page, 'accounts');
  await expect(page.locator('main')).toContainText('Bank');

  await other.context().setOffline(false);
  await open(other, 'account');
  await google(other, email);
  await expect(other.getByText('A device was reported lost')).toBeVisible();
  await other.getByLabel('Your 12 recovery words').fill(words);
  await other.getByRole('button', { name: 'Continue' }).click();
  await expect(other.getByText('not the recovery words for this account')).toBeVisible();
  await other.getByLabel('Your 12 recovery words').fill(fresh);
  // ExFin starts over then. Home can be there for a moment before that.
  const again = other.waitForEvent('load');
  await other.getByRole('button', { name: 'Continue' }).click();
  await again;
  await expect(other.getByRole('heading', { name: 'Home' })).toBeVisible();
  await open(other, 'account');
  await expect(other.getByText(/^Up to date/)).toBeVisible();
  await page.reload();
  await open(page, 'account');
  await expect(page.getByText(/^Up to date/)).toBeVisible();
  await open(page, 'accounts');
  for (const p of [page, other]) {
    await open(p, 'accounts');
    await expect(p.locator('main')).toContainText('Added offline');
    await expect(p.locator('main')).toContainText('Bank');
  }
  await other.context().close();
});

test.describe('Google Drive after signing in', () => {
  // On WebKit the offline worker hides requests from the stand-in, so this runs without it.
  test.beforeEach(({ page }) =>
    page.addInitScript(() => {
      delete (Navigator.prototype as any).serviceWorker;
    }),
  );
  test('it is offered, needs no setup, and then backs up by itself', async ({ page }) => {
    const files = await fakeGoogle(page);
    await firstDevice(page, someone());
    await expect(page.getByText('Keep an encrypted backup in your Google Drive too?')).toBeVisible();
    await page.getByRole('button', { name: 'Connect', exact: true }).click();
    await page.getByRole('link', { name: 'Cancel' }).click();
    await expect(page.getByText('Google access was not granted.')).toBeVisible();
    await expect(page.getByText('client ID')).toHaveCount(0);
    await page.getByRole('button', { name: 'Connect Google Drive' }).click();
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByText('Connected as test@example.com')).toBeVisible();
    expect(page.url()).not.toContain('code');
    await expect.poll(() => files.length).toBe(1);
    expect(files[0].body.subarray(0, 6).toString()).toBe('EXFIN2');
    await expect(page.getByLabel('Back up automatically')).toHaveValue('daily');

    // Two days later the hour of access is long over. Nobody touches anything.
    await addAccount(page, 'Cash', '8');
    await page.addInitScript(() => {
      const now = Date.now;
      Date.now = () => now() + 2 * 864e5;
    });
    await page.goto(SITE); // Loads ExFin anew. A second load right after it would cut off the manifest, an error in Chrome.
    await expect.poll(() => files.length, { timeout: 15_000 }).toBe(2);
    await expect(page.getByText('backup is due')).toHaveCount(0);
    await expect(page.getByText('Keep an encrypted backup')).toHaveCount(0);
  });
  test('Google Drive: allowed once while signing up, it works on every device', async ({ page, browser }) => {
    const files = await fakeGoogle(page),
      email = someone(),
      words = await firstDevice(page, email, true);
    await open(page, 'backup');
    await expect(page.getByText('Connected as test@example.com')).toBeVisible();
    await expect.poll(() => files.length).toBe(1);
    await page.getByLabel('Back up automatically').selectOption('weekly');
    await open(page, 'account');
    await pressSync(page);
    await expect(page.getByText(/Up to date/)).toBeVisible();

    const other = await another(browser);
    await other.addInitScript(() => {
      delete (Navigator.prototype as any).serviceWorker;
    });
    await fakeGoogle(other);
    await join(other, email, words);
    await expect(other.getByText('£100.00').first()).toBeVisible();
    await expect(other.getByText('Keep an encrypted backup')).toHaveCount(0);
    await open(other, 'backup');
    await expect(other.getByText('Connected as test@example.com')).toBeVisible();
    await expect(other.getByText(/Last backup/)).toBeVisible();
    await expect(other.getByLabel('Back up automatically')).toHaveValue('weekly');
    await other.getByRole('button', { name: 'Back up now' }).click();
    await expect(other.getByText('Backed up to Google Drive.')).toBeVisible();

    // Disconnecting is for all of them too.
    await other.route('https://oauth2.googleapis.com/**', r =>
      r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' } }),
    );
    await other.getByRole('button', { name: 'Disconnect' }).click();
    await expect(other.getByRole('button', { name: 'Connect Google Drive' })).toBeVisible();
    await open(other, 'account');
    await pressSync(other);
    await expect(other.getByText(/Up to date/)).toBeVisible();
    await pressSync(page);
    await open(page, 'backup');
    await expect(page.getByRole('button', { name: 'Connect Google Drive' })).toBeVisible();
    await other.context().close();
  });
  test('Google Drive: when Google ends the access, ExFin says so and connects again', async ({ page }) => {
    const files = await fakeGoogle(page),
      renew = '**/api/auth/drive/renew',
      // Google ends access after 7 days while its side is in Testing. The real server passes on the refusal.
      weekLater = async () => {
        await page.route(renew, r => r.continue({ postData: JSON.stringify({ refresh: 'ended' }) }));
        await page.addInitScript(() => {
          const now = Date.now;
          Date.now = () => now() + 8 * 864e5;
        });
        await page.reload();
      };
    await firstDevice(page, someone());
    await page.getByRole('button', { name: 'Connect', exact: true }).click();
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect.poll(() => files.length).toBe(1);
    await expect(page.getByText('Connected as test@example.com')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Connect again' })).toHaveCount(0);

    // On the Backup page, with nothing new to back up.
    await open(page, 'backup');
    await weekLater();
    await expect(page.getByText('Google access has ended, so nothing is being backed up')).toBeVisible();
    await expect(page.getByText('Connected as')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Back up now' })).toHaveCount(0);
    await page.unroute(renew);
    await page.getByRole('button', { name: 'Connect again' }).click();
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByText('Connected as test@example.com')).toBeVisible();
    await expect(page.getByText('Google access has ended')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Restore', exact: true })).toHaveCount(1);

    // On any other page, once a backup is due.
    await addAccount(page, 'Cash', '8');
    await weekLater();
    await expect(page.getByText('Google Drive backups have stopped.')).toBeVisible();
    const before = files.length;
    await page.unroute(renew);
    await page.getByRole('button', { name: 'Connect again' }).click();
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect.poll(() => files.length).toBe(before + 1);
    await expect(page.getByText('Google Drive backups have stopped')).toHaveCount(0);
  });
});

test('login: own data here, words lost: the account can be deleted and started again', async ({ page, browser }) => {
  const email = someone(),
    other = await another(browser);
  await firstDevice(page, email);
  await start(other, 'GBP', SITE);
  await open(other, 'account');
  await google(other, email);
  await other.getByRole('button', { name: 'Delete this account' }).click();
  await dlg(other).getByRole('button', { name: 'Delete account' }).click();
  // In Chrome the page used to go on showing the deleted account.
  await google(other, email);
  await expect(other.getByText(/This account is new/)).toBeVisible();
});
/** A device of whoever runs the server. */
async function admin(browser: Browser) {
  const boss = await another(browser);
  // One address for every project, so the account may be there already from an earlier one.
  await start(boss, 'GBP', SITE);
  await open(boss, 'account');
  await google(boss, 'admin@example.com');
  const old = boss.getByRole('button', { name: 'Delete this account' });
  await expect(old.or(boss.getByText('This account is new'))).toBeVisible();
  if (await old.isVisible()) {
    await old.click();
    await dlg(boss).getByRole('button', { name: 'Delete account' }).click();
    await google(boss, 'admin@example.com');
  }
  await boss.getByRole('button', { name: 'Save words and turn on' }).click();
  await takeWords(boss);
  await noDrive(boss);
  await open(boss, 'account');
  return boss;
}
/** @alone: it closes the server, which all other tests use. */
test('admin: figures without names, closing the server, pausing an account @alone', async ({ page, browser }) => {
  test.setTimeout(120_000);
  test.skip(test.info().project.name === 'android-device', 'Needs a second, separate browser.');
  const boss = await admin(browser),
    email = someone();
  await firstDevice(page, email);
  await expect(page.getByRole('button', { name: 'Manage the server' })).toHaveCount(0);
  const number = (await page.getByText(/^Account number/).textContent())!.match(/number (\w{8})/)![1];
  await page.getByRole('button', { name: 'Show', exact: true }).click();
  await expect(page.getByText(/, this device$/)).toBeVisible();
  await open(page, 'admin');
  await expect(page.getByText('This page is for whoever runs this server.')).toBeVisible();

  await boss.getByRole('button', { name: 'Manage the server' }).click();
  await expect(boss.getByText('The server is open.')).toBeVisible();
  await expect(boss.locator('main')).toContainText(number);
  await expect(boss.locator('main')).not.toContainText('@');
  await still(boss);
  expect((await new AxeBuilder({ page: boss }).analyze()).violations.map(v => v.id)).toEqual([]);
  if (process.env.SHOTS)
    await boss.screenshot({ path: `${process.env.SHOTS}/${test.info().project.name}-admin.png`, fullPage: true });
  try {
    await boss.getByLabel(/Message for everyone/).fill('Back at 6 pm.');
    await boss.getByRole('button', { name: 'Close the server' }).click();
    await dlg(boss).getByRole('button', { name: 'Close the server' }).click();
    await expect(boss.getByText('Your message: Back at 6 pm.')).toBeVisible();
    // Everything on the device goes on, and the change waits.
    await addAccount(page, 'Cash', '5');
    await open(page, 'account');
    await pressSync(page);
    await expect(page.getByText(/server is being worked on\. Back at 6 pm\./)).toBeVisible();
    const guest = await another(browser);
    await guest.goto(`${SITE}/#/account`);
    await expect(guest.getByText(/Everything on this device works as usual/)).toBeVisible();
    await guest.context().close();
  } finally {
    await boss.getByRole('button', { name: 'Open the server' }).click();
  }
  await expect(boss.getByText('The server is open.').first()).toBeVisible();
  await pressSync(page);
  await expect(page.getByText(/Up to date/)).toBeVisible();

  const row = boss.getByRole('listitem').filter({ hasText: number });
  await row.getByRole('button', { name: 'Pause' }).click();
  await dlg(boss).getByRole('button', { name: 'Pause account' }).click();
  await expect(row).toContainText('(paused)');
  await pressSync(page);
  await expect(page.getByText(/This account was paused/)).toBeVisible();
  await row.getByRole('button', { name: 'Resume' }).click();
  await expect(row).not.toContainText('(paused)');
  await pressSync(page);
  await expect(page.getByText(/Up to date/)).toBeVisible();

  // Removing takes two steps, and leaves what is on the person's device.
  await expect(row.getByRole('button', { name: 'Remove' })).toHaveCount(0);
  await row.getByRole('button', { name: 'Pause' }).click();
  await dlg(boss).getByRole('button', { name: 'Pause account' }).click();
  await row.getByRole('button', { name: 'Remove' }).click();
  if (process.env.SHOTS) await boss.screenshot({ path: `${process.env.SHOTS}/${test.info().project.name}-remove.png` });
  await dlg(boss).getByRole('button', { name: 'Remove account' }).click();
  await expect(boss.getByText('Account removed.')).toBeVisible();
  await expect(boss.locator('main')).not.toContainText(number);
  await pressSync(page);
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await open(page, 'accounts');
  await expect(page.getByText('This device is signed out')).toBeVisible();
  await expect(page.getByText('Cash').first()).toBeVisible();
  await boss.context().close();
});

test('login: the notification switch follows the browser’s permission without a refresh', async ({ page }) => {
  // The browser's own part is replaced: a test can't press its question, and real ones need Google's or Apple's service.
  await page.addInitScript(() => {
    const w = window as any,
      status = new EventTarget();
    let sub: object | null = null;
    w.now = 'denied';
    w.allow = (p: string) => ((w.now = p), status.dispatchEvent(new Event('change')));
    Object.defineProperty(w, 'Notification', {
      value: {
        get permission() {
          return w.now;
        },
        // Put away in the address bar: no answer ever comes.
        requestPermission: () => new Promise(() => {}),
      },
    });
    Object.defineProperty(navigator, 'permissions', { value: { query: async () => status } });
    w.PushManager ??= class {};
    Object.defineProperty(ServiceWorkerRegistration.prototype, 'pushManager', {
      value: {
        getSubscription: async () => sub,
        subscribe: async () =>
          (sub = {
            endpoint: 'http://localhost:5196/push/switch',
            options: {},
            unsubscribe: async () => !(sub = null),
          }),
      },
    });
  });
  await firstDevice(page, someone());
  const allow = (p: string) => page.evaluate(p => (window as any).allow(p), p);
  await expect(page.getByText('Notifications from ExFin are blocked')).toBeVisible();
  await allow('default');
  await page.getByRole('button', { name: 'Turn on notifications' }).click();
  await expect(page.getByRole('button', { name: 'Turning on…' })).toBeVisible();
  await allow('granted');
  await expect(page.getByText('On for this device.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Turn off notifications' })).toBeEnabled();
  await allow('denied');
  await expect(page.getByText('Notifications from ExFin are blocked')).toBeVisible();
  await allow('granted');
  await expect(page.getByText('On for this device.')).toBeVisible();
});

/** @alone: while it runs, everyone new has to ask. */
test('asking for an account: wait or go on offline, then approved or rejected @alone', async ({ page, browser }) => {
  test.setTimeout(120_000);
  test.skip(test.info().project.name === 'android-device', 'Needs a second, separate browser.');
  const shot = async (p: Page, name: string) => {
    await still(p);
    expect((await new AxeBuilder({ page: p }).analyze()).violations.map(v => v.id)).toEqual([]);
    if (process.env.SHOTS)
      await p.screenshot({ path: `${process.env.SHOTS}/${test.info().project.name}-${name}.png`, fullPage: true });
  };
  const boss = await admin(browser),
    email = someone(),
    first = boss.getByRole('checkbox', { name: 'New people have to be approved by me first' });
  await boss.getByRole('button', { name: 'Manage the server' }).click();
  await first.click();
  await expect(boss.getByText('New people have to ask you first.')).toBeVisible();
  try {
    await start(page, 'GBP', SITE);
    await addAccount(page, 'Bank', '100');
    await open(page, 'account');
    await expect(page.getByText(/Unless the administrator of this server invited you/)).toBeVisible();
    await google(page, email);
    await expect(page.getByRole('heading', { name: 'Waiting for approval' })).toBeVisible();
    await expect(page.getByText(`Signed in as ${email}.`)).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Hear the answer' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Buy me a coffee' })).toHaveAttribute('href', /\/exfin$/);
    await shot(page, 'waiting');
    await page.getByRole('button', { name: 'Continue offline' }).click();
    await addAccount(page, 'Cash', '5');

    // The administrator sees it without a refresh, after the next sync.
    await open(boss, 'account');
    await pressSync(boss);
    await expect(boss.getByText('Someone asks for an account on your server.')).toBeVisible();
    await boss.getByRole('button', { name: 'Look' }).click();
    const row = (who: string) => boss.getByRole('listitem').filter({ hasText: who });
    await expect(row(email)).toBeVisible();
    await shot(boss, 'asking');
    await row(email).getByRole('button', { name: 'Approve' }).click();
    await expect(row(email)).toHaveCount(0);

    // The next time ExFin looks, it says so, and everything goes online.
    await page.reload();
    await expect(page.getByText('You were approved.')).toBeVisible();
    await page.getByRole('button', { name: 'Move it online' }).click();
    await expect(page.getByText(`Signed in as ${email}. This account is new.`)).toBeVisible();
    await page.getByRole('button', { name: 'Save words and turn on' }).click();
    await takeWords(page);
    await noDrive(page);
    await open(page, 'account');
    await expect(page.getByText(/Up to date/)).toBeVisible();
    await expect(page.getByText(`Google account: ${email}`)).toBeVisible();

    // Someone else, without anything on the device yet, is rejected.
    const other = await another(browser),
      no = someone();
    await other.goto(SITE);
    await expect(other.getByRole('link', { name: /on its website/ })).toHaveAttribute('target', '_blank');
    await google(other, no);
    await expect(other.getByRole('heading', { name: 'Waiting for approval' })).toBeVisible();
    await boss.reload();
    await row(no).getByRole('button', { name: 'Reject' }).click();
    await expect(row(no)).toHaveCount(0);
    await expect(boss.getByText('(rejected)').first()).toBeVisible();
    await other.reload();
    await expect(other.getByRole('heading', { name: 'Your request was not approved' })).toBeVisible();
    await shot(other, 'rejected');
    await other.getByRole('button', { name: 'Set up ExFin offline' }).click();
    await expect(other.getByText(/was not approved\. You can use ExFin offline/)).toBeVisible();
    await other.getByRole('button', { name: 'Start', exact: true }).click();
    await expect(other.getByRole('heading', { name: /Welcome to ExFin/ })).toBeVisible();
    await open(other, 'notices');
    await expect(other.getByText('Your request for an ExFin account was not approved.')).toBeVisible();
    await other.context().close();

    // Someone the administrator invited does not have to ask: they sign in, and accept.
    const invited = someone(),
      friend = await another(browser);
    await boss.addInitScript(() => {
      Object.defineProperty(navigator, 'share', {
        value: async (x: { text: string }) => void (document.title = x.text),
      });
    });
    await boss.reload();
    await expect(boss.getByText(/Not those you invite yourself/)).toBeVisible();
    await boss.getByRole('link', { name: 'People', exact: true }).last().click();
    await boss.locator('main').getByRole('button', { name: 'Add person' }).click();
    await dlg(boss).getByLabel('Name').fill('Friend');
    await dlg(boss).getByRole('button', { name: 'Add person' }).click();
    await expect(dlg(boss)).toBeHidden();
    await boss
      .locator('main')
      .getByRole('button', { name: /^Friend/ })
      .click();
    await boss.getByRole('button', { name: 'Invite Friend' }).click();
    await dlg(boss).getByLabel('Their email').fill(invited);
    await dlg(boss).getByLabel('Your name').fill('Boss');
    await dlg(boss).getByRole('button', { name: 'Make invitation' }).click();
    await expect(boss.getByText(/so they can start at once/)).toBeVisible();
    await shot(boss, 'invited');
    await boss.getByRole('button', { name: 'Send the link' }).click();
    await expect(boss).toHaveTitle(/#\/join\//);
    await friend.goto(/http\S+/.exec(await boss.title())![0]);
    await expect(friend.getByText(/A friend invited you to share bills/)).toBeVisible();
    await friend.getByRole('button', { name: 'Start', exact: true }).click();
    await friend.getByRole('button', { name: 'Go to sign-in' }).click();
    await google(friend, invited);
    await expect(friend.getByText(`Signed in as ${invited}. This account is new.`)).toBeVisible();
    await expect(friend.getByText('Waiting for approval')).toHaveCount(0);
    await friend.getByRole('button', { name: 'Save words and turn on' }).click();
    await takeWords(friend);
    await noDrive(friend);
    await open(friend, 'join');
    await expect(friend.getByRole('heading', { name: 'Boss wants to share bills with you' })).toBeVisible();
    await friend.getByLabel('Your name').fill('Friend');
    await friend.getByRole('button', { name: 'Accept' }).click();
    await expect(friend.getByText(/You now share bills with Boss/)).toBeVisible();
    await friend.context().close();
  } finally {
    await open(boss, 'admin');
    await first.click();
    await expect(boss.getByText('New people can start at once.')).toBeVisible();
  }
  await boss.context().close();
});
