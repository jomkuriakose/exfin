import type { Browser, Page } from '@playwright/test';
import {
  setDate,
  addAccount,
  daysAgo,
  dlg,
  expect,
  hardToRead,
  noDrive,
  open,
  pressSync,
  restore,
  sample,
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
  expect(await hardToRead(p)).toEqual([]);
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
test('friends: a joint group on both sides, with the parts of each', async ({ page: ann, browser, viewport }) => {
  test.setTimeout(180_000);
  const id = crypto.randomUUID().slice(0, 8),
    bob = await another(browser, { viewport });
  await ann.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { value: async (x: { text: string }) => void (document.title = x.text) });
  });
  await start(ann, 'GBP', SITE);
  await addAccount(ann, 'Ann bank', '500');
  await open(ann, 'shared');
  await ann.locator('main').getByRole('button', { name: 'Add group' }).click();
  await dlg(ann).getByRole('button', { name: 'Joint group' }).click();
  await dlg(ann).getByLabel('Group name').fill('Our family');
  await dlg(ann).getByLabel('Add a person').fill('Bob');
  await dlg(ann).getByLabel('Add a person').press('Enter');
  await dlg(ann).getByLabel('Everyone has the same part').uncheck();
  await dlg(ann).getByLabel('You: part').fill('60');
  await dlg(ann).getByLabel('Bob: part').fill('40');
  await dlg(ann).getByRole('button', { name: 'Add group' }).click();
  await expect(ann.getByRole('heading', { name: 'Our family', level: 1 })).toBeVisible();
  await ann.getByRole('button', { name: 'Add payment' }).click();
  await dlg(ann).getByLabel('Amount').first().fill('50');
  await dlg(ann).getByLabel('Description').fill('Groceries');
  await saveTx(ann);
  // With a friend of Ann's in it too, whom Bob does not know.
  await ann.getByRole('button', { name: 'Add payment' }).click();
  await dlg(ann).getByLabel('Amount').first().fill('30');
  await dlg(ann).getByLabel('Description').fill('Dinner');
  await dlg(ann).getByLabel('Add a person').fill('Meera');
  await dlg(ann).getByLabel('Add a person').press('Enter');
  await expect(dlg(ann).getByRole('button', { name: 'Remove Meera' })).toBeVisible();
  await saveTx(ann);
  await signUp(ann, `ann-${id}@example.com`);
  await start(bob, 'GBP', SITE);
  await signUp(bob, `bob-${id}@example.com`);
  await person(ann, 'Bob');
  await ann.getByRole('button', { name: 'Invite Bob' }).click();
  await dlg(ann).getByLabel('Their email').fill(`bob-${id}@example.com`);
  await dlg(ann).getByLabel('Your name').fill('Ann');
  await expect(dlg(ann).getByText('Everything in Our family.')).toBeVisible();
  await dlg(ann).getByRole('button', { name: 'Make invitation' }).click();
  await ann.getByRole('button', { name: 'Send the link' }).click();
  await bob.goto(/http\S+/.exec(await ann.title())![0]);
  await bob.getByLabel('Your name').fill('Bob');
  await bob.getByRole('button', { name: 'Accept' }).click();
  await expect(bob.getByText('You now share bills with Ann')).toBeVisible();
  await sync(ann);
  await sync(bob);
  // Bob has the group with his own part of 40 in 100, and owes nothing: the group owes Ann.
  const family = async (p: Page) => {
    await open(p, 'shared');
    await p
      .locator('main')
      .getByRole('button', { name: /^Our family/ })
      .click();
  };
  await family(bob);
  const main = bob.locator('main');
  await expect(main).toContainText('£65.00spent by the group. Your part is £26.00.');
  await expect(main).toContainText('Our family pays Ann');
  await expect(main.getByRole('button', { name: /Dinner/ })).toContainText('of £30.00');
  await look(bob);
  await shot(bob, 'joint');
  // Bob pays for the group, and Ann sees it.
  await bob.getByRole('button', { name: 'Add payment' }).click();
  await dlg(bob).getByLabel('Amount').first().fill('10');
  await dlg(bob).getByLabel('Description').fill('Taxi');
  await saveTx(bob);
  await sync(bob);
  await sync(ann);
  await family(ann);
  await expect(ann.locator('main')).toContainText('£75.00spent by the group. Your part is £45.00.');
  await expect(ann.locator('main')).toContainText('Our family pays Bob');
  await open(ann, 'notices');
  await expect(ann.locator('main')).toContainText('£10.00 of it is for Our family. Your part is £6.00.');

  // An account of the family. Ann puts money in from her own bank, and Bob pays from it.
  await family(ann);
  await ann.getByRole('button', { name: 'Add joint account' }).click();
  await dlg(ann).getByLabel('Name').fill('Home account');
  await dlg(ann).getByRole('button', { name: 'Add account' }).click();
  await expect(dlg(ann)).toBeHidden();
  await ann.waitForFunction(() => !history.state?.dialog); /* as in saveTx */
  await family(ann);
  await ann.getByRole('button', { name: 'Put money in' }).click();
  await dlg(ann).getByLabel('Amount').first().fill('200');
  await saveTx(ann);
  await sync(ann);
  await sync(bob);
  await family(bob);
  await expect(main).toContainText('£200.00in the accounts of the group. Your part is £80.00.');
  await expect(main).toContainText('Ann to Home account');
  await expect(main).not.toContainText('Ann bank');
  await look(bob);
  await main.getByRole('button', { name: /^Home account/ }).click();
  await bob.getByRole('button', { name: 'Add payment' }).click();
  await dlg(bob).getByLabel('Amount').first().fill('25');
  await dlg(bob).getByLabel('Description').fill('Gas');
  await saveTx(bob);
  await sync(bob);
  await sync(ann);
  await open(ann, 'accounts');
  await expect(ann.locator('main').getByRole('button', { name: /^Home account/ })).toContainText('£175.00');
  await open(ann, 'notices');
  await expect(ann.locator('main')).toContainText('Gas');
  await open(bob, 'notices');
  await expect(main).toContainText('Ann added the joint account Home account.');

  // A budget of the family for a category of its own: the same numbers for both, whoever paid.
  await family(ann);
  await ann.getByRole('button', { name: 'Add budget' }).click();
  await dlg(ann).getByLabel('Category of Our family').fill('Energy');
  await dlg(ann).getByLabel('Category of Our family').press('Enter');
  await expect(dlg(ann).getByRole('button', { name: 'Remove Energy' })).toBeVisible();
  await dlg(ann)
    .getByLabel(/^Amount/)
    .fill('100');
  await dlg(ann).getByRole('button', { name: 'Add budget' }).click();
  await expect(dlg(ann)).toBeHidden();
  await ann.waitForFunction(() => !history.state?.dialog); /* as in saveTx */
  await sync(ann);
  await sync(bob);
  await family(bob);
  await main.getByRole('button', { name: /^Gas/ }).click();
  await dlg(bob).getByLabel('Category of Our family').click();
  await dlg(bob).getByRole('button', { name: 'Energy', exact: true }).click();
  await saveTx(bob);
  const energy = (p: Page) => p.locator('main button.budget').filter({ hasText: 'Energy' });
  await expect(energy(bob)).toContainText('£25.00 of £100.00 per month');
  await look(bob);
  await sync(bob);
  await sync(ann);
  await family(ann);
  await expect(energy(ann)).toContainText('£25.00 of £100.00 per month');
  await open(ann, 'notices');
  await expect(ann.locator('main')).toContainText('Energy');
  await open(bob, 'notices');
  await expect(main).toContainText('Budget Energy is new: £100.00 per month.');

  // The family pays the cleaner each week from its account. The first time was eight days ago, so one more is due: it is
  // added once, whichever device is first.
  const again = (p: Page) =>
      p.locator('main .card').filter({ has: p.getByRole('heading', { name: 'Repeating payments' }) }),
    paid = (p: Page) => p.locator('main').getByRole('button', { name: /^Cleaning/ });
  await family(ann);
  await ann.getByRole('button', { name: 'Add repeating payment' }).click();
  await expect(dlg(ann)).toContainText('Everyone in Our family sees it, and can change or stop it.');
  await dlg(ann).getByLabel('Amount', { exact: true }).fill('20');
  await dlg(ann).getByLabel('Description').fill('Cleaning');
  await setDate(ann, dlg(ann).getByLabel(/^Date/), daysAgo(8));
  await dlg(ann).getByLabel('Repeat').selectOption('week');
  await saveTx(ann);
  await sync(ann);
  await sync(bob);
  await sync(ann);
  for (const p of [ann, bob]) {
    await family(p);
    await expect(again(p)).toContainText('Cleaning');
    await expect(paid(p)).toHaveCount(2);
  }
  await look(bob);
  await shot(bob, 'joint-repeat');
  await open(bob, 'notices');
  await expect(main).toContainText('Ann added a repeating payment: Cleaning, £20.00 every week.');
  await expect(main).toContainText('ExFin added Cleaning');
  // Bob changes the amount, and then stops it. Both count for Ann.
  await family(bob);
  await again(bob).getByRole('button', { name: 'Edit' }).click();
  await dlg(bob).getByLabel('Amount', { exact: true }).fill('24');
  await dlg(bob).getByRole('button', { name: 'Save changes' }).click();
  await expect(dlg(bob)).toBeHidden();
  await bob.waitForFunction(() => !history.state?.dialog); /* as in saveTx */
  await sync(bob);
  await sync(ann);
  await family(ann);
  await expect(again(ann).getByRole('listitem')).toContainText('£24.00');
  await family(bob);
  await again(bob).getByRole('button', { name: 'Stop' }).click();
  await expect(dlg(bob)).toContainText('It stops for everyone in Our family.');
  await dlg(bob).getByRole('button', { name: 'Stop repeating' }).click();
  await expect(dlg(bob)).toBeHidden();
  await bob.waitForFunction(() => !history.state?.dialog); /* as in saveTx */
  await sync(bob);
  await sync(ann);
  await family(ann);
  await expect(again(ann).getByRole('listitem')).toHaveCount(0);
  await expect(paid(ann)).toHaveCount(2);
  await open(ann, 'notices');
  await expect(ann.locator('main')).toContainText('Bob stopped the repeating payment Cleaning.');

  // What the family holds. Bob enters a new price, and buys more. Only the second is news.
  const held = (p: Page) =>
    p.locator('main .card').filter({ has: p.getByRole('heading', { name: 'Investments', exact: true }) });
  await family(ann);
  await held(ann).getByRole('button', { name: 'Add investment account' }).click();
  await dlg(ann).getByLabel('Name').fill('Family demat');
  await dlg(ann).getByRole('button', { name: 'Add account' }).click();
  await expect(dlg(ann)).toBeHidden();
  await ann.waitForFunction(() => !history.state?.dialog); /* as in saveTx */
  await family(ann);
  await held(ann).getByRole('button', { name: 'Add holding' }).click();
  await dlg(ann).getByLabel('Name or symbol').fill('World fund');
  await dlg(ann).getByLabel('Quantity').fill('10');
  await dlg(ann)
    .getByLabel(/Price now/)
    .fill('50');
  await dlg(ann)
    .getByLabel(/Total paid/)
    .fill('400');
  await dlg(ann).getByRole('button', { name: 'Add holding' }).click();
  await expect(held(ann)).toContainText('£500.00');
  await sync(ann);
  await sync(bob);
  await family(bob);
  await expect(held(bob)).toContainText('£500.00+£100.00 (25.0%) since purchaseYour part is £200.00.');
  await look(bob);
  await held(bob).getByRole('button', { name: 'Update prices' }).click();
  await dlg(bob).getByLabel('World fund (GBP)').fill('60');
  await dlg(bob).getByRole('button', { name: 'Save prices' }).click();
  await expect(dlg(bob)).toBeHidden();
  await bob.waitForFunction(() => !history.state?.dialog); /* as in saveTx */
  await sync(bob);
  await sync(ann);
  await family(ann);
  await expect(held(ann).locator('.hero')).toHaveText('£600.00');
  await open(ann, 'notices');
  await expect(ann.locator('main')).toContainText('Bob stopped the repeating payment Cleaning.');
  await expect(ann.locator('main')).not.toContainText('World fund');
  await family(bob);
  await held(bob)
    .getByRole('button', { name: /^World fund/ })
    .click();
  await dlg(bob).getByLabel('Quantity').fill('15');
  await dlg(bob)
    .getByLabel(/Total paid/)
    .fill('700');
  await dlg(bob).getByRole('button', { name: 'Save holding' }).click();
  await expect(held(bob).locator('.hero')).toHaveText('£900.00');
  await sync(bob);
  await sync(ann);
  await family(ann);
  await expect(held(ann)).toContainText('Your part is £540.00.');
  await open(ann, 'notices');
  await expect(ann.locator('main')).toContainText('Bob changed the holding World fund in Family demat.');
  await expect(ann.locator('main')).toContainText('Quantity: 10 → 15');
  await open(bob, 'notices');
  await expect(main).toContainText('Ann added the holding World fund in Family demat.');
  await bob.context().close();
});
test('friends: an invitation says what of a joint group they will see', async ({ page }) => {
  const doc: any = sample(0),
    fam = 'fam',
    rent = {
      type: 'shared',
      amount: 500,
      currency: 'GBP',
      description: 'Rent',
      tags: [],
      status: 'pending',
      shared: { payers: { [fam]: 500 }, shares: { [fam]: 500 }, mode: 'equal', groupId: fam },
    },
    joint = { currency: 'GBP', openingBalance: 0, order: 9, groupId: fam };
  doc.tables.people = [{ id: 'r', name: 'Ravi' }];
  doc.tables.groups = [
    { id: fam, name: 'Our family', memberIds: ['r'], joint: { categories: [{ id: 'c', name: 'Food' }] } },
  ];
  doc.tables.accounts.push({ ...joint, id: 'j1', name: 'Home account', type: 'checking' });
  doc.tables.recurring = [{ id: 'rent', template: rent, freq: 'month', startDate: daysAgo(-9), autoAdd: true }];
  doc.tables.holdings = [];
  const invite = async () => {
    await person(page, 'Ravi');
    await page.getByRole('button', { name: 'Invite Ravi' }).click();
    return dlg(page).locator('.note');
  };
  await start(page, 'GBP', SITE);
  await restore(page, doc);
  await signUp(page, `ann-${crypto.randomUUID().slice(0, 8)}@example.com`);
  let note = await invite();
  await expect(note).toContainText('Everything in Our family.');
  await expect(note).toContainText(
    'The joint accounts of Our family too, with their balance, and all that goes through them.',
  );
  await expect(note).toContainText('The repeating payments of Our family too.');
  await expect(note).toContainText('The categories and budgets of Our family too.');
  await dlg(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(dlg(page)).toBeHidden();
  await page.waitForFunction(() => !history.state?.dialog); /* as in saveTx */
  // With something in an investment account, that too.
  await open(page, 'accounts?new=1&type=investment&group=fam');
  await dlg(page).getByLabel('Name').fill('Family demat');
  await dlg(page).getByRole('button', { name: 'Add account' }).click();
  await expect(dlg(page)).toBeHidden();
  await page.waitForFunction(() => !history.state?.dialog); /* as in saveTx */
  await page
    .locator('main')
    .getByRole('button', { name: /^Family demat/ })
    .click();
  await page.getByRole('button', { name: 'Add holding' }).click();
  await dlg(page).getByLabel('Name or symbol').fill('Gold');
  await dlg(page).getByLabel('Quantity').fill('1');
  await dlg(page)
    .getByLabel(/Price now/)
    .fill('50');
  await dlg(page).getByRole('button', { name: 'Add holding' }).click();
  await expect(dlg(page)).toBeHidden();
  await page.waitForFunction(() => !history.state?.dialog); /* as in saveTx */
  note = await invite();
  await expect(note).toContainText('with their balance, what they hold and what was paid for it, and all that goes');
  await look(page);
});
test('friends: two families on a trip, each as one', async ({ page: ann, browser, viewport }) => {
  test.setTimeout(180_000);
  const id = crypto.randomUUID().slice(0, 8),
    bob = await another(browser, { viewport });
  await ann.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { value: async (x: { text: string }) => void (document.title = x.text) });
  });
  const add = async (p: Page, what: 'group' | 'activity', name: string, who: string) => {
      await open(p, 'shared');
      await p
        .locator('main')
        .getByRole('button', { name: `Add ${what}` })
        .click();
      if (what === 'group') await dlg(p).getByRole('button', { name: 'Joint group' }).click();
      await dlg(p)
        .getByLabel(what === 'group' ? 'Group name' : 'Activity name')
        .fill(name);
      await dlg(p).getByLabel('Add a person').fill(who);
      await dlg(p).getByLabel('Add a person').press('Enter');
      await expect(dlg(p).getByRole('button', { name: `Remove ${who}` })).toBeVisible();
      if (what === 'activity') await dlg(p).getByRole('button', { name: 'Our family', exact: true }).click();
      await dlg(p)
        .getByRole('button', { name: `Add ${what}` })
        .click();
      await expect(p.getByRole('heading', { name, level: 1 })).toBeVisible();
    },
    trip = async (p: Page) => {
      await open(p, 'shared');
      await p.locator('main').getByRole('button', { name: /^Goa/ }).click();
      await expect(p.getByRole('heading', { name: 'Goa', level: 1 })).toBeVisible();
    },
    card = (p: Page, name: string) =>
      p.locator('main .card').filter({ has: p.getByRole('heading', { name, exact: true }) }),
    bill = async (p: Page, amount: string, name: string) => {
      await trip(p);
      await p.locator('main').getByRole('button', { name: 'Add bill' }).click();
      await dlg(p).getByLabel('Amount', { exact: true }).fill(amount);
      await dlg(p).getByLabel('Description').fill(name);
      await saveTx(p);
    };
  await start(ann, 'GBP', SITE);
  await addAccount(ann, 'Ann bank', '500');
  await add(ann, 'group', 'Our family', 'Ravi');
  await add(ann, 'activity', 'Goa', 'Bob');
  await signUp(ann, `ann-${id}@example.com`);
  await start(bob, 'GBP', SITE);
  await add(bob, 'group', 'Our family', 'Carla');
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
  await sync(ann);
  await sync(bob);
  // Ann's family has the same name as Bob's, so it says whose it is. He joins with his own.
  await trip(bob);
  await expect(card(bob, 'Who takes part')).toContainText('Our family (Ann’s)');
  await expect(card(bob, 'Who takes part')).toContainText('Ann, Ravi');
  await card(bob, 'Who takes part').getByRole('button', { name: 'Take part as Our family' }).click();
  await expect(dlg(bob)).toContainText('Our family counts as one: You, Carla.');
  await look(bob);
  await dlg(bob).getByRole('button', { name: 'Save activity' }).click();
  await expect(dlg(bob)).toBeHidden();
  await bob.waitForFunction(() => !history.state?.dialog); /* as in saveTx */
  await sync(bob);
  await sync(ann);
  await trip(ann);
  await expect(card(ann, 'Who takes part')).toContainText('Our family (Bob’s)');
  await expect(card(ann, 'Who takes part')).toContainText('Bob, Carla');

  // Each pays something, and both see the same sum between the families.
  await bill(ann, '100', 'Dinner');
  await bill(bob, '40', 'Taxi');
  await sync(ann);
  await sync(bob);
  await sync(ann);
  for (const [p, text] of [
    [ann, /^Our family \(Bob’s\) pays Our family.*£30\.00/],
    [bob, /^Our family pays Our family \(Ann’s\).*£30\.00/],
  ] as const) {
    await trip(p);
    await expect(card(p, 'Who pays whom').getByRole('listitem')).toHaveText([text]);
    await expect(card(p, 'Activity')).toContainText('£140.00');
    await look(p);
  }
  await shot(bob, 'trip');
  // What Bob's family owes him is his own family's business, and not on Ann's phone.
  await open(bob, 'people');
  await expect(
    bob
      .locator('main')
      .getByRole('button', { name: /^Our family/ })
      .first(),
  ).toContainText('owes you £40.00');
  await open(ann, 'people');
  await expect(ann.locator('main')).toContainText('owes you £100.00');
  await expect(ann.locator('main')).not.toContainText('£40.00');
  await open(ann, 'notices');
  await expect(ann.locator('main')).toContainText('Bob changed Goa.');
  await expect(ann.locator('main')).toContainText('Who takes part as one was changed.');
});
