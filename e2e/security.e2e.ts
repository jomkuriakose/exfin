import {
  addAccount,
  dlg,
  expect,
  getWords,
  newTx,
  oldVersion,
  onDisk,
  open,
  openAnew,
  sample,
  saveTx,
  start,
  test,
} from './helpers';
import type { Page } from '@playwright/test';

const PASS = 'correct horse';
async function lockOn(page: Page) {
  const words = await getWords(page);
  await page.getByRole('button', { name: 'Turn on app lock' }).click();
  await dlg(page).getByLabel('New passphrase').fill(PASS);
  await dlg(page).getByLabel('Type it again').fill(PASS);
  await dlg(page).getByRole('button', { name: 'Turn on' }).click();
  await expect(dlg(page)).toBeHidden();
  await page.waitForFunction(() => !history.state?.dialog); /* as in saveTx */
  return words;
}
const locked = (page: Page) => page.getByRole('heading', { name: 'ExFin is locked' });

test('moves data from version 1.0 and leaves nothing readable', async ({ page }) => {
  await oldVersion(page, sample(40).tables);
  expect(await onDisk(page)).toContain('Dinner');
  await page.goto('/');
  await open(page, 'transactions');
  await expect(page.locator('main')).toContainText('41 transactions');
  await expect(page.getByText(/Save your recovery words/)).toBeVisible();
  const check = async () => {
    const disk = await onDisk(page);
    expect(disk.length).toBeGreaterThan(5000);
    for (const s of ['Dinner', 'Shop', 'Priya', 'Current', 'transactions', 'frequency'])
      expect(disk, s).not.toContain(s);
  };
  await check();
  await page.reload();
  await open(page, 'transactions');
  await expect(page.locator('main')).toContainText('41 transactions');
  await check();
});
test('the lock button locks every open tab, and unlocking comes back to the same page', async ({ page, context }) => {
  await start(page);
  await addAccount(page, 'Secret bank', '42');
  const lock = page.getByRole('button', { name: 'Lock ExFin' });
  // Nothing to lock with yet: it shows where to turn that on.
  await lock.click();
  await expect(page.getByRole('heading', { name: 'Security', exact: true })).toBeVisible();
  await expect(page.getByText('Turn on app lock first.')).toBeVisible();
  await lockOn(page);
  await page.goto('/#/accounts');
  await expect(page.getByText('Secret bank').first()).toBeVisible();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${test.info().project.name}-lock.png` });
  // Another look, so that a plain lock screen would show. And any sight of the start page is written down.
  await page.goto('/#/look');
  await page.locator('.designs label').filter({ hasText: 'Flat' }).first().click();
  await expect(page.locator('html')).toHaveAttribute('data-design', 'flat');
  const look = await page.evaluate(() => localStorage.getItem('look'));
  await page.goto('/#/accounts');
  await page.evaluate(() => {
    new MutationObserver(() => {
      if (document.querySelector('.welcome.first')) sessionStorage.setItem('glimpse', '1');
    }).observe(document.body, { childList: true, subtree: true });
  });
  const other = await context.newPage();
  await other.goto('/#/accounts');
  await other.getByLabel('Passphrase').fill(PASS);
  await other.getByRole('button', { name: 'Unlock' }).click();
  await expect(other.getByText('Secret bank').first()).toBeVisible();
  // This one has a form open. It is gone after unlocking, and so are its steps for the Back button.
  await other.getByRole('button', { name: 'Add account' }).click();
  await dlg(other).getByLabel('Name').fill('Half');
  await lock.click();
  for (const p of [page, other]) {
    await expect(locked(p)).toBeVisible();
    await expect(p.getByText('Secret bank')).toHaveCount(0);
  }
  await expect(page.locator('html')).toHaveAttribute('data-design', 'flat');
  expect(await page.evaluate(() => [localStorage.getItem('look'), sessionStorage.getItem('glimpse')])).toEqual([
    look,
    null,
  ]);
  // Nothing of ExFin is left to go back to, so a phone's Back button closes it.
  const index = () => page.evaluate(() => (window as any).navigation?.currentEntry.index ?? 0);
  await expect.poll(index).toBe(0);
  await expect(page).toHaveURL(/#\/accounts$/);
  await page.getByLabel('Passphrase').fill(PASS);
  await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(page.getByRole('heading', { name: 'Accounts', exact: true })).toBeVisible();
  await expect(page.getByText('Secret bank').first()).toBeVisible();
  await other.getByLabel('Passphrase').fill(PASS);
  await other.getByRole('button', { name: 'Unlock' }).click();
  await expect(other.getByText('Secret bank').first()).toBeVisible();
  await expect(dlg(other)).toHaveCount(0);
  expect(await other.evaluate(() => history.state?.dialog)).toBeUndefined();
});
test('app lock: wrong passphrase, right one, forgotten one', async ({ page }) => {
  await start(page);
  await addAccount(page, 'Secret bank', '42');
  await open(page, 'security');
  await expect(page.getByRole('button', { name: 'Turn on app lock' })).toBeDisabled();
  const words = await lockOn(page);
  await openAnew(page);
  await page.goto('/#/accounts');
  await page.reload();
  await expect(locked(page)).toBeVisible();
  await expect(page.getByText('Secret bank')).toHaveCount(0);
  // On a phone the keyboard waits until the box is tapped. With a real one, typing can start at once.
  const typing = () => page.evaluate(() => document.activeElement!.tagName === 'INPUT'),
    touch = await page.evaluate(() => matchMedia('(pointer: coarse)').matches);
  await page.waitForTimeout(400);
  expect(await typing()).toBe(!touch);
  await page.getByLabel('Passphrase').click();
  expect(await typing()).toBe(true);
  await page.getByLabel('Passphrase').fill('wrong one');
  await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(page.getByText('not the right passphrase')).toBeVisible();
  await page.getByLabel('Passphrase').fill(PASS);
  await page.getByLabel('Passphrase').press('Enter');
  await expect(page.getByText('Secret bank').first()).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'I forgot my passphrase' }).click();
  await page.getByLabel('Your 12 recovery words').fill(words);
  await page.getByRole('button', { name: 'Unlock' }).click();
  await page.getByLabel('New passphrase').fill('battery staple');
  await page.getByLabel('Type it again').fill('battery staple');
  await page.getByRole('button', { name: 'Save and open' }).click();
  await expect(page.getByText('Secret bank').first()).toBeVisible();
  await page.reload();
  await page.getByLabel('Passphrase').fill('battery staple');
  await page.getByRole('button', { name: 'Unlock' }).click();
  await open(page, 'security');
  await page.getByRole('button', { name: 'Turn off', exact: true }).click();
  await expect(dlg(page)).toBeVisible();
  expect(await typing()).toBe(!touch);
  await dlg(page).getByLabel('Your passphrase').fill('battery staple');
  await dlg(page).getByRole('button', { name: 'Turn off', exact: true }).click();
  await expect(page.getByText('App lock is off: anyone')).toBeVisible();
  await page.goto('/#/accounts');
  await page.reload();
  await expect(page.getByText('Secret bank').first()).toBeVisible();
});
test('app lock: locks by itself after time in the background', async ({ page }) => {
  await start(page);
  await lockOn(page);
  await page.getByLabel(/Lock after/).selectOption('1');
  await expect(page.getByLabel(/Lock after/)).toHaveValue('1');
  // Stands in for switching away: a test browser always reports its page as visible.
  const away = (minutes: number) =>
    page.evaluate(async minutes => {
      const real = Date.now,
        set = (v: string) => {
          Object.defineProperty(document, 'visibilityState', { value: v, configurable: true });
          document.dispatchEvent(new Event('visibilitychange'));
        };
      set('hidden');
      await new Promise(r => setTimeout(r, 100));
      Date.now = () => real() + minutes * 60_000;
      set('visible');
      await new Promise(r => setTimeout(r, 100));
      Date.now = real;
    }, minutes);
  await away(0.5);
  await expect(page.getByRole('heading', { name: 'Security', exact: true })).toBeVisible();
  await away(1.1).catch(() => {}); // the page starts over
  await expect(locked(page)).toBeVisible();
});
/** Moves the page's clock on, without touching anything. */
const later = (page: Page, seconds: number) =>
  page.evaluate(s => {
    const now = Date.now;
    Date.now = () => now() + s * 1000;
  }, seconds);
test('app lock: locks by itself when nobody uses it, also in sight', async ({ page }) => {
  await start(page);
  await addAccount(page, 'Secret bank', '42');
  await lockOn(page);
  await page.getByLabel(/Lock after/).selectOption('1');
  await expect(page.getByLabel(/Lock after/)).toHaveValue('1');
  await open(page, 'accounts');
  const bank = page.getByText('Secret bank').first();
  // In use: more than a minute in all, but never a minute without a key.
  for (let i = 0; i < 2; i++) {
    await later(page, 45);
    await page.keyboard.press('Shift');
  }
  await page.waitForTimeout(5500); // it looks every 5 seconds
  await expect(bank).toBeVisible();
  // Also with a form open, which closes as ExFin locks.
  await page.getByRole('button', { name: 'Add account' }).click();
  await dlg(page).getByLabel('Name').fill('Half');
  await later(page, 61);
  await expect(locked(page)).toBeVisible({ timeout: 10_000 });
  await expect(bank).toHaveCount(0);
  await expect(page).toHaveURL(/#\/accounts$/);
  // Locked stays locked, however often the page is refreshed.
  await page.reload();
  await expect(locked(page)).toBeVisible();
  await page.getByLabel('Passphrase').fill(PASS);
  await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(bank).toBeVisible();
  // The first touch after a long time, as on a computer that slept, locks too instead of counting as use.
  await later(page, 61);
  await page.keyboard.press('Shift');
  await expect(bank).toHaveCount(0, { timeout: 3000 }); // at once, not only when it next looks
  await expect(locked(page)).toBeVisible();
});
test('app lock: refreshing the page does not lock it, a new tab does', async ({ page, context }) => {
  await start(page);
  await addAccount(page, 'Secret bank', '42');
  await lockOn(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  for (const after of ['5', '0']) {
    await open(page, 'security');
    await page.getByLabel(/Lock after/).selectOption(after);
    await expect(page.getByLabel(/Lock after/)).toHaveValue(after);
    await open(page, 'accounts');
    for (let i = 0; i < 3; i++) {
      await page.reload();
      await expect(page.getByText('Secret bank').first()).toBeVisible();
      await expect(locked(page)).toHaveCount(0);
    }
  }
  // What it opened with is used up, and none of it is in the browser's storage.
  expect(await page.evaluate(() => sessionStorage.getItem('refresh'))).toBeNull();
  // The data can be changed, so the keys are whole.
  await addAccount(page, 'Second bank', '7');
  await page.goto('/#/accounts');
  await expect(page.getByText('Second bank').first()).toBeVisible();
  const other = await context.newPage();
  await other.goto('/#/accounts');
  await expect(locked(other)).toBeVisible();
  await other.close();
  await page.getByRole('button', { name: 'Lock ExFin' }).click();
  await expect(locked(page)).toBeVisible();
  // The lock screen goes back to the first page of the history. A refresh in that moment would be forgotten.
  await page.waitForFunction(() => !((window as any).navigation?.currentEntry?.index > 0));
  await page.reload();
  await expect(locked(page)).toBeVisible();
});
test('app lock: fingerprint', async ({ page }, info) => {
  test.skip(
    !['desktop', 'android'].includes(info.project.name),
    'Needs a simulated fingerprint reader, which only this browser offers.',
  );
  const c = await page.context().newCDPSession(page);
  await c.send('WebAuthn.enable');
  const { authenticatorId } = await c.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      ctap2Version: 'ctap2_1',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      hasPrf: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  await start(page);
  await lockOn(page);
  await page.getByRole('button', { name: 'Add fingerprint or face' }).click();
  await dlg(page).getByLabel('Your passphrase').fill('wrong one');
  await dlg(page).getByRole('button', { name: 'Continue' }).click();
  await expect(dlg(page).getByText('not the right passphrase')).toBeVisible();
  await dlg(page).getByLabel('Your passphrase').fill(PASS);
  await dlg(page).getByRole('button', { name: 'Continue' }).click();
  await expect(dlg(page)).toBeHidden();
  // Real Chrome on Android gives the secret only with a passkey. This reader gives it always, so look at what was made.
  const { credentials } = await c.send('WebAuthn.getCredentials', { authenticatorId });
  expect(credentials.map(x => x.isResidentCredential)).toEqual([info.project.name === 'android']);
  await openAnew(page);
  await page.reload();
  await page.getByRole('button', { name: 'Use fingerprint or face' }).click();
  await expect(page.getByRole('heading', { name: 'Security', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Remove fingerprint or face' }).click();
  await expect(page.getByRole('button', { name: 'Add fingerprint or face' })).toBeVisible();
});
test('two tabs stay in step, and erasing one clears the other', async ({ page }) => {
  await start(page);
  await addAccount(page, 'Bank', '100');
  const other = await page.context().newPage();
  await other.goto('/#/accounts');
  await expect(other.locator('main')).toContainText('£100.00');
  await page.bringToFront();
  await newTx(page);
  await dlg(page).getByLabel('Amount').fill('30');
  await dlg(page).getByLabel('Description').fill('Lunch');
  await saveTx(page);
  await expect(other.locator('main')).toContainText('£70.00');
  await open(page, 'settings');
  await page.getByRole('button', { name: 'Erase this device' }).click();
  await dlg(page).getByRole('button', { name: 'Erase everything' }).click();
  await expect(page.getByRole('button', { name: 'Start' })).toBeVisible();
  await expect(other.getByRole('button', { name: 'Start' })).toBeVisible();
  await other.close();
});
