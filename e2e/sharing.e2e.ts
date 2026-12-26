import AxeBuilder from '@axe-core/playwright';
import type { Browser, Page } from '@playwright/test';
import {
  setDate,
  addAccount,
  dlg,
  expect,
  noDrive,
  open,
  pressSync,
  saveTx,
  start,
  takeWords,
  test,
  still,
} from './helpers';

/** Two people, each with their own browser, on ExFin with its server and a stand-in for Google.
 * On a phone or emulator, Ann is on the phone and the other person in Chrome on this computer. */
const SITE = 'http://localhost:5197';
test.use({ baseURL: SITE });
async function signUp(p: Page, email: string) {
  await open(p, 'account');
  await p.getByRole('button', { name: 'Sign in with Google' }).click();
  await p.getByLabel('Email').fill(email);
  await p.getByRole('button', { name: 'Continue' }).click();
  await p.getByRole('button', { name: 'Save words and turn on' }).click();
  await takeWords(p);
  await noDrive(p);
  await expect(p.getByText(/Up to date/)).toBeVisible();
}
const another = async (browser: Browser, like: object) =>
  (await browser.newContext({ ...like, locale: 'en-GB', baseURL: SITE })).newPage();
async function sync(p: Page) {
  await open(p, 'account');
  await pressSync(p);
  await expect(p.getByRole('button', { name: 'Sync now' })).toBeEnabled();
  await expect(p.getByText(/Up to date/)).toBeVisible();
}
const person = async (p: Page, name: string) => {
  await open(p, name === 'Trip' ? 'shared' : 'people');
  await p
    .locator('main')
    .getByRole('button', { name: new RegExp(`^${name}`) })
    .click();
};
const look = async (p: Page) => {
  // Forms fade in: measure colours when that is over.
  await still(p);
  expect((await new AxeBuilder({ page: p }).analyze()).violations.map(v => v.id + ' ' + v.nodes[0].html)).toEqual([]);
};
const shot = async (p: Page, name: string) => {
  if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/${test.info().project.name}-${name}.png` });
};

test('friends: invite, accept, both edit, conflict, delete and bring back', async ({
  page: ann,
  browser,
  viewport,
}) => {
  test.setTimeout(120_000);
  const id = crypto.randomUUID().slice(0, 8),
    bob = await another(browser, { viewport });
  await ann.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { value: async (x: { text: string }) => void (document.title = x.text) });
  });
  await start(ann, 'GBP', SITE);
  await addAccount(ann, 'Ann bank', '500');
  // A bill with Bob from before he used ExFin.
  await open(ann, 'people');
  await ann.locator('main').getByRole('button', { name: 'Add person' }).click();
  await dlg(ann).getByLabel('Name').fill('Bob');
  await dlg(ann).getByRole('button', { name: 'Add person' }).click();
  await person(ann, 'Bob');
  await ann.getByRole('button', { name: 'Split a bill' }).click();
  await dlg(ann).getByLabel('Amount').first().fill('40');
  await dlg(ann).getByLabel('Description').fill('Old dinner');
  await dlg(ann).getByRole('button', { name: 'More details' }).click();
  await dlg(ann).getByLabel('Note').fill('my private note');
  await saveTx(ann);
  await signUp(ann, `ann-${id}@example.com`);
  await person(ann, 'Bob');
  await ann.getByRole('button', { name: 'Invite Bob' }).click();
  await dlg(ann).getByLabel('Their email').fill(`bob-${id}@example.com`);
  await dlg(ann).getByLabel('Your name').fill('Ann');
  await expect(dlg(ann).getByText(/1 earlier bill/)).toBeVisible();
  await look(ann);
  await shot(ann, 'invite');
  await dlg(ann).getByRole('button', { name: 'Make invitation' }).click();
  await ann.getByRole('button', { name: 'Send the link' }).click();
  const link = /http\S+/.exec(await ann.title())![0];

  // Bob is new: the invitation waits while he sets up.
  await bob.goto(link);
  await expect(bob.getByText('A friend invited you')).toBeVisible();
  expect(bob.url()).toBe(`${SITE}/#/join`);
  await bob.getByLabel('Main currency').selectOption('GBP');
  await bob.getByRole('button', { name: 'Start' }).click();
  await expect(bob.getByText('A friend wants to share bills with you')).toBeVisible();
  await signUp(bob, `bob-${id}@example.com`);
  await bob.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(bob.getByText('Ann wants to share bills with you')).toBeVisible();
  await bob.getByLabel('Your name').fill('Bobby');
  await look(bob);
  await shot(bob, 'accept');
  await bob.getByRole('button', { name: 'Accept' }).click();
  await expect(bob.getByText('You now share bills with Ann')).toBeVisible();
  await sync(ann);
  await sync(bob);
  await person(bob, 'Ann');
  await expect(bob.locator('.hero')).toHaveText('£20.00');
  await expect(bob.getByText('You owe Ann').first()).toBeVisible();
  await bob.getByRole('button', { name: /Old dinner/ }).click();
  await expect(dlg(bob).getByText(/Added by Ann/)).toBeVisible();
  await dlg(bob).getByRole('button', { name: 'More details' }).click();
  await expect(dlg(bob).getByLabel('Note')).toHaveValue('');
  await look(bob);
  await shot(bob, 'bill');

  // Bob edits Ann's bill, while Ann has it open with an older version.
  await person(ann, 'Bob');
  await ann.getByRole('button', { name: /Old dinner/ }).click();
  await dlg(ann).getByLabel('Description').fill('Pizza');
  await dlg(bob).getByLabel('Amount').first().fill('60');
  await dlg(bob).getByRole('button', { name: 'Save changes' }).click();
  await expect(dlg(bob)).toBeHidden();
  await sync(bob);
  await ann.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); // her app looks for news
  await ann.waitForTimeout(1500);
  await dlg(ann).getByRole('button', { name: 'Save changes' }).click();
  await expect(dlg(ann)).toBeHidden();
  await sync(ann);
  await sync(bob);
  for (const [p, name] of [
    [ann, 'Bob'],
    [bob, 'Ann'],
  ] as const) {
    await person(p, name);
    await expect(p.locator('.hero')).toHaveText('£30.00');
    await expect(p.getByRole('button', { name: /Pizza/ })).toBeVisible();
  }
  // What was there before can be brought back.
  await ann.getByRole('button', { name: /Pizza/ }).click();
  await expect(dlg(ann).getByLabel('Note')).toHaveValue('my private note');
  await dlg(ann).getByText('Earlier versions').click();
  await expect(dlg(ann).getByRole('listitem').filter({ hasText: '£40.00' }).first()).toBeVisible();
  await shot(ann, 'history');
  await dlg(ann).getByRole('button', { name: 'Close' }).click();

  // Ann wants to be told. The browser's own part is replaced: real ones need Google's or Apple's service.
  const address = `http://localhost:5196/push/${id}`;
  await ann.evaluate(to => {
    let sub: object | null = null;
    const w = window as any;
    Object.defineProperty(w, 'Notification', {
      value: { permission: 'granted', requestPermission: async () => 'granted' },
      configurable: true,
    });
    w.PushManager ??= class {};
    Object.defineProperty(ServiceWorkerRegistration.prototype, 'pushManager', {
      value: {
        getSubscription: async () => sub,
        subscribe: async () => (sub = { endpoint: to, options: {}, unsubscribe: async () => !(sub = null) }),
      },
      configurable: true,
    });
  }, address);
  await open(ann, 'account');
  await ann.getByRole('button', { name: 'Turn on notifications' }).click();
  await expect(ann.getByText('On for this device.')).toBeVisible();
  await look(ann);
  await shot(ann, 'news');
  const arrived = async () => (await fetch(address)).json();
  expect(await arrived()).toEqual([]);

  // Bob adds one of his own.
  await bob.getByRole('button', { name: 'Split a bill' }).click();
  await dlg(bob).getByLabel('Amount').first().fill('10');
  await dlg(bob).getByLabel('Description').fill('Taxi');
  await saveTx(bob);
  await sync(bob);
  await expect.poll(arrived).toEqual([{ size: 0, signed: true }]); // told, but not what
  await sync(ann);
  await person(ann, 'Bob');
  await expect(ann.getByRole('button', { name: /Taxi/ })).toBeVisible();
  // The bell tells what Bob did, and leads to it.
  const bell = ann.getByRole('link', { name: /^Notifications, \d+ new$/ });
  await expect(bell).toBeVisible();
  await open(ann, 'notices');
  await ann.getByRole('button', { name: 'Friends', exact: true }).click();
  await expect(ann.getByText('Bob added Taxi, £10.00.')).toBeVisible();
  await expect(ann.getByText('Amount: £40.00 → £60.00')).toBeVisible();
  await look(ann);
  await shot(ann, 'friends');
  await ann.getByRole('button', { name: /Bob added Taxi/ }).click();
  await expect(ann.locator('.tx')).toHaveCount(1);
  await expect(bell).toHaveCount(0); // seen
  await person(ann, 'Bob');

  // Deleted by one, brought back by the other.
  await ann.getByRole('button', { name: /Taxi/ }).click();
  await dlg(ann).getByRole('button', { name: 'Delete' }).click();
  await expect(dlg(ann)).toBeHidden();
  await ann.waitForFunction(() => !history.state?.dialog); /* as in saveTx */
  await sync(ann);
  await sync(bob);
  await open(bob, 'shared');
  await bob.getByText('Deleted shared bills').click();
  await look(bob);
  await bob.getByRole('button', { name: 'Bring back' }).click();
  await sync(bob);
  await sync(ann);
  await person(ann, 'Bob');
  await expect(ann.getByRole('button', { name: /Taxi/ })).toBeVisible();

  await shot(ann, 'person');
  await ann.getByRole('button', { name: 'Stop sharing' }).click();
  await dlg(ann).getByRole('button', { name: 'Stop sharing' }).click();
  await expect(ann.getByRole('button', { name: 'Invite Bob' })).toBeVisible();
  await expect(ann.getByRole('button', { name: /Taxi/ })).toBeVisible();
  await bob.context().close();
});
test('friends: a shared group, both change the amount, and leaving', async ({ page: ann, browser, viewport }) => {
  test.setTimeout(120_000);
  const id = crypto.randomUUID().slice(0, 8),
    bob = await another(browser, { viewport });
  await ann.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { value: async (x: { text: string }) => void (document.title = x.text) });
  });
  await start(ann, 'GBP', SITE);
  await open(ann, 'shared');
  await ann.locator('main').getByRole('button', { name: 'Add group' }).click();
  await dlg(ann).getByLabel('Group name').fill('Trip');
  for (const name of ['Bob', 'Cat']) {
    await dlg(ann).getByLabel('Add a person').fill(name);
    await dlg(ann).getByLabel('Add a person').press('Enter');
    await expect(dlg(ann).getByRole('button', { name: `Remove ${name}` })).toBeVisible();
  }
  await dlg(ann).getByRole('button', { name: 'Add group' }).click();
  await expect(dlg(ann)).toBeHidden();
  await person(ann, 'Trip');
  await ann.getByRole('button', { name: 'Add bill' }).click();
  await dlg(ann).getByLabel('Amount').first().fill('90');
  await dlg(ann).getByLabel('Description').fill('Hotel');
  await saveTx(ann);
  await signUp(ann, `ann-${id}@example.com`);
  await person(ann, 'Bob');
  await ann.getByRole('button', { name: 'Invite Bob' }).click();
  await dlg(ann).getByLabel('Their email').fill(`bob-${id}@example.com`);
  await dlg(ann).getByLabel('Your name').fill('Ann');
  await expect(dlg(ann).getByText('Everything in Trip.')).toBeVisible();
  await dlg(ann).getByRole('button', { name: 'Make invitation' }).click();
  await ann.getByRole('button', { name: 'Send the link' }).click();
  const link = /http\S+/.exec(await ann.title())![0];
  await start(bob, 'GBP', SITE);
  await signUp(bob, `bob-${id}@example.com`);
  await bob.goto(link);
  await bob.getByLabel('Your name').fill('Bob');
  await bob.getByRole('button', { name: 'Accept' }).click();
  await expect(bob.getByText('You now share bills with Ann')).toBeVisible();
  await sync(ann);
  await sync(bob);
  // Bob sees the group with Cat in it, who has no ExFin.
  await person(bob, 'Trip');
  await expect(bob.getByText(/Shared in ExFin with Ann/)).toBeVisible();
  await expect(bob.locator('main')).toContainText('Cat');
  await expect(bob.getByRole('button', { name: 'Delete' })).toHaveCount(0);
  await look(bob);
  // Ann makes it an activity with a budget, and Bob sees that too.
  await person(ann, 'Trip');
  await ann.getByRole('button', { name: 'Edit' }).click();
  await dlg(ann).getByRole('button', { name: 'Make it an activity' }).click();
  await setDate(ann, dlg(ann).getByLabel('From (optional)'), '2026-12-01');
  await setDate(ann, dlg(ann).getByLabel('To (optional)'), '2026-12-05');
  await dlg(ann)
    .getByLabel(/^Budget for all/)
    .fill('200');
  await dlg(ann).getByRole('button', { name: 'Save activity' }).click();
  await expect(dlg(ann)).toBeHidden();
  await sync(ann);
  await sync(bob);
  await person(bob, 'Trip');
  await expect(bob.locator('main')).toContainText('1 Dec to 5 Dec');
  await expect(bob.locator('main')).toContainText('£110.00 left');

  // Both change the amount before hearing from each other. The first one saved stands.
  for (const [p, amount] of [
    [ann, '120'],
    [bob, '150'],
  ] as const) {
    await p.context().setOffline(true);
    await person(p, 'Trip');
    await p.getByRole('button', { name: /Hotel/ }).click();
    await dlg(p).getByLabel('Amount').first().fill(amount);
    await saveTx(p);
  }
  for (const p of [ann, bob]) {
    await p.context().setOffline(false);
    await sync(p);
  }
  await open(bob, 'home');
  await bob.getByRole('button', { name: /Hotel.*You both changed the amounts/ }).click();
  await expect(dlg(bob).getByText(/both changed the amounts/)).toContainText('£150.00');
  await expect(dlg(bob).getByLabel('Amount').first()).toHaveValue('120.00');
  await look(bob);
  await shot(bob, 'conflict');
  await dlg(bob).getByRole('button', { name: 'Use mine' }).click();
  await expect(dlg(bob)).toBeHidden();
  await sync(bob);
  await sync(ann);
  await open(bob, 'home');
  await expect(bob.getByText('Shared bills to check')).toHaveCount(0);
  await person(ann, 'Trip');
  await expect(ann.getByRole('button', { name: /Hotel/ })).toContainText('£150.00');

  // After Bob leaves, both keep the bills, and changes stay on one side.
  await person(bob, 'Trip');
  await bob.getByRole('button', { name: 'Leave' }).click();
  await dlg(bob).getByRole('button', { name: 'Leave group' }).click();
  await expect(
    bob.getByRole('button', { name: 'Delete' }).or(bob.getByRole('button', { name: 'Archive' })),
  ).toBeVisible();
  await sync(ann);
  await person(ann, 'Trip');
  await ann.getByRole('button', { name: /Hotel/ }).click();
  await dlg(ann).getByLabel('Amount').first().fill('30');
  await saveTx(ann);
  await sync(ann);
  await sync(bob);
  await person(bob, 'Trip');
  await expect(bob.getByRole('button', { name: /Hotel/ })).toContainText('£150.00');
  await bob.context().close();
});
test('friends: wrong account, wrong link, and pasting a link', async ({ page: ann, browser, viewport }) => {
  test.setTimeout(120_000); // two people sign up, which takes long on a busy computer
  const id = crypto.randomUUID().slice(0, 8),
    eve = await another(browser, { viewport });
  await ann.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { value: async (x: { text: string }) => void (document.title = x.text) });
  });
  await start(ann, 'GBP', SITE);
  await open(ann, 'people');
  await ann.locator('main').getByRole('button', { name: 'Add person' }).click();
  await dlg(ann).getByLabel('Name').fill('Bob');
  await dlg(ann).getByLabel('Phone or email').fill(`bob-${id}@example.com`);
  await dlg(ann).getByRole('button', { name: 'Add person' }).click();
  await person(ann, 'Bob');
  await expect(ann.getByText('sign in first')).toBeVisible();
  await signUp(ann, `ann-${id}@example.com`);
  await person(ann, 'Bob');
  await ann.getByRole('button', { name: 'Invite Bob' }).click();
  await expect(dlg(ann).getByLabel('Their email')).toHaveValue(`bob-${id}@example.com`);
  await dlg(ann).getByLabel('Your name').fill('Ann');
  await dlg(ann).getByRole('button', { name: 'Make invitation' }).click();
  await ann.getByRole('button', { name: 'Send the link' }).click();
  const link = /http\S+/.exec(await ann.title())![0];
  await start(eve, 'GBP', SITE);
  await signUp(eve, `eve-${id}@example.com`);
  await open(eve, 'people');
  await eve.getByRole('button', { name: 'Enter an invitation' }).click();
  await eve.getByLabel('Paste the link').fill('https://evil.test/#/join/nope');
  await eve.getByRole('button', { name: 'Continue' }).click();
  await expect(eve.getByText('That is not an ExFin invitation link')).toBeVisible();
  await eve.getByLabel('Paste the link').fill(link);
  await eve.getByRole('button', { name: 'Continue' }).click();
  await expect(eve.getByText('This invitation is for another email address')).toBeVisible();
  await eve.getByRole('button', { name: 'Discard invitation' }).click();
  await ann.getByRole('button', { name: 'Cancel invitation' }).click();
  await expect(ann.getByRole('button', { name: 'Invite Bob' })).toBeVisible();
  await eve.context().close();
});

test('friends: after accepting, the bills appear on both sides without a press or a refresh', async ({
  page: ann,
  browser,
  viewport,
}) => {
  test.setTimeout(120_000);
  const id = crypto.randomUUID().slice(0, 8),
    bob = await another(browser, { viewport });
  await ann.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { value: async (x: { text: string }) => void (document.title = x.text) });
  });
  await start(ann, 'GBP', SITE);
  await open(ann, 'people');
  await ann.locator('main').getByRole('button', { name: 'Add person' }).click();
  await dlg(ann).getByLabel('Name').fill('Bob');
  await dlg(ann).getByRole('button', { name: 'Add person' }).click();
  await person(ann, 'Bob');
  await ann.getByRole('button', { name: 'Split a bill' }).click();
  await dlg(ann).getByLabel('Amount').first().fill('40');
  await dlg(ann).getByLabel('Description').fill('Old dinner');
  await saveTx(ann);
  await signUp(ann, `ann-${id}@example.com`);
  await start(bob, 'GBP', SITE);
  await signUp(bob, `bob-${id}@example.com`);

  await person(ann, 'Bob');
  await ann.getByRole('button', { name: 'Invite Bob' }).click();
  await dlg(ann).getByLabel('Their email').fill(`bob-${id}@example.com`);
  await dlg(ann).getByLabel('Your name').fill('Ann');
  await dlg(ann).getByRole('button', { name: 'Make invitation' }).click();
  await ann.getByRole('button', { name: 'Send the link' }).click();
  await bob.goto(/http\S+/.exec(await ann.title())![0]);
  await bob.getByLabel('Your name').fill('Bob');
  await bob.getByRole('button', { name: 'Accept' }).click();
  await expect(bob.getByText('You now share bills with Ann')).toBeVisible();
  // From here on nobody touches Ann's window, and Bob only looks.
  await expect(bob.getByRole('button', { name: /^Ann/ })).toContainText('£20.00', { timeout: 40_000 });
  await person(bob, 'Ann');
  await bob.getByRole('button', { name: 'Split a bill' }).click();
  await dlg(bob).getByLabel('Amount').first().fill('10');
  await dlg(bob).getByLabel('Description').fill('Taxi');
  await saveTx(bob);
  await expect(ann.getByRole('button', { name: /Taxi/ })).toBeVisible({ timeout: 25_000 });
  await bob.context().close();
});
