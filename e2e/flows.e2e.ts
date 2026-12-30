import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import {
  addAccount,
  daysAgo,
  dlg,
  download,
  expect,
  hardToRead,
  newTx,
  open,
  person,
  restore,
  sample,
  saveTx,
  setDate,
  start,
  still,
  test,
} from './helpers';

test('expense, edit, delete and undo', async ({ page }) => {
  await start(page);
  await addAccount(page, 'Bank', '1000');
  const d = await newTx(page);
  await d.getByRole('button', { name: 'Add transaction' }).click();
  await expect(d.getByText('Enter an amount.')).toBeVisible();
  await d.getByLabel('Amount').fill('12.50');
  await d.getByLabel('Description').fill('Lunch');
  const t = d.getByLabel('Tags');
  await t.fill('Food / Cafe');
  await t.press('Enter');
  await saveTx(page);
  await expect(page.locator('main')).toContainText('£987.50');
  await open(page, 'transactions');
  await page.getByRole('button', { name: /Lunch/ }).click();
  await dlg(page).getByLabel('Amount').fill('20');
  await saveTx(page);
  await open(page, 'accounts');
  await expect(page.locator('main')).toContainText('£980.00');
  await open(page, 'transactions');
  await page.getByRole('button', { name: /Lunch/ }).click();
  await dlg(page).getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('button', { name: /Lunch/ })).toBeVisible();
});
test('income, refund, transfer between currencies', async ({ page }) => {
  await start(page);
  await addAccount(page, 'Bank', '1000');
  await addAccount(page, 'Euro', '0', { currency: 'EUR' });
  let d = await newTx(page, 'Income');
  await d.getByLabel('Amount').fill('500');
  await d.getByLabel('Into account').selectOption({ label: 'Bank (GBP)' });
  await saveTx(page);
  d = await newTx(page, 'Refund');
  await d.getByLabel('Amount').fill('10');
  await d.getByLabel('Into account').selectOption({ label: 'Bank (GBP)' });
  await saveTx(page);
  d = await newTx(page, 'Transfer');
  await d.getByLabel('Amount').fill('100');
  await d.getByLabel(/^From/).selectOption({ label: 'Bank (GBP)' });
  await d.getByLabel(/^To/).selectOption({ label: 'Euro (EUR)' });
  await d.getByRole('button', { name: 'Add transaction' }).click();
  await expect(d.getByText('Enter how much arrived in EUR.')).toBeVisible();
  await d.getByLabel('Arrives as (EUR)').fill('115');
  await saveTx(page);
  await open(page, 'accounts');
  await expect(page.locator('main')).toContainText('£1,410.00');
  await expect(page.locator('main')).toContainText('€115.00');
});
test('a new transaction starts as an expense, without a keyboard or an account', async ({ page }) => {
  await start(page);
  await addAccount(page, 'Bank', '100');
  await addAccount(page, 'Wallet', '50');
  let d = await newTx(page);
  const type = (name: string) => d.getByRole('button', { name, exact: true }),
    typing = () => page.evaluate(() => /^(INPUT|TEXTAREA)$/.test(document.activeElement!.tagName));
  await expect(type('Expense')).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(400);
  expect(await typing()).toBe(false); // what is typed in is what opens a phone's keyboard
  await expect(d.getByLabel('From account')).toHaveValue('');
  await d.getByLabel('Amount', { exact: true }).click();
  expect(await typing()).toBe(true);
  // A transfer suggests two accounts. Going back to an expense takes the suggestion away, but not a choice.
  await type('Transfer').click();
  await expect(d.getByLabel(/^From/).locator('option:checked')).toHaveText('Bank (GBP)');
  await expect(d.getByLabel(/^To/).locator('option:checked')).toHaveText('Wallet (GBP)');
  await type('Income').click();
  await expect(d.getByLabel('Into account')).toHaveValue('');
  await d.getByLabel('Into account').selectOption({ label: 'Wallet (GBP)' });
  await type('Expense').click();
  await expect(d.getByLabel('From account').locator('option:checked')).toHaveText('Wallet (GBP)');
  await d.getByLabel('From account').selectOption({ label: 'No account' });
  await d.getByLabel('Amount', { exact: true }).fill('10');
  await d.getByLabel('Description').fill('Tea');
  await saveTx(page, true);
  await expect(page.getByText('£150.00').first()).toBeVisible(); // no balance has changed

  // Someone who starts from an account means that one, and a transfer from Home has its two at once.
  await open(page, 'accounts');
  await page
    .locator('main')
    .getByRole('button', { name: /^Wallet/ })
    .click();
  await page.locator('main').getByRole('button', { name: 'Add transaction' }).click();
  await expect(d.getByLabel('From account').locator('option:checked')).toHaveText('Wallet (GBP)');
  await d.getByRole('button', { name: 'Close' }).click();
  await expect(d).toBeHidden();
  await open(page, 'home');
  await page.getByRole('group', { name: 'Add' }).getByRole('button', { name: 'Transfer' }).click();
  d = dlg(page);
  await expect(d.getByLabel(/^From/).locator('option:checked')).toHaveText('Bank (GBP)');
  await expect(d.getByLabel(/^To/).locator('option:checked')).toHaveText('Wallet (GBP)');
  await d.getByRole('button', { name: 'Close' }).click();
  await expect(d).toBeHidden();
  // Other forms leave the keyboard closed on a phone too. A search is for typing.
  await open(page, 'people');
  await page.locator('main').getByRole('button', { name: 'Add person' }).click();
  await expect(d).toBeVisible();
  expect(await typing()).toBe(!(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)));
  await d.getByRole('button', { name: 'Close' }).click();
  await expect(d).toBeHidden();
  // The browser draws nothing over what is tapped. What is pressed gets a tint in its own shape, which fades.
  expect(
    await page.evaluate(() => {
      const color = (el: Element) => getComputedStyle(el).getPropertyValue('-webkit-tap-highlight-color');
      return [...new Set([...document.querySelectorAll('button, a, input, label')].map(color))];
    }),
  ).toEqual([expect.stringMatching(/^(rgba\(0, 0, 0, 0\)|)$/)]);
  const add = page.locator('main').getByRole('button', { name: 'Add person' }),
    tint = () => add.evaluate(e => getComputedStyle(e, '::before').opacity);
  await expect.poll(tint).toBe('0');
  await add.hover();
  await page.mouse.down();
  await expect.poll(tint).toBe('0.13');
  await page.mouse.move(1, 1);
  await page.mouse.up();
  await expect.poll(tint).toBe('0');
});
test('changing account keeps the typed amount, whatever the currency', async ({ page }) => {
  await start(page);
  await addAccount(page, 'Yen', '100000', { currency: 'JPY' });
  await addAccount(page, 'Bank', '5000');
  const d = await newTx(page);
  await d.getByLabel('From account').selectOption({ label: 'Yen (JPY)' });
  await d.getByLabel('Amount').fill('1000');
  await d.getByLabel('From account').selectOption({ label: 'Bank (GBP)' });
  await expect(d.getByLabel('Amount')).toHaveValue(/^1,000(\.00)?$/);
  await saveTx(page);
  await open(page, 'accounts');
  await expect(page.locator('main')).toContainText('£4,000.00');
});
test('split a bill in every mode', async ({ page }) => {
  await start(page);
  await addAccount(page, 'Bank', '1000');
  const cases: [string, (d: ReturnType<typeof dlg>) => Promise<void>, string, string][] = [
    ['Equally', async () => {}, '33.33', '33.33'],
    [
      'Amounts',
      async d => {
        await d.getByLabel('You amount').fill('10');
        await d.getByLabel('Ana amount').fill('50');
        await d.getByLabel('Bo amount').fill('40');
      },
      '50.00',
      '40.00',
    ],
    [
      'Percent',
      async d => {
        await d.getByLabel('You percent').fill('50');
        await d.getByLabel('Ana percent').fill('30');
        await d.getByLabel('Bo percent').fill('20');
      },
      '30.00',
      '20.00',
    ],
    [
      'Shares',
      async d => {
        await d.getByLabel('Ana shares').fill('2');
      },
      '50.00',
      '25.00',
    ],
    [
      'Adjust',
      async d => {
        await d.getByLabel('Ana amount').fill('10');
      },
      '40.00',
      '30.00',
    ],
    [
      'By item',
      async d => {
        await d.getByLabel('Item', { exact: true }).fill('Wine');
        await d.getByLabel('Item amount').fill('80');
        await d.locator('.item').getByRole('button', { name: 'You' }).click();
      },
      '50.00',
      '50.00',
    ],
  ];
  let ana = 0,
    bo = 0;
  for (const [mode, fill, a, b] of cases) {
    const d = await newTx(page, 'Shared bill');
    await d.getByLabel('Amount', { exact: true }).fill('100');
    await d.getByLabel('Description').fill(mode);
    await person(page, 'Ana');
    await person(page, 'Bo');
    await d.getByRole('button', { name: mode, exact: true }).click();
    await fill(d);
    await saveTx(page);
    ana += Math.round(+a * 100);
    bo += Math.round(+b * 100);
    await open(page, 'people');
    await expect(page.getByRole('button', { name: /^Ana/ })).toContainText((ana / 100).toFixed(2));
    await expect(page.getByRole('button', { name: /^Bo/ })).toContainText((bo / 100).toFixed(2));
  }
  await open(page, 'transactions');
  for (const [mode] of cases) {
    await page.getByRole('button', { name: new RegExp('^' + mode) }).click();
    await expect(dlg(page).getByRole('button', { name: mode, exact: true })).toHaveAttribute('aria-pressed', 'true');
    await saveTx(page);
  }
  await open(page, 'people');
  await expect(page.getByRole('button', { name: /^Ana/ })).toContainText((ana / 100).toFixed(2));
});
test('several payers, friend pays, group, settle, archive', async ({ page }) => {
  await start(page);
  await addAccount(page, 'Bank', '1000');
  await open(page, 'shared');
  await page.getByRole('button', { name: 'Add group' }).click();
  let d = dlg(page);
  await d.getByLabel('Group name').fill('Trip');
  for (const n of ['Ana', 'Bo']) {
    await d.getByLabel('Add a person').fill(n);
    await d.getByLabel('Add a person').press('Enter');
    await expect(d.getByRole('button', { name: 'Remove ' + n })).toBeVisible();
  }
  await d.getByRole('button', { name: 'Add group' }).click();
  await page.getByRole('button', { name: 'Add bill' }).click();
  d = dlg(page);
  await d.getByLabel('Amount', { exact: true }).fill('90');
  await d.getByRole('button', { name: 'Ana also paid' }).click();
  const paid = (n: string) => d.getByLabel(`${n} paid`, { exact: true }).and(d.locator('input'));
  await d.getByRole('button', { name: 'Everyone paid the same' }).click();
  await expect(paid('Ana')).toHaveValue('45.00');
  await paid('Ana').fill('20');
  await d.getByLabel('You paid').fill('60');
  await expect(d.getByText('£10.00 still to account for')).toBeVisible();
  await d.getByRole('button', { name: 'Add transaction' }).click();
  await expect(d.getByRole('alert')).toContainText('must add up');
  // An emptied box gets what the others leave over.
  await paid('Ana').fill('');
  await paid('Ana').blur();
  await expect(paid('Ana')).toHaveValue('30.00');
  await saveTx(page);
  await expect(page.locator('main')).toContainText('Bo pays you');
  await page.getByRole('button', { name: 'Settle' }).first().click();
  await saveTx(page);
  await expect(page.locator('main')).toContainText('Everyone is settled up.');
  await page.getByRole('button', { name: 'Add bill' }).click();
  d = dlg(page);
  await d.getByLabel('Amount', { exact: true }).fill('30');
  await d.getByRole('button', { name: 'Bo paid', exact: true }).click();
  await saveTx(page);
  await open(page, 'people');
  await expect(page.getByRole('button', { name: /^Bo/ })).toContainText('you owe £10.00');
  await open(page, 'shared');
  await page.getByRole('button', { name: /^Trip/ }).click();
  await page.getByRole('button', { name: 'Archive' }).click();
  await open(page, 'people');
  await expect(page.getByRole('button', { name: /^Bo/ })).toContainText('£10.00');
  await open(page, 'shared');
  await expect(page.getByText('Archived')).toBeVisible();
});
test('activity: dates, budget, and copies for people without ExFin', async ({ page, browser }) => {
  // Phones would open their share sheet, which a test can't press.
  await page.addInitScript(() => Object.defineProperty(navigator, 'canShare', { value: () => false }));
  await start(page);
  await addAccount(page, 'Bank', '1000');
  await open(page, 'shared');
  await page.getByRole('button', { name: 'Add activity' }).click();
  let d = dlg(page);
  await d.getByLabel('Activity name').fill('Goa <b>2026</b>');
  await setDate(page, d.getByLabel('From (optional)'), '2026-12-05');
  await setDate(page, d.getByLabel('To (optional)'), '2026-12-01');
  await d.getByLabel(/^Budget for all/).fill('100');
  await d.getByLabel('Add a person').fill('Ana');
  await d.getByLabel('Add a person').press('Enter');
  await d.getByRole('button', { name: 'Add activity' }).click();
  await expect(d.getByText('It ends before it begins.')).toBeVisible();
  await setDate(page, d.getByLabel('To (optional)'), '2026-12-09');
  await d.getByRole('button', { name: 'Add activity' }).click();
  await expect(d).toBeHidden();
  await expect(page.locator('main')).toContainText('5 Dec to 9 Dec');
  await page.getByRole('button', { name: 'Add bill' }).click();
  d = dlg(page);
  await d.getByLabel('Amount', { exact: true }).fill('120');
  await d.getByLabel('Description').fill('Boat');
  await d.getByRole('button', { name: 'More details' }).click();
  await d.getByLabel('Note').fill('a private note');
  await saveTx(page);
  await expect(page.locator('main')).toContainText('£20.00 over');
  await page.getByLabel('Your name in the copy').fill('Priya');
  const pdf = await download(page, page.getByRole('button', { name: 'As PDF' })),
    bytes = readFileSync(pdf.path).toString('latin1');
  expect(pdf.name).toMatch(/^Goa-b-2026-b-\d{4}-\d\d-\d\d.*\.pdf$/);
  expect(bytes.startsWith('%PDF-1.4')).toBe(true);
  expect(bytes).toContain('/Count 1');
  const copy = await download(page, page.getByRole('button', { name: 'As web page' })),
    html = readFileSync(copy.path, 'utf8');
  expect(html).not.toContain('private note');
  if (test.info().project.name === 'android-device') return; // needs a second browser
  const other = await browser.newPage();
  await other.setContent(html);
  await expect(other.getByRole('heading', { name: 'Goa <b>2026</b>' })).toBeVisible();
  await expect(other.locator('body')).toContainText('Ana pays Priya £60.00');
  await expect(other.locator('body')).toContainText('Boat');
  await other.close();
});
/** The field for a receipt. Phones also offer the camera. */
const CHOOSE = /^Choose (a photo or PDF|from gallery or files)$/;
/** A real photo, 3000 by 1500: the left half red, the right half blue. */
const photo = (page: Page) =>
  page.evaluate(async () => {
    const c = document.createElement('canvas');
    [c.width, c.height] = [3000, 1500];
    const g = c.getContext('2d')!;
    g.fillStyle = 'red';
    g.fillRect(0, 0, 1500, 1500);
    g.fillStyle = 'blue';
    g.fillRect(1500, 0, 1500, 1500);
    return c.toDataURL('image/png').split(',')[1];
  });
/** The size of a downloaded picture, and the colours at its left and right edge. */
const look = (page: Page, base64: string) =>
  page.evaluate(async b => {
    const img = new Image();
    img.src = `data:image/${b.startsWith('UklGR') ? 'webp' : 'jpeg'};base64,${b}`;
    await img.decode();
    const c = document.createElement('canvas');
    [c.width, c.height] = [img.width, img.height];
    const g = c.getContext('2d')!;
    g.drawImage(img, 0, 0);
    const at = (x: number, y: number) => {
      const [r, , b] = g.getImageData(x, y, 1, 1).data;
      return r > 200 ? 'red' : b > 200 ? 'blue' : 'other';
    };
    return { w: img.width, h: img.height, first: at(3, 3), last: at(img.width - 4, img.height - 4) };
  }, base64);
test('receipt: saving waits until the file has been read', async ({ page }) => {
  await page.addInitScript(() => {
    // A slow phone with a large photo.
    const read = globalThis.createImageBitmap;
    globalThis.createImageBitmap = (async (f: Blob) => {
      await new Promise(r => setTimeout(r, 1500));
      return read(f);
    }) as typeof read;
  });
  await start(page);
  await addAccount(page, 'Bank', '100');
  const d = await newTx(page);
  await d.getByLabel('Amount').fill('5');
  await d.getByLabel('Description').fill('Lunch');
  await d.getByRole('button', { name: 'More details' }).click();
  await d.getByLabel(CHOOSE).setInputFiles({ name: 'r.png', mimeType: 'image/png', buffer: Buffer.from('png') });
  await expect(d.getByText('Reading the file…')).toBeVisible();
  await expect(d.getByRole('button', { name: 'Add transaction' })).toBeDisabled();
  await saveTx(page); // presses as soon as it can
  await open(page, 'transactions');
  await page.getByRole('button', { name: /Lunch/ }).click();
  await expect(dlg(page).getByRole('button', { name: 'Download receipt' })).toBeVisible();
});
test('receipt: a photo is cropped, turned and made smaller', async ({ page }) => {
  await start(page);
  await addAccount(page, 'Bank', '100');
  await newTx(page);
  const d = dlg(page).first();
  await d.getByLabel('Amount').fill('5');
  await d.getByRole('button', { name: 'More details' }).click();
  const file = { name: 'IMG 1.png', mimeType: 'image/png', buffer: Buffer.from(await photo(page), 'base64') };
  await d.getByLabel(CHOOSE).setInputFiles(file);
  const crop = page.getByRole('dialog', { name: 'Crop the receipt' });
  // Cut off the right half: the corner is dragged with a finger or mouse, then moved with the keys.
  const corner = crop.getByRole('button', { name: /^Bottom right corner/ });
  await corner.hover();
  await still(page); // Measured while the window still slides open, the photo would be somewhere else.
  const box = (await crop.locator('.crop').boundingBox())!;
  await corner.hover();
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height - 20, { steps: 5 });
  await page.mouse.up();
  await corner.focus();
  for (let i = 0; i < 12; i++) await page.keyboard.press('ArrowLeft');
  for (let i = 0; i < 12; i++) await page.keyboard.press('ArrowDown');
  if (process.env.SHOTS && test.info().project.name !== 'iphone-webkit')
    await page.screenshot({ path: `${process.env.SHOTS}/crop-${test.info().project.name}.png` });
  await crop.getByRole('button', { name: 'Turn' }).click();
  await crop.getByRole('button', { name: 'Use this' }).click();
  await expect(crop).toBeHidden();
  await expect(d.getByRole('img', { name: 'Receipt' })).toBeVisible();
  // Safari can't make WebP. Its engine can on some systems, so the browser itself is asked.
  const end = await page.evaluate(() =>
    document.createElement('canvas').toDataURL('image/webp').startsWith('data:image/webp') ? 'webp' : 'jpg',
  );
  await expect(d.getByText(new RegExp(`^IMG 1\\.${end}, \\d+ KB$`))).toBeVisible();
  await saveTx(page);

  await open(page, 'transactions');
  await page.locator('main').getByRole('button', { name: /5\.00/ }).first().click();
  await dlg(page).getByRole('button', { name: 'Show receipt' }).click();
  await expect(dlg(page).getByRole('img', { name: 'Receipt' })).toBeVisible();
  const f = await download(page, dlg(page).getByRole('button', { name: 'Download receipt' }));
  expect(f.name).toBe(`IMG 1.${end}`);
  const p = await look(page, readFileSync(f.path).toString('base64'));
  // Turned: what was as wide as part of the left half is now the height. Only red is left.
  expect(p.w).toBe(1500);
  expect(p.h).toBeGreaterThan(700);
  expect(p.h).toBeLessThan(1500);
  expect([p.first, p.last]).toEqual(['red', 'red']);
});
test('receipt: deciding against it leaves the form as it was', async ({ page }) => {
  await start(page);
  await addAccount(page, 'Bank', '100');
  await newTx(page);
  const d = dlg(page).first(),
    crop = page.getByRole('dialog', { name: 'Crop the receipt' }),
    file = { name: 'IMG 1.png', mimeType: 'image/png', buffer: Buffer.from(await photo(page), 'base64') };
  await d.getByLabel('Amount').fill('5');
  await d.getByRole('button', { name: 'More details' }).click();
  const button = d.locator('.receipt-field label').last();
  const choose = async () => (await Promise.all([page.waitForEvent('filechooser'), button.click()]))[0];
  /** The window has not moved inside its frame, so its title and buttons can still be reached. */
  const same = async () => {
    await expect(crop).toBeHidden();
    await expect(d.getByRole('heading', { name: 'Add transaction' })).toBeInViewport({ ratio: 1 });
    expect(await d.evaluate(e => e.scrollTop)).toBe(0);
    await expect(button).toBeInViewport({ ratio: 1 });
    await expect(d.getByLabel('Amount')).toHaveValue('5');
  };
  // The photo picker closes without a photo. The browser then puts the focus back on the hidden file box.
  await choose();
  await button.locator('input').evaluate((e: HTMLElement) => {
    e.dispatchEvent(new Event('cancel', { bubbles: true }));
    e.focus();
  });
  await same();
  // Cancel while cropping, with the button and with Back.
  await (await choose()).setFiles(file);
  await crop.getByRole('button', { name: 'Cancel' }).click();
  await same();
  await (await choose()).setFiles(file);
  await expect(crop).toBeVisible();
  await page.goBack();
  await same();
  await saveTx(page);
});
test('one payment from several accounts, also for my part of a shared bill', async ({ page }) => {
  await start(page);
  for (const n of ['Bank', 'Wallet', 'Card']) await addAccount(page, n, '1000');
  let d = await newTx(page);
  await d.getByLabel('Amount', { exact: true }).fill('100');
  await d.getByLabel('Description').fill('Bicycle repair');
  await d.getByRole('button', { name: 'Split across several accounts' }).click(); // also before one is chosen
  await d.getByLabel('Account 1', { exact: true }).selectOption({ label: 'Bank (GBP)' });
  await d.getByLabel('Account 2', { exact: true }).selectOption({ label: 'Wallet (GBP)' });
  await expect(d.getByLabel('Account 1 amount')).toHaveValue('100.00');
  await d.getByLabel('Account 2 amount').fill('30');
  await expect(d.getByLabel('Account 1 amount')).toHaveValue('70.00');
  await d.getByLabel('Account 1 amount').fill('80');
  await expect(d.getByText('£10.00 too much')).toBeVisible();
  await d.getByRole('button', { name: 'Add transaction' }).click();
  await expect(d.getByRole('alert')).toContainText('must add up');
  await d.getByLabel('Account 1 amount').fill('70');
  await d.getByLabel('Account 2', { exact: true }).selectOption({ label: 'Bank (GBP)' });
  await expect(d.getByRole('alert')).toContainText('different account');
  await d.getByLabel('Account 2', { exact: true }).selectOption({ label: 'Wallet (GBP)' });
  await saveTx(page);
  const holds = async (name: string, v: string) => {
    await open(page, 'accounts');
    await expect(page.getByRole('button', { name: new RegExp('^' + name) })).toContainText(v);
  };
  await holds('Bank', '£930.00');
  await holds('Wallet', '£970.00');
  await open(page, 'transactions');
  await expect(page.getByRole('button', { name: /Bicycle repair/ })).toContainText('Bank + Wallet');

  // Three people, two of them pay, and I pay my part from two accounts.
  d = await newTx(page, 'Shared bill');
  await d.getByLabel('Amount', { exact: true }).fill('300');
  await d.getByLabel('Description').fill('Hotel');
  await person(page, 'Ana');
  await person(page, 'Bo');
  await d.getByRole('button', { name: 'Ana also paid' }).click();
  await d.getByLabel('Ana paid', { exact: true }).and(d.locator('input')).fill('100');
  await expect(d.getByLabel('You paid')).toHaveValue('200.00');
  await d.getByRole('button', { name: 'Amounts', exact: true }).click();
  await d.getByLabel('You amount').fill('50');
  await d.getByLabel('Ana amount').fill('150');
  await d.getByLabel('Bo amount').fill('100');
  await expect(d.getByText('Only you can see which accounts you used.')).toBeVisible();
  await d.getByRole('button', { name: 'Split across several accounts' }).click();
  await d.getByLabel('Account 1', { exact: true }).selectOption({ label: 'Bank (GBP)' });
  await d.getByLabel('Account 2', { exact: true }).selectOption({ label: 'Card (GBP)' });
  await d.getByLabel('Account 2 amount').fill('150');
  await expect(d.getByLabel('Account 1 amount')).toHaveValue('50.00');
  if (process.env.SHOTS && test.info().project.name !== 'iphone-webkit')
    await page.screenshot({ path: `${process.env.SHOTS}/accounts-${test.info().project.name}.png` });
  await saveTx(page);
  await holds('Bank', '£880.00');
  await holds('Card', '£850.00');
  await open(page, 'people');
  await expect(page.getByRole('button', { name: /^Bo/ })).toContainText('owes you £100.00');
  await expect(page.getByRole('button', { name: /^Ana/ })).toContainText('owes you £50.00');
  // It opens as it was saved.
  await open(page, 'transactions');
  await page.getByRole('button', { name: /Hotel/ }).click();
  await expect(dlg(page).getByLabel('Account 2 amount')).toHaveValue('150.00');
  await expect(dlg(page).getByLabel('Ana paid', { exact: true }).and(dlg(page).locator('input'))).toHaveValue('100.00');
  await saveTx(page);
  await holds('Card', '£850.00');
  // Without the account, the other part stays where it was.
  await page.getByRole('button', { name: /^Card/ }).click();
  await page.getByRole('button', { name: 'Delete' }).click();
  await dlg(page).getByRole('button', { name: 'Delete account' }).click();
  await holds('Bank', '£880.00');
});
test('people: who owes what, on both sides, and Shared keeps groups and bills', async ({ page }) => {
  await start(page);
  await addAccount(page, 'Bank', '1000');
  await open(page, 'people');
  await expect(page.locator('main')).toContainText('a landlord, a shop or a company');
  await page.locator('main').getByRole('button', { name: 'Add person' }).click();
  await dlg(page).getByLabel('Name').fill('Corner shop');
  await dlg(page).getByRole('button', { name: 'Add person' }).click();
  await expect(dlg(page)).toBeHidden();
  const card = (title: string) =>
    page.locator('main .card').filter({ has: page.getByRole('heading', { name: title }) });
  await expect(card('Settled up')).toContainText('Corner shop');
  const bill = async (who: string, amount: string, theyPaid: boolean) => {
    const d = await newTx(page, 'Shared bill');
    await d.getByLabel('Amount', { exact: true }).fill(amount);
    await d.getByLabel('Description').fill(`With ${who}`);
    await person(page, who);
    if (theyPaid) await d.getByRole('button', { name: `${who} paid`, exact: true }).click();
    await saveTx(page);
  };
  await bill('Ana', '40', false);
  await bill('Corner shop', '30', true);
  await open(page, 'people');
  await expect(card('They owe you')).toContainText('Ana');
  await expect(card('They owe you')).toContainText('owes you £20.00');
  await expect(card('You owe them')).toContainText('Corner shop');
  await expect(card('You owe them')).toContainText('you owe £15.00');
  await expect(card('Settled up')).toHaveCount(0);
  await expect(page.locator('main .tiles')).toContainText(/Owed to you in all£20\.00You owe in all£15\.00/);
  if (process.env.SHOTS && test.info().project.name !== 'iphone-webkit')
    await page.screenshot({ path: `${process.env.SHOTS}/people-${test.info().project.name}.png` });
  await page.getByRole('button', { name: /^Ana/ }).click();
  await expect(page).toHaveURL(/#\/people\/.+/);
  const id = page.url().split('/').pop()!;
  await expect(page.locator('main')).toContainText('With Ana');
  // Shared has the bills, and no longer the people. Their old address goes to the new page.
  await open(page, 'shared');
  await expect(card('Shared transactions')).toContainText('With Ana');
  await expect(card('Shared transactions')).toContainText('With Corner shop');
  await expect(page.getByRole('button', { name: 'Add person' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Enter an invitation' })).toHaveCount(0);
  if (process.env.SHOTS && test.info().project.name !== 'iphone-webkit')
    await page.screenshot({ path: `${process.env.SHOTS}/shared-${test.info().project.name}.png` });
  await page.getByRole('link', { name: 'See what each person owes' }).click();
  await expect(page.getByRole('heading', { name: 'People', exact: true })).toBeVisible();
  await open(page, `shared/${id}`);
  await expect(page).toHaveURL(new RegExp(`#/people/${id}$`));
  await expect(page.getByRole('heading', { name: 'Ana', exact: true })).toBeVisible();
  // From Home, too.
  await open(page, 'home');
  await page.getByRole('button', { name: /Friends owe you/ }).click();
  await expect(card('They owe you')).toContainText('Ana');
});
test('someone who has no part in a bill can have paid it', async ({ page }) => {
  await start(page);
  const d = await newTx(page, 'Shared bill');
  await d.getByLabel('Amount', { exact: true }).fill('40');
  await d.getByLabel('Description').fill('Cinema');
  await d.getByText('Someone outside the split paid').click();
  await d.getByLabel('Add who paid').fill('Dad');
  await d.getByLabel('Add who paid').press('Enter');
  await d.getByRole('button', { name: 'Remove You as payer' }).click();
  await saveTx(page);
  await open(page, 'people');
  await expect(page.getByRole('button', { name: /^Dad/ })).toContainText('you owe £40.00');
});
test('tags have symbols: by their name, chosen, typed or none', async ({ page }) => {
  await start(page);
  await open(page, 'tags');
  const row = (n: string) => page.locator('main .rows li').filter({ hasText: n });
  await page.getByRole('button', { name: 'Add tag' }).click();
  let d = dlg(page);
  await d.getByLabel('Name').fill('Sushi bar');
  await expect(d.getByRole('button', { name: 'By its name' })).toContainText('🍻');
  await d.getByRole('button', { name: 'Symbol 🍕' }).click();
  if (process.env.SHOTS && test.info().project.name !== 'iphone-webkit')
    await page.screenshot({ path: `${process.env.SHOTS}/symbols-${test.info().project.name}.png` });
  await d.getByRole('button', { name: 'Add tag' }).click();
  await expect(row('Sushi bar')).toContainText('🍕');
  const change = async (f: () => Promise<void>) => {
    await row('Sushi bar').getByRole('button').click();
    d = dlg(page);
    await f();
    await d.getByRole('button', { name: 'Save tag' }).click();
    await expect(d).toBeHidden();
  };
  await change(() => d.getByLabel('Or any other').fill('🍣 and more'));
  await expect(row('Sushi bar')).toContainText('🍣');
  await change(() => d.getByRole('button', { name: 'None', exact: true }).click());
  await expect(row('Sushi bar')).not.toContainText('🍣');
  await change(() => d.getByRole('button', { name: 'By its name' }).click());
  await expect(row('Sushi bar')).toContainText('🍻');
});
test('tax: what has the tag Tax is gathered by tax year', async ({ page }) => {
  await start(page, 'INR');
  await addAccount(page, 'Bank', '100000');
  await open(page, 'tax');
  await page.getByRole('button', { name: 'Make the tag Tax' }).click();
  await expect(page.getByText('Nothing with the tag Tax in this year.')).toBeVisible();
  await expect(page.getByLabel('The tax year begins on')).toHaveValue('04-01');
  const add = async (type: string, amount: string, name: string, tags: string[]) => {
    const d = await newTx(page, type);
    await d.getByLabel('Amount', { exact: true }).fill(amount);
    await d.getByLabel('Description').fill(name);
    for (const t of tags) {
      await d.getByLabel('Tags', { exact: true }).fill(t);
      await d.getByLabel('Tags', { exact: true }).press('Enter');
      await expect(d.getByRole('button', { name: `Remove ${t}`, exact: true })).toBeVisible();
    }
    await saveTx(page);
  };
  await add('Income', '5000', 'Bank interest', ['Tax']);
  await add('Expense', '1200', 'Health cover', ['Health', 'Tax / Insurance']);
  await add('Expense', '99', 'Lunch', ['Food']);
  const main = page.locator('main');
  await expect(main.locator('.hero')).toHaveText([/5,000/, /1,200/]);
  await expect(main).toContainText('Tax / Insurance');
  await expect(main).not.toContainText('Lunch');
  if (process.env.SHOTS && test.info().project.name !== 'iphone-webkit')
    await page.screenshot({ path: `${process.env.SHOTS}/tax-${test.info().project.name}.png` });
  const f = await download(page, page.getByRole('button', { name: 'Export for a spreadsheet' })),
    text = readFileSync(f.path, 'utf8');
  expect(text).toContain('Health cover,Tax / Insurance,1200,1200,INR');
  expect(text).not.toContain('Lunch');
  await page.getByRole('button', { name: /Health cover/ }).click();
  await expect(dlg(page).getByLabel('Description')).toHaveValue('Health cover');
  await saveTx(page);
  await page.getByLabel('The tax year begins on').selectOption('01-01');
  await expect(main).toContainText(/1 Jan \d{4} to 31 Dec/);
});
test('activity: a whole group joins at once', async ({ page }) => {
  await start(page);
  await open(page, 'shared');
  const make = async (what: string, name: string, who: string[]) => {
    await page.getByRole('button', { name: `Add ${what}` }).click();
    const d = dlg(page);
    await d.getByLabel(`${what[0].toUpperCase()}${what.slice(1)} name`).fill(name);
    for (const n of who) await person(page, n);
    return d;
  };
  let d = await make('group', 'Flatmates', ['Ana', 'Bo']);
  await d.getByRole('button', { name: 'Add group' }).click();
  await expect(page.getByRole('heading', { name: 'Flatmates', level: 1 })).toBeVisible(); // it opens by itself
  await open(page, 'shared');
  d = await make('activity', 'Goa', ['Ana']);
  const box = d.getByLabel('Add a person or a whole group');
  await box.fill('flat');
  await expect(d.getByRole('button', { name: 'Everyone in Flatmates' })).toContainText('Ana, Bo');
  await d.getByRole('button', { name: 'Everyone in Flatmates' }).click();
  for (const n of ['Ana', 'Bo']) await expect(d.getByRole('button', { name: `Remove ${n}` })).toHaveCount(1);
  // Everyone is in already, so the group is not offered again.
  await box.click();
  await expect(d.getByRole('button', { name: 'Everyone in Flatmates' })).toHaveCount(0);
  await person(page, 'Cy');
  await d.getByRole('button', { name: 'Add activity' }).click();
  await expect(page.getByRole('heading', { name: 'Goa', level: 1 })).toBeVisible(); // so does this
  await open(page, 'shared');
  await expect(page.getByRole('button', { name: /^Goa/ })).toContainText('4 people');
  await expect(page.getByRole('button', { name: /^Flatmates/ })).toContainText('3 people');
});
test('tag split: room for every box, follows the total, lines can go', async ({ page }) => {
  await start(page);
  const d = await newTx(page);
  await d.getByRole('button', { name: 'Split across several tags' }).click();
  await d.getByLabel('Amount', { exact: true }).fill('50');
  await expect(d.getByLabel('Tag 1 amount')).toHaveValue('50.00');
  const box = async (l: string) => (await d.getByLabel(l, { exact: true }).boundingBox())!,
    tag = await box('Tag 1'),
    amount = await box('Tag 1 amount');
  expect(tag.width).toBeGreaterThan(120);
  expect(tag.x + tag.width).toBeLessThanOrEqual(amount.x);
  for (const [i, name] of ['Food', 'Medicine'].entries()) {
    await d.getByLabel(`Tag ${i + 1}`, { exact: true }).fill(name);
    await d.getByLabel(`Tag ${i + 1}`, { exact: true }).press('Enter');
    await expect(d.getByRole('button', { name: `Remove ${name}` })).toBeVisible();
  }
  await d.getByLabel('Tag 1 amount').fill('20');
  await expect(d.getByLabel('Tag 2 amount')).toHaveValue('30.00');
  await d.getByLabel('Amount', { exact: true }).fill('60');
  await expect(d.getByLabel('Tag 2 amount')).toHaveValue('40.00');
  await d.getByLabel('Tag 2 amount').fill('25');
  await d.getByRole('button', { name: 'Add tag', exact: true }).click();
  await expect(d.getByLabel('Tag 3 amount')).toHaveValue('15.00');
  await d.getByRole('button', { name: 'Remove line 3' }).click();
  await expect(d.getByText('£15.00 left')).toBeVisible();
  await d.getByRole('button', { name: 'Remove line 1' }).click();
  // One line is no split. Its tag is kept.
  await expect(d.getByRole('button', { name: 'Split across several tags' })).toBeVisible();
  await expect(d.getByRole('button', { name: 'Remove Medicine' })).toBeVisible();
});
test('calendar: takes ExFin’s colours, works with keys, and keeps the form open', async ({ page }) => {
  await start(page);
  await open(page, 'look');
  await page.getByRole('radio', { name: 'Plum' }).click();
  await open(page, 'home');
  const d = await newTx(page),
    date = d.getByLabel('Date'),
    cal = page.getByRole('dialog', { name: 'Choose a day' });
  await setDate(page, date, '2026-03-31');
  const press = d.getByRole('button', { name: 'Calendar' });
  await press.click();
  const chosen = cal.locator('[aria-pressed=true]');
  await expect(chosen).toHaveText('31');
  await expect(chosen).toBeFocused();
  // The chosen day has the colour of the main button.
  const colour = (e: Element) => getComputedStyle(e).backgroundColor;
  expect(await chosen.evaluate(colour)).toBe(await d.locator('button.primary').evaluate(colour));
  await expect(cal).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('PageUp');
  await expect(cal.locator('[tabindex="0"]')).toHaveText('28'); // no 31 February
  await page.keyboard.press('ArrowRight');
  await expect(cal.locator('[tabindex="0"]')).toHaveText('1');
  await page.keyboard.press('Enter');
  await expect(cal).toHaveCount(0);
  await expect(date).toHaveValue('2026-03-01');
  // Escape, the button and a press outside close only the calendar.
  await press.click();
  await expect(cal).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(cal).toHaveCount(0);
  await press.click();
  await expect(cal).toBeVisible();
  await press.click();
  await expect(cal).toHaveCount(0);
  // With the date in the middle of a small screen, the calendar has to cover the form's title.
  await press.evaluate(e => e.scrollIntoView({ block: 'center' }));
  await press.click();
  const at = (await cal.boundingBox())!;
  await page.mouse.click(at.x - 8, at.y + at.height / 2); // the empty edge of the form
  await expect(cal).toHaveCount(0);
  await expect(date).toHaveValue('2026-03-01');
  await d.getByLabel('Repeat').selectOption('month');
  await setDate(page, d.getByLabel('Until'), '2026-12-20');
  await setDate(page, d.getByLabel('Until'), '2026-03-20');
  await d.getByRole('button', { name: 'Calendar' }).last().click();
  await expect(cal.getByRole('button', { name: 'Previous month' })).toBeDisabled(); // it can't end before it begins
});
test('tag split, repeat, receipt', async ({ page }) => {
  await start(page);
  await addAccount(page, 'Bank', '1000');
  const d = await newTx(page);
  await d.getByLabel('Amount').fill('30');
  await d.getByLabel('Description').fill('Big shop');
  await d.getByRole('button', { name: 'Split across several tags' }).click();
  await d.getByLabel('Tag 1', { exact: true }).fill('Groceries');
  await d.getByLabel('Tag 1', { exact: true }).press('Enter');
  await d.getByLabel('Tag 1 amount').fill('20');
  await d.getByLabel('Tag 2', { exact: true }).fill('Shopping');
  await d.getByLabel('Tag 2', { exact: true }).press('Enter');
  // A line without an amount of its own gets the rest.
  await expect(d.getByLabel('Tag 2 amount')).toHaveValue('10.00');
  await d.getByLabel('Tag 2 amount').fill('15');
  await expect(d.getByText('£5.00 too much')).toBeVisible();
  await d.getByRole('button', { name: 'Add transaction' }).click();
  await expect(d.getByRole('alert')).toContainText('must add up');
  await d.getByLabel('Tag 2 amount').fill('');
  await expect(d.getByLabel('Tag 2 amount')).toHaveValue('');
  await d.getByLabel('Tag 2 amount').blur();
  await expect(d.getByLabel('Tag 2 amount')).toHaveValue('10.00');
  await d.getByLabel('Repeat').selectOption('month');
  await d.getByRole('button', { name: 'More details' }).click();
  await d.getByLabel(CHOOSE).setInputFiles({ name: 'r.png', mimeType: 'image/png', buffer: Buffer.from('png') });
  await saveTx(page);
  await open(page, 'insights');
  await expect(page.locator('main')).toContainText('£20.00');
  await expect(page.locator('main')).toContainText('£10.00');
  await open(page, 'recurring');
  await expect(page.locator('main')).toContainText('Every month');
  await open(page, 'transactions');
  await page.getByRole('button', { name: /Big shop/ }).click();
  const f = await download(page, dlg(page).getByRole('button', { name: 'Download receipt' }));
  expect(f.name).toMatch(/^r( \(\d+\))?\.png$/);
  expect(readFileSync(f.path).length).toBeGreaterThan(0);
  await dlg(page).getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText('Transaction deleted.')).toBeVisible();
  await open(page, 'recurring');
  await page.getByRole('button', { name: 'Stop' }).click();
  await dlg(page).getByRole('button', { name: /Stop/ }).click();
  await expect(dlg(page)).toBeHidden();
  const left = () =>
    page.evaluate(
      () =>
        new Promise<number>(r => {
          const o = indexedDB.open('exfin-vault');
          o.onsuccess = () => {
            const q = o.result.transaction('files').objectStore('files').count();
            q.onsuccess = () => {
              o.result.close();
              r(q.result);
            };
          };
        }),
    );
  expect(await left()).toBe(1);
  await page.reload();
  await expect.poll(left).toBe(0);
});
test('repeating: missed dates are added once, edit works', async ({ page }) => {
  await start(page);
  await addAccount(page, 'Bank', '1000');
  const d = await newTx(page);
  await d.getByLabel('Amount').fill('5');
  await d.getByLabel('Description').fill('Gym');
  await setDate(page, d.getByLabel('Date'), daysAgo(21));
  await d.getByLabel('Repeat').selectOption('week');
  await saveTx(page);
  await page.reload();
  await open(page, 'accounts');
  await expect(page.locator('main')).toContainText('£980.00');
  await page.reload();
  await page.waitForTimeout(500);
  await expect(page.locator('main')).toContainText('£980.00');
  await open(page, 'recurring');
  await page.getByRole('button', { name: 'Edit' }).click();
  await dlg(page).getByLabel('Amount').fill('6');
  await saveTx(page);
  await expect(page.locator('main')).toContainText('£6.00');
  await page.reload();
  await page.waitForTimeout(500);
  await open(page, 'accounts');
  await expect(page.locator('main')).toContainText('£980.00');
});
test('budget, holding, retirement, rule, tag delete, several at once', async ({ page, isMobile }) => {
  await start(page);
  await addAccount(page, 'Bank', '1000');
  await addAccount(page, 'ISA', '', { type: 'Investment' });
  await open(page, 'budgets');
  await page.getByRole('button', { name: 'Add budget' }).click();
  let d = dlg(page);
  await d.getByLabel('Tag', { exact: true }).fill('Food');
  await d.getByLabel('Tag', { exact: true }).press('Enter');
  await d.getByLabel('Amount').fill('100');
  await d.getByRole('button', { name: 'Add budget' }).click();
  await expect(d).toBeHidden();
  await open(page, 'rules');
  await page.getByRole('button', { name: 'Add rule' }).click();
  d = dlg(page);
  await expect(d).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(d).toBeHidden();
  if (isMobile) {
    d = await newTx(page);
    await d.getByLabel('Amount').fill('40');
    await d.getByLabel('Tags').fill('Groceries');
    await d.getByLabel('Tags').press('Enter');
    await saveTx(page);
  } else {
    await open(page, 'home');
    await page.getByRole('button', { name: 'Add several' }).click();
    d = dlg(page);
    await d.getByLabel('Description 1').fill('One');
    await d.getByLabel('Amount 1').fill('40');
    await d.getByLabel('Tags 1').fill('Groceries');
    await d.getByLabel('Tags 1').press('Enter');
    await d.getByLabel('Amount 2').fill('3');
    await d.getByRole('button', { name: 'Add 2' }).click();
    await expect(d).toBeHidden();
  }
  await open(page, 'budgets');
  await expect(page.locator('main')).toContainText('£60.00 left');
  await open(page, 'investments');
  await page.getByRole('button', { name: 'Add holding' }).click();
  d = dlg(page);
  await d.getByLabel('Name or symbol').fill('FUND');
  await d.getByLabel('Quantity').fill('2.5');
  await d.getByLabel(/Price now/).fill('10');
  await d.getByLabel(/Total you paid/).fill('20');
  await d.getByRole('button', { name: 'Add holding' }).click();
  await expect(page.locator('main')).toContainText('£25.00');
  await expect(page.locator('main')).toContainText('+£5.00');
  await open(page, 'tags');
  await page.getByRole('button', { name: /Food/ }).first().click();
  await dlg(page).getByRole('button', { name: 'Delete' }).click();
  await dlg(page)
    .last()
    .getByRole('button', { name: /Delete/ })
    .last()
    .click();
  await expect(page.getByRole('button', { name: /Food/ })).toHaveCount(0);
  await expect(page.locator('main')).toContainText('Groceries');
  await open(page, 'budgets');
});
test('GST: from the form to the totals and the file', async ({ page }) => {
  await start(page, 'INR');
  await addAccount(page, 'Bank', '100000');
  let d = await newTx(page);
  await d.getByRole('button', { name: 'More details' }).click();
  await expect(d.getByText('GST', { exact: true })).toHaveCount(0); // off until asked for
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !history.state?.dialog); /* as in saveTx */
  await open(page, 'settings');
  await page.getByLabel('Keep GST records').click();
  await expect(page.getByLabel('Keep GST records')).toBeChecked();
  d = await newTx(page);
  await d.getByLabel('Amount').fill('1180');
  await d.getByLabel('Description').fill('Paper');
  await d.getByRole('button', { name: 'More details' }).click();
  await d.getByLabel(/Rate in percent/).fill('18');
  await expect(d.getByText('₹180.00 GST, ₹1,000.00 without')).toBeVisible();
  await d.getByLabel('Invoice number').fill('INV-7');
  await d.getByLabel(/Seller’s GST number/).fill('27aapfu0939f1zw');
  await expect(d.getByText(/not a complete, correct GST number/)).toBeVisible();
  await d.getByLabel(/Seller’s GST number/).fill('27aapfu0939f1zv');
  await expect(d.getByText(/not a complete, correct GST number/)).toHaveCount(0);
  await d.getByLabel(/whose GST I claim/).check();
  await saveTx(page);
  d = await newTx(page);
  await d.getByRole('button', { name: 'Income', exact: true }).click();
  await d.getByLabel('Amount').fill('5900');
  await d.getByLabel('Description').fill('Design work');
  await d.getByRole('button', { name: 'More details' }).click();
  await d.getByLabel(/Rate in percent/).fill('18');
  await d.getByLabel(/Between two states/).check();
  await saveTx(page);
  await open(page, 'gst');
  await expect(page.locator('main .hero')).toHaveText('₹720.00');
  await expect(page.locator('main')).toContainText('IGST ₹900.00');
  await expect(page.locator('main')).toContainText('CGST ₹90.00, SGST ₹90.00');
  const f = await download(page, page.getByRole('button', { name: 'Export for a spreadsheet' })),
    csv = readFileSync(f.path, 'utf8');
  expect(csv).toContain('Purchase,Paper,INV-7,27AAPFU0939F1ZV,18,1000,90,90,0,1180,Yes');
  expect(csv).toContain('Sale,Design work,,,18,5000,0,0,900,5900,');
  // Taking the rate away removes the record.
  await page.getByRole('button', { name: /Paper/ }).click();
  await dlg(page)
    .getByLabel(/Rate in percent/)
    .fill('');
  await dlg(page).getByRole('button', { name: 'Save changes' }).click();
  await expect(page.locator('main .hero')).toHaveText('₹900.00');
});
test('investments: prices together, a mix to aim for, a fall', async ({ page }) => {
  await start(page);
  await restore(page, sample());
  await open(page, 'investments');
  await page.getByRole('button', { name: 'Update prices' }).click();
  await dlg(page).getByLabel(/^FUND/).fill('200');
  await dlg(page).getByRole('button', { name: 'Save prices' }).click();
  await expect(page.locator('main .hero')).toHaveText('£800.00');
  await expect(page.locator('main')).toContainText(/Return a year.*\+\d+\.\d%/);
  await page.getByLabel('Fall in percent').fill('50');
  await expect(page.locator('main')).toContainText('-£400.00');
  await expect(page.locator('main')).toContainText('100% now, 60% wanted');
  await page.getByRole('button', { name: 'Change' }).click();
  await dlg(page).getByLabel('Bond').fill('10');
  await expect(dlg(page).getByRole('status')).toContainText('Adds up to 70%');
  await expect(dlg(page).getByRole('button', { name: 'Save mix' })).toBeDisabled();
  await dlg(page).getByLabel('Cash').fill('30');
  await dlg(page).getByRole('button', { name: 'Save mix' }).click();
  await expect(page.locator('main')).toContainText('0% now, 30% wanted');
  await open(page, 'insights');
  await expect(page.locator('main')).toContainText('How safe you are');
  await expect(page.locator('main')).toContainText('Where you spend most');
});
test('FIRE: what to save each month, what moves it, and the mix it suggests', async ({ page }) => {
  await start(page);
  await open(page, 'retirement/fire');
  await expect(page.locator('main')).toContainText('Fill in your year of birth, pay and spending.');
  await expect(page.getByRole('button', { name: 'Save plan' })).toBeDisabled();
  const year = new Date().getFullYear(),
    box = (name: string) => page.getByLabel(name, { exact: true }),
    hero = page.locator('main .hero').first(),
    amount = async () => Number((await hero.textContent())!.replace(/[^\d.]/g, ''));
  await box('Year of birth').fill(String(year - 30));
  await page.getByLabel('Pay each month, after tax').fill('5000');
  await page.getByLabel('Spending each month now').fill('3000');
  await expect(page.locator('main')).toContainText('To stop working at 50, save each month');
  const first = await amount();
  expect(first).toBeGreaterThan(2000);
  await expect(page.locator('main')).toContainText(/£2,000 a month is left\. Saving all of it, you could stop at \d+/);
  await expect(page.locator('main')).toContainText('In the money of ' + (year + 20));
  await expect(page.locator('main')).toContainText('£18,000 is missing: save that first');
  // More certainty costs more, a pension and later stopping less.
  await page.getByRole('button', { name: '9 in 10' }).click();
  await expect.poll(amount).toBeGreaterThan(first);
  await page.getByRole('button', { name: '3 in 4' }).click();
  await expect.poll(amount).toBe(first);
  await page.getByLabel('Pension or rent each month').fill('1000');
  await expect.poll(amount).toBeLessThan(first);
  await box('Stop working at age').fill('65');
  await expect(page.locator('main')).toContainText('To stop working at 65, save each month');
  await expect.poll(amount).toBeLessThan(2000);
  // Higher inflation, same returns: more to save.
  const before = await amount();
  await page.getByText('What ExFin assumes').click();
  await box('Prices rise').fill('5');
  await expect.poll(amount).toBeGreaterThan(before);
  await page.getByRole('button', { name: 'Save plan' }).click();
  await expect(page.getByText('Plan saved.')).toBeVisible();
  const kept = await amount();
  if (process.env.SHOTS)
    await page.screenshot({ path: `${process.env.SHOTS}/${test.info().project.name}-fire.png`, fullPage: true });
  await page.reload();
  await expect(page.locator('main')).toContainText('To stop working at 65');
  expect(await amount()).toBe(kept);
  await page.getByRole('button', { name: 'Use as the mix I aim for' }).click();
  await expect(page.getByText('Saved. The Investments page shows how far you are from it.')).toBeVisible();
  await open(page, 'retirement');
  await expect(page.getByRole('heading', { name: 'Your plan' })).toBeVisible();
  await page.getByRole('button', { name: 'FIRE', exact: true }).click();
  await expect(page).toHaveURL(/#\/retirement\/fire$/);
  await expect(page.getByRole('heading', { name: 'Your numbers' })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Your plan' })).toBeVisible();
  // Its address from before still works.
  await open(page, 'fire');
  await expect(page).toHaveURL(/#\/retirement\/fire$/);
  await expect(page.locator('main')).toContainText('To stop working at 65');
});
test('FIRE: begins with the retirement plan, and both keep the same ages', async ({ page }) => {
  await start(page);
  await restore(page, sample());
  await open(page, 'retirement/fire');
  await expect(page.locator('main')).toContainText('save each month');
  await page.getByLabel('Stop working at age', { exact: true }).fill('58');
  await page.getByRole('button', { name: 'Save plan' }).click();
  await expect(page.getByText('Plan saved.')).toBeVisible();
  await open(page, 'retirement');
  await expect(page.getByLabel('Retire at age', { exact: true })).toHaveValue('58');
  await page.getByLabel('Retire at age', { exact: true }).fill('61');
  await page.getByRole('button', { name: 'Save plan' }).click();
  await open(page, 'retirement/fire');
  await expect(page.getByLabel('Stop working at age', { exact: true })).toHaveValue('61');
});
test('FIRE: the open form follows a plan saved in another tab, but keeps what was typed', async ({ page, context }) => {
  await start(page);
  await restore(page, sample());
  await open(page, 'retirement/fire');
  const age = page.getByLabel('Stop working at age', { exact: true }),
    other = await context.newPage();
  await other.goto('/#/retirement');
  const plan = async (v: string) => {
    await other.getByLabel('Retire at age', { exact: true }).fill(v);
    await other.getByRole('button', { name: 'Save plan' }).click();
    await expect(other.getByRole('button', { name: 'Saved' })).toBeDisabled();
  };
  await plan('57');
  await expect(age).toHaveValue('57');
  await age.fill('63');
  await plan('59');
  await page.waitForTimeout(500);
  await expect(age).toHaveValue('63');
});
test('repeating costs: any interval, per month, year or another cycle', async ({ page }) => {
  await start(page);
  await addAccount(page, 'Bank', '1000');
  const add = async (name: string, amount: string, pick: (d: ReturnType<typeof dlg>) => Promise<unknown>) => {
    const d = await newTx(page);
    await d.getByLabel('Amount').fill(amount);
    await d.getByLabel('Description').fill(name);
    await pick(d);
    await saveTx(page);
  };
  await add('Streaming', '10', d => d.getByLabel('Repeat').selectOption('month'));
  await add('Insurance', '60', d => d.getByLabel('Repeat').selectOption({ label: 'Every 6 months' }));
  await add('Contact lenses', '36.50', async d => {
    await d.getByLabel('Repeat').selectOption('own');
    await d.getByLabel('How many').fill('100');
    await expect(d.getByText('A whole number from 1 to 99.')).toBeVisible();
    await d.getByLabel('How many').fill('73');
  });
  await open(page, 'recurring');
  const card = page.locator('.card', { hasText: 'What repeating payments cost' });
  // 10 + 60/6 + 36.50 five times a year
  await expect(card.locator('.hero')).toHaveText('£35.21');
  await expect(card).toContainText('£422.50 a year');
  await expect(card).toContainText('£106.50 paid');
  await expect(card).toContainText('£36.50 every 73 days');
  await card.getByLabel('Per').selectOption('year');
  await expect(card.locator('.hero')).toHaveText('£422.50');
  await card.getByLabel('Per').selectOption({ label: '3 months' });
  await expect(card.locator('.hero')).toHaveText('£105.63');
  if (process.env.SHOTS)
    await page.screenshot({ path: `${process.env.SHOTS}/${test.info().project.name}-costs.png`, fullPage: true });
  // The interval opens again as it was typed.
  const row = page.locator('.card', { hasText: 'All repeating' }).getByRole('listitem').filter({ hasText: 'Contact' });
  await expect(row).toContainText('Every 73 days, next');
  await row.getByRole('button', { name: 'Edit' }).click();
  await expect(dlg(page).getByLabel('How many')).toHaveValue('73');
  await dlg(page).getByLabel('Days, weeks, months or years').selectOption('week');
  await dlg(page).getByLabel('How many').fill('2');
  await dlg(page).getByRole('button', { name: 'Save changes' }).click();
  await expect(row).toContainText('Every 2 weeks, next');
});
test('targets: what to save and invest each month or year', async ({ page }) => {
  await start(page);
  await addAccount(page, 'Bank', '1000');
  await addAccount(page, 'Broker', '', { type: 'Investment' });
  let d = await newTx(page);
  await d.getByRole('button', { name: 'Income' }).click();
  await d.getByLabel('Amount').fill('500');
  await saveTx(page);
  d = await newTx(page);
  await d.getByLabel('Amount').fill('100');
  await saveTx(page);
  await open(page, 'budgets');
  const add = async (fill: () => Promise<unknown>) => {
    await page.getByRole('button', { name: 'Add target' }).click();
    d = dlg(page);
    await fill();
    await d.getByRole('button', { name: 'Add target' }).click();
    await expect(d).toBeHidden();
  };
  await add(() => d.getByLabel('Amount').fill('1000'));
  const saving = page.locator('.card', { hasText: 'Saving targets' });
  await expect(saving).toContainText('£400.00 saved');
  await expect(saving).toContainText('£600.00 to go');
  // The bar fills the card.

  expect((await saving.locator('.meter').boundingBox())!.width).toBeGreaterThan(
    (await saving.boundingBox())!.width - 80,
  );
  await add(async () => {
    await d.getByRole('button', { name: 'Invest', exact: true }).click();
    await expect(d.getByLabel('What counts')).toContainText('Money put into Broker');
    await d.getByLabel('Amount').fill('1200');
    await d.getByLabel(/^Every/).selectOption('year');
  });
  const invest = page.locator('.card', { hasText: 'Investment targets' });
  await expect(invest).toContainText('£0.00 invested');
  await expect(invest).toContainText('£1,200.00 to go');
  // The same target twice is refused.
  await page.getByRole('button', { name: 'Add target' }).click();
  await dlg(page).getByLabel('Amount').fill('5');
  await expect(dlg(page).getByText('There is already a target like this.')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Discard' }).click();
  await expect(dlg(page)).toHaveCount(0);
  // Moving money to the broker is saved and invested.
  d = await newTx(page, 'Transfer');
  await d.getByLabel('Amount').fill('300');
  await d.getByLabel(/^From/).selectOption({ label: 'Bank (GBP)' });
  await d.getByLabel(/^To/).selectOption({ label: 'Broker (GBP)' });
  await saveTx(page);
  await open(page, 'budgets');
  await expect(invest).toContainText('£300.00 invested');
  await expect(saving).toContainText('£400.00 saved');
  if (process.env.SHOTS)
    await page.screenshot({ path: `${process.env.SHOTS}/${test.info().project.name}-targets.png`, fullPage: true });
  await saving.getByRole('button').click();
  await dlg(page).getByLabel('Amount').fill('350');
  await dlg(page).getByRole('button', { name: 'Save target' }).click();
  await expect(saving).toContainText('Reached');
  await open(page, 'home');
  await expect(page.locator('main')).toContainText('£900.00 to go this year');
  // FIRE can set the monthly one.
  await open(page, 'retirement/fire');
  await page.getByLabel('Year of birth', { exact: true }).fill(String(new Date().getFullYear() - 30));
  await page.getByLabel('Pay each month, after tax').fill('5000');
  await page.getByLabel('Spending each month now').fill('3000');
  await page.getByRole('button', { name: 'Update my monthly saving target' }).click();
  await expect(page.getByText('Target saved. Budgets shows')).toBeVisible();
  await open(page, 'budgets');
  await expect(saving.getByRole('button')).toHaveCount(1);
  await expect(saving).not.toContainText('Reached£');
  await expect(saving).toContainText('to go');
});
test('a button leads back to the top of a long page', async ({ page }) => {
  await start(page);
  await restore(page, sample());
  await open(page, 'transactions');
  const up = page.getByRole('button', { name: 'Back to top' });
  await expect(up).toHaveCount(0);
  await page.evaluate(() => scrollTo(0, innerHeight * 2));
  await expect(up).toBeInViewport({ ratio: 1 });
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${test.info().project.name}-top.png` });
  await up.click();
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
  await expect(up).toHaveCount(0);
  // The keyboard goes on from the top too.
  expect(await page.evaluate(() => document.activeElement?.id)).toBe('main');
  await page.evaluate(() => scrollTo(0, innerHeight * 2));
  await expect(up).toBeVisible();
  await open(page, 'home'); // another page starts at its top
  await expect(up).toHaveCount(0);
});
test('filters, search and bulk delete', async ({ page }) => {
  await start(page);
  await restore(page, sample());
  await open(page, 'transactions');
  await page.getByLabel('Search transactions').fill('Dinner');
  await expect(page.locator('.tx')).toHaveCount(1);
  await page.getByLabel('Search transactions').fill('zzz');
  await expect(page.locator('.tx')).toHaveCount(0);
  await page.getByLabel('Search transactions').fill('Shop 1');
  await page.getByRole('button', { name: 'Select', exact: true }).click();
  await page.getByRole('button', { name: /Select all/ }).click();
  const n = await page.locator('.tx').count();
  expect(n).toBeGreaterThan(10);
  await page.getByRole('button', { name: 'Delete' }).click();
  if (
    await dlg(page)
      .isVisible()
      .catch(() => false)
  )
    await dlg(page)
      .getByRole('button', { name: /Delete/ })
      .click();
  await expect(page.locator('.tx')).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('.tx')).toHaveCount(n);
});
test('typing straight after creating a new tag loses nothing', async ({ page }) => {
  await start(page);
  await open(page, 'budgets');
  await page.getByRole('button', { name: 'Add budget' }).click();
  const d = dlg(page);
  await d.getByLabel('Tag', { exact: true }).fill('Brand new');
  await d.getByLabel('Tag', { exact: true }).press('Enter');
  await d.getByLabel('Amount').fill('100');
  await expect(d.getByRole('button', { name: 'Remove Brand new' })).toBeVisible();
  await expect(d.getByLabel('Amount')).toHaveValue('100');
});
test('switching the main currency keeps the typed numbers', async ({ page }) => {
  await start(page);
  await open(page, 'budgets');
  await page.getByRole('button', { name: 'Add budget' }).click();
  const d = dlg(page);
  await d.getByLabel('All spending').check();
  await d.getByLabel('Amount').fill('5000');
  await d.getByRole('button', { name: 'Add budget' }).click();
  await expect(d).toBeHidden();
  await open(page, 'settings');
  await page.getByLabel('Main currency').selectOption('JPY');
  await dlg(page).getByRole('button', { name: 'Switch to JPY' }).click();
  await expect(dlg(page)).toBeHidden();
  await open(page, 'budgets');
  await expect(page.locator('main')).toContainText('¥5,000 left');
});
test('transactions as a calendar: colours, a day, and adding to it', async ({ page, isMobile }) => {
  await start(page);
  await addAccount(page, 'Bank', '100');
  await open(page, 'transactions');
  await page.getByRole('button', { name: 'Calendar', exact: true }).click();
  const main = page.getByRole('main'),
    day = main.getByRole('button', { name: new RegExp(`^\\w+,? .*\\b15\\b.*: `) }).first(),
    panel = page.locator('.oneday');
  await expect(main.locator('.heat-day[aria-current]')).toBeVisible();
  await day.click();
  await expect(day).toHaveAttribute('aria-pressed', 'true');

  // The + is on the chosen day, and with a mouse on the one below the pointer.
  if (!isMobile) {
    const other = main.locator('.heat-cell').nth(4);
    await expect(other.locator('.heat-add')).toHaveCSS('opacity', '0');
    await other.hover();
    await expect(other.locator('.heat-add')).toHaveCSS('opacity', '1');
  }
  const add = async (amount: string, name: string, type?: string) => {
    await main.getByRole('button', { name: /^Add a transaction on .*\b15\b/ }).click();
    if (type) await dlg(page).getByRole('button', { name: type, exact: true }).click();
    await expect(dlg(page).getByLabel('Date', { exact: true })).toHaveValue(/-15$/);
    await dlg(page).getByLabel('Amount').fill(amount);
    await dlg(page).getByLabel('Description').fill(name);
    await saveTx(page);
  };
  await add('4321', 'Sofa');
  await expect(panel.getByRole('button', { name: /Sofa/ })).toBeVisible();
  // The most of the month, so the strongest colour.
  await expect(day).toHaveAttribute('data-level', '4');
  await expect(day).toHaveAttribute('aria-label', /Spending £4,321\.00, 1 transaction$/);

  const by = main.getByLabel('Colour the days by');
  await by.selectOption({ label: 'Income' });
  await expect(day).not.toHaveAttribute('data-level');
  await add('5000', 'Bonus', 'Income');
  await expect(day).toHaveAttribute('data-level', '4');
  await by.selectOption({ label: 'Income less spending' });
  await expect(day).toHaveAttribute('aria-label', /£679\.00, 2 transactions$/);
  await by.selectOption({ label: 'Number of transactions' });
  await expect(day).toHaveAttribute('aria-label', /: 2 transactions$/);
  if (process.env.SHOTS)
    await page.screenshot({ path: `${process.env.SHOTS}/${test.info().project.name}-month.png`, fullPage: true });

  // The filters apply here too.
  await page.getByLabel('Search transactions').fill('Sofa');
  await expect(day).toHaveAttribute('aria-label', /: 1 transaction$/);
  await page.getByLabel('Search transactions').fill('');

  // With the keyboard, over the end of the month.
  await day.focus();
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowDown');
  await expect(main.locator('.heat-day[aria-pressed="true"]')).toBeFocused();
  await main.getByRole('button', { name: 'Today', exact: true }).click();

  // A year, and back into one of its months.
  await main.getByRole('button', { name: 'Year', exact: true }).click();
  await expect(main.locator('.heat')).toHaveCount(12);
  if (process.env.SHOTS)
    await page.screenshot({ path: `${process.env.SHOTS}/${test.info().project.name}-year.png`, fullPage: true });
  await main
    .getByRole('button', { name: /\b3\b.*: / })
    .first()
    .click();
  await expect(main.locator('.heat')).toHaveCount(1);
  await expect(panel).toBeVisible();

  // The choice is kept on this device. A link to certain transactions still shows the list.
  await page.waitForTimeout(300);
  await page.reload();
  await expect(main.locator('.heat')).toHaveCount(1);
  await expect(by).toHaveValue('count');
  await open(page, 'home');
  await open(page, 'transactions?view=calendar');
  await expect(main.locator('.heat')).toHaveCount(1);
  await expect(main.getByLabel('Only untagged')).toHaveCount(0); // the filters stay closed
  await open(page, 'home');
  await open(page, 'transactions?q=Sofa');
  await expect(page.locator('.tx')).toHaveCount(1);
  await expect(main.locator('.heat')).toHaveCount(0);
});
test('the bell: my changes, a reminder and its settings', async ({ page }) => {
  await start(page);
  await addAccount(page, 'Bank', '100');
  const bell = page.getByRole('link', { name: /^Notifications/ }).last();
  await expect(bell).toHaveAccessibleName('Notifications');
  await newTx(page);
  await dlg(page).getByLabel('Amount').fill('12');
  await dlg(page).getByLabel('Description').fill('Tea');
  await saveTx(page);
  await open(page, 'transactions');
  await page.getByRole('button', { name: /Tea/ }).click();
  await dlg(page).getByLabel('Amount').fill('15');
  await dlg(page).getByRole('button', { name: 'Save' }).click();
  await expect(dlg(page)).toHaveCount(0);
  await page.waitForFunction(() => !history.state?.dialog);
  await expect(bell).toHaveAccessibleName('Notifications'); // my own are nothing new

  // A payment that is due tomorrow. The hour is set to midnight, so that the test works at any time of day.
  await open(page, 'notices');
  const main = page.getByRole('main');
  await main.getByLabel(/^At/).selectOption('0');
  await expect(main.getByText('You added Tea, £12.00.')).toBeVisible();
  await expect(main.getByText('Amount: £12.00 → £15.00')).toBeVisible();
  await newTx(page);
  await dlg(page).getByLabel('Amount').fill('900');
  await dlg(page).getByLabel('Description').fill('Rent');
  await dlg(page)
    .getByLabel('Date', { exact: true })
    .evaluate((e: HTMLInputElement) => {
      // Yesterday, every 2 days: due again tomorrow. Set as React hears it, because on a phone the box can't be typed in.
      const t = new Date();
      t.setDate(t.getDate() - 1);
      const s = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(e, s);
      e.dispatchEvent(new Event('input', { bubbles: true }));
    });
  await dlg(page)
    .getByLabel(/^Repeat/)
    .selectOption({ label: 'Another interval…' });
  await dlg(page).getByLabel('How many').fill('2');
  await dlg(page).getByLabel('Days, weeks, months or years').selectOption('day');
  await saveTx(page);
  await expect(main.getByText('Rent is due tomorrow: £900.00.')).toBeVisible();
  await expect(main.getByRole('button', { name: /^Rent is due.*New/ })).toBeVisible();
  if (process.env.SHOTS)
    await page.screenshot({ path: `${process.env.SHOTS}/${test.info().project.name}-notices.png`, fullPage: true });
  await main.getByRole('button', { name: 'My changes' }).click();
  await expect(main.getByText('Rent is due tomorrow: £900.00.')).toHaveCount(0);
  await main.getByRole('button', { name: 'ExFin', exact: true }).click();
  await expect(main.getByRole('heading', { level: 2 }).first()).toContainText(/\w/);
  await main.getByRole('button', { name: 'All', exact: true }).click();
  await main.getByRole('button', { name: /Tea/ }).first().click();
  await expect(page.locator('.tx')).toHaveCount(1);

  // Cleared for good: the same reminder does not come back.
  await open(page, 'notices');
  await main.getByRole('button', { name: 'Clear all' }).click();
  await expect(main.getByText(/^Nothing yet/)).toBeVisible();
  await page.waitForTimeout(300);
  await page.reload();
  await page.waitForTimeout(2500);
  await expect(main.getByText(/^Nothing yet/)).toBeVisible();
});

test('amounts: commas appear while typing, the Indian way or in thousands; a new account is Savings', async ({
  page,
}) => {
  await start(page, 'INR');
  await open(page, 'accounts');
  await page.getByRole('button', { name: 'Add account' }).click();
  const d = dlg(page),
    box = d.getByLabel('Balance when you start');
  await expect(d.getByLabel('Type')).toHaveValue('savings');
  await d.getByLabel('Name').fill('Bank');
  await box.pressSequentially('10000000');
  await expect(box).toHaveValue('1,00,00,000');
  // A digit in the middle: the cursor stays behind it.
  const cursor = (at: number) => box.evaluate((x: HTMLInputElement, n) => x.setSelectionRange(n, n), at);
  await cursor(1);
  await box.pressSequentially('25');
  await expect(box).toHaveValue('1,25,00,00,000');
  await box.press('Backspace');
  await box.press('Backspace');
  await expect(box).toHaveValue('1,00,00,000');
  await cursor(11);
  await box.pressSequentially('.50');
  await expect(box).toHaveValue('1,00,00,000.50');
  await d.getByRole('button', { name: 'Add account' }).click();
  await expect(d).toBeHidden();
  await expect(page.locator('main')).toContainText('₹1,00,00,000.50');

  await open(page, 'settings');
  await page.getByLabel('Commas in amounts').selectOption('thousands');
  await open(page, 'accounts');
  await expect(page.locator('main')).toContainText('₹10,000,000.50');
  const t = await newTx(page),
    amount = t.getByLabel('Amount');
  await amount.pressSequentially('1234567');
  await expect(amount).toHaveValue('1,234,567');
  await t.getByLabel('Description').fill('Car');
  await saveTx(page);
  await expect(page.locator('main')).toContainText('₹8,765,433.50');
});

test('split by amount or percent: the rest goes to those not typed, and typed ones stay', async ({ page }) => {
  await start(page);
  await addAccount(page, 'Bank', '1000');
  let d = await newTx(page, 'Shared bill');
  await d.getByLabel('Amount', { exact: true }).fill('90');
  await d.getByLabel('Description').fill('Dinner');
  await person(page, 'Ana');
  await person(page, 'Bo');
  const all = async (kind: string, ...v: string[]) => {
    for (const [i, n] of ['You', 'Ana', 'Bo', 'Cy'].slice(0, v.length).entries())
      await expect(d.getByLabel(`${n} ${kind}`, { exact: true }), n).toHaveValue(v[i]);
  };
  const box = (n: string, kind = 'amount') => d.getByLabel(`${n} ${kind}`, { exact: true });
  await d.getByRole('button', { name: 'Amounts', exact: true }).click();
  await all('amount', '30.00', '30.00', '30.00');
  await box('You').fill('50');
  await all('amount', '50', '20.00', '20.00');
  await box('Ana').fill('10');
  await all('amount', '50', '10', '30.00');
  // The bill itself changes: only the one not typed follows.
  await d.getByLabel('Amount', { exact: true }).fill('100');
  await all('amount', '50', '10', '40.00');
  // Someone new takes part of the rest.
  await person(page, 'Cy');
  await all('amount', '50', '10', '20.00', '20.00');
  // Emptied, it is filled in again.
  await box('Ana').fill('');
  await box('Ana').blur();
  await all('amount', '50', '16.67', '16.67', '16.66');
  await d.getByRole('button', { name: 'Remove Cy', exact: true }).click();
  await all('amount', '50', '25.00', '25.00');
  if (process.env.SHOTS && test.info().project.name !== 'iphone-webkit') {
    await box('Bo').scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${process.env.SHOTS}/rest-${test.info().project.name}.png` });
  }
  // All typed: nothing moves, and ExFin says what is missing.
  await box('Ana').fill('20');
  await box('Bo').fill('20');
  await all('amount', '50', '20', '20');
  await expect(d.getByText('£10.00 left to assign')).toBeVisible();
  await box('Bo').fill('30');
  await saveTx(page);
  // Later, changing one lets the others follow in proportion.
  await open(page, 'transactions');
  await page.getByRole('button', { name: /^Dinner/ }).click();
  d = dlg(page);
  await all('amount', '50.00', '20.00', '30.00');
  await box('You').fill('60');
  await all('amount', '60', '16.00', '24.00');
  await d.getByRole('button', { name: 'Equally', exact: true }).click();
  await d.getByRole('button', { name: 'Percent', exact: true }).click();
  await all('percent', '33.34', '33.33', '33.33');
  await box('You', 'percent').fill('50');
  await all('percent', '50', '25', '25');
  await saveTx(page);
  await open(page, 'people');
  await expect(page.getByRole('button', { name: /^Ana/ })).toContainText('owes you £25.00');
});
/** Nothing on the page that is hard to read or to use with a screen reader. */
const readable = async (page: Page) => {
  await still(page);
  expect(await hardToRead(page)).toEqual([]);
};
/** Adds a group of you and others. Without a kind it is left as the form offers it. */
async function addGroup(page: Page, name: string, who: string[], kind?: 'Joint group') {
  await open(page, 'shared');
  await page.locator('main').getByRole('button', { name: 'Add group' }).click();
  const d = dlg(page);
  await expect(d.getByRole('button', { name: 'Simple group' })).toHaveAttribute('aria-pressed', 'true');
  if (kind) await d.getByRole('button', { name: kind }).click();
  await d.getByLabel('Group name').fill(name);
  for (const n of who) await person(page, n);
  return d;
}
const saveGroup = async (page: Page, name: string) => {
  await dlg(page)
    .getByRole('button', { name: /^(Add|Save) group$/ })
    .click();
  await expect(dlg(page)).toBeHidden();
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
  await page.waitForFunction(() => !history.state?.dialog);
};
test('joint group: pays and shares like a person, with parts of 60 and 40', async ({ page }) => {
  await start(page);
  await addAccount(page, 'Bank', '1000');
  let d = await addGroup(page, 'Our family', ['Ravi'], 'Joint group');
  await expect(d.getByLabel('Everyone has the same part')).toBeChecked();
  await d.getByLabel('Everyone has the same part').uncheck();
  await d.getByLabel('You: part').fill('0');
  await d.getByLabel('Ravi: part').fill('0');
  await expect(d.getByRole('alert')).toHaveText('Give at least one person a part.');
  await expect(d.getByRole('button', { name: 'Add group' })).toBeDisabled();
  await d.getByLabel('You: part').fill('3');
  await d.getByLabel('Ravi: part').fill('2');
  await expect(d.getByText('60%')).toBeVisible();
  await readable(page);
  await saveGroup(page, 'Our family');

  // Paid by me, all of it for the group.
  const main = page.locator('main');
  await page.getByRole('button', { name: 'Add payment' }).click();
  d = dlg(page);
  const whom = d.getByRole('group', { name: 'For' });
  await expect(whom.getByRole('button', { name: 'Our family' })).toHaveAttribute('aria-pressed', 'true');
  await d.getByLabel('Amount', { exact: true }).fill('50');
  await expect(d.getByText('Your part: £30.00')).toBeVisible();
  await expect(d.getByRole('group', { name: 'How to split' })).toHaveCount(0);
  await d.getByLabel('Description').fill('Groceries');
  await readable(page);
  await saveTx(page);
  await expect(main).toContainText('spent by the group. Your part is £30.00.');
  await expect(main).toContainText('Our family pays you');
  await expect(main.getByRole('button', { name: /Groceries/ })).toContainText('-£50.00');
  await readable(page);

  // From the plain expense form, one tap away. The group pays this one itself.
  d = await newTx(page);
  await expect(whom.getByRole('button', { name: 'You' })).toHaveAttribute('aria-pressed', 'true');
  await d.getByLabel('Amount', { exact: true }).fill('20');
  await d.getByLabel('Description').fill('Milk');
  await whom.getByRole('button', { name: 'Our family' }).click();
  await expect(d.getByRole('button', { name: 'Shared bill' })).toHaveAttribute('aria-pressed', 'true');
  await expect(d.getByLabel('Amount', { exact: true })).toHaveValue('20');
  await d.getByRole('button', { name: 'Our family paid', exact: true }).click();
  await expect(d.getByLabel(/^From account/)).toHaveCount(0);
  await saveTx(page);
  // The group pays for something of mine. Back to "You" leaves who paid as it is.
  d = await newTx(page, 'Shared bill');
  await d.getByLabel('Amount', { exact: true }).fill('15');
  await d.getByLabel('Description').fill('Shoes');
  await whom.getByRole('button', { name: 'Our family' }).click();
  await d.getByRole('button', { name: 'Our family paid', exact: true }).click();
  await whom.getByRole('button', { name: 'You' }).click();
  await saveTx(page);

  // With a friend: the group takes the place of its members, and can count as two.
  d = await newTx(page, 'Shared bill');
  await d.getByLabel('Amount', { exact: true }).fill('30');
  await d.getByLabel('Description').fill('Dinner');
  await person(page, 'Meera');
  await expect(d.getByRole('button', { name: 'Remove You' })).toBeVisible();
  await d.getByRole('button', { name: 'Our family', exact: true }).click();
  await expect(d.getByRole('button', { name: 'Remove You' })).toHaveCount(0);
  await expect(d.getByText('Your part: £9.00')).toBeVisible();
  await d.getByRole('button', { name: 'Count Our family as 2 people' }).click();
  await expect(d.getByText('Your part: £12.00')).toBeVisible();
  await saveTx(page);
  d = await newTx(page);
  await d.getByLabel('Amount', { exact: true }).fill('7');
  await d.getByLabel('Description').fill('Lunch');
  await saveTx(page);

  // 30 + 12 + 15 + 12 + 7 is mine. Without the group 15 + 7. The group spent 50 + 20 + 20.
  await open(page, 'home');
  const eyes = (n: string) => page.getByRole('group', { name: 'Whose spending' }).getByRole('button', { name: n });
  await expect(main).toContainText('Spent this month£76.00');
  await eyes('Without group').click();
  await expect(main).toContainText('Spent on your own this month£22.00');
  await expect(main).toContainText('Left out: your part of the group£54.00');
  await expect(main.getByRole('button', { name: /Groceries/ })).toHaveCount(0);
  await readable(page);
  await eyes('Whole group').click();
  await expect(main).toContainText('Spent by the group this month£90.00');
  await expect(main).toContainText('Your part of it£54.00');
  await expect(main.getByRole('button', { name: /Lunch/ })).toHaveCount(0);
  // The choice holds on other pages, and after a new start.
  await page.reload();
  await expect(main).toContainText('Spent by the group this month£90.00');
  await open(page, 'transactions');
  await expect(eyes('Whole group')).toHaveAttribute('aria-pressed', 'true');
  await expect(main).toContainText('Spent £90.00');
  await expect(main).not.toContainText('income');
  await open(page, 'insights');
  await expect(main.locator('.hero')).toHaveText('£90.00');
  await expect(main.getByRole('heading', { name: 'Net worth, last 12 months' })).toHaveCount(0);
  await eyes('All mine').click();
  await expect(main.locator('.hero')).toHaveText('£76.00');

  // Settling up: 50 + 20 of the dinner, less the shoes. Meera owes me, as I paid.
  await open(page, 'people');
  await expect(main.getByRole('button', { name: /^Our family/ })).toContainText('owes you £55.00');
  await expect(main.getByRole('button', { name: /^Meera/ })).toContainText('owes you £10.00');
  await main.getByRole('button', { name: /^Our family/ }).click();
  await expect(page.getByRole('heading', { name: 'Our family', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'Settle' }).click();
  await expect(dlg(page).getByLabel('Amount', { exact: true })).toHaveValue('55.00');
  await expect(dlg(page).getByLabel('Group')).toHaveCount(0);
  await saveTx(page);
  await expect(main).toContainText('Everyone is settled up.');
  await expect(main).toContainText('spent by the group. Your part is £54.00.');
  // 1000 - 50 - 30 - 7 + 55.
  await open(page, 'accounts');
  await expect(main.getByRole('button', { name: /^Bank/ })).toContainText('£968.00');
});
test('joint group: a friend and the group settle, debts can be off, and by name', async ({ page }) => {
  await start(page);
  await addGroup(page, 'Home', ['Ravi'], 'Joint group');
  await saveGroup(page, 'Home');
  const main = page.locator('main');
  await page.getByRole('button', { name: 'Add payment' }).click();
  let d = dlg(page);
  await d.getByLabel('Amount', { exact: true }).fill('40');
  await d.getByLabel('Description').fill('Tickets');
  await d.getByRole('button', { name: 'Home paid', exact: true }).click();
  await person(page, 'Meera');
  await expect(d.getByLabel('Group')).toHaveValue(''); // Meera would not know the group
  await saveTx(page);
  await expect(main).toContainText('Meera pays Home');
  await page.getByRole('button', { name: 'Settle' }).click();
  await saveTx(page);
  await expect(main).toContainText('Everyone is settled up.');
  await open(page, 'people');
  await expect(main.getByRole('button', { name: /^Meera/ })).toContainText('settled up');

  // By name, as before the group was a joint one: it is still the group's spending, and 5 of it is mine.
  await open(page, 'shared');
  await main.getByRole('button', { name: /^Home/ }).click();
  await page.getByRole('button', { name: 'Add payment' }).click();
  d = dlg(page);
  await d.getByLabel('Amount', { exact: true }).fill('10');
  await d.getByLabel('Description').fill('Tea');
  await d.getByRole('button', { name: 'Split between its people by name' }).click();
  await expect(d.getByRole('button', { name: 'Remove Ravi' })).toBeVisible();
  await expect(d.getByLabel('Group')).not.toHaveValue('');
  await saveTx(page);
  await expect(main).toContainText('£30.00spent by the group. Your part is £15.00.');
  await expect(main).toContainText('Ravi pays you');

  // No debts: nothing about owing, here or among the people.
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  d = dlg(page);
  await expect(d.getByRole('group', { name: 'Kind of group' })).toHaveCount(0);
  await expect(d.getByRole('button', { name: 'Make it an activity' })).toHaveCount(0);
  await d.getByLabel(/Keep track of who/).uncheck();
  await saveGroup(page, 'Home');
  await expect(main).not.toContainText('Who pays whom');
  await expect(main).not.toContainText('Balances');
  await expect(main.getByRole('button', { name: /Tea/ })).not.toContainText('lent');
  await open(page, 'people');
  await expect(main.getByRole('button', { name: /^Ravi/ })).toContainText('settled up');
});
test('joint group: from a backup, from a simple group with bills, and two of them', async ({ page }) => {
  const doc: any = sample(0);
  doc.tables.groups.push({ id: 'g2', name: 'Parents', memberIds: ['p2'], joint: { parts: { me: 1, p2: 1 } } });
  await start(page);
  await restore(page, doc);
  const main = page.locator('main'),
    eyes = (n: string) => page.getByRole('group', { name: 'Whose spending' }).getByRole('button', { name: n });
  await open(page, 'shared/g1');
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await dlg(page).getByRole('button', { name: 'Joint group' }).click();
  await expect(dlg(page).getByText('can’t be made a simple one again')).toBeVisible();
  await saveGroup(page, 'Trip');
  // Its bill of 90 stays, and is the group's spending now. A third of it is mine.
  await expect(main).toContainText('£90.00');
  await expect(main).toContainText('Your part is £30.00');
  await expect(main).toContainText('Sam pays you');
  await page.getByRole('button', { name: 'Add payment' }).click();
  await dlg(page).getByLabel('Amount', { exact: true }).fill('9');
  await saveTx(page);
  await open(page, 'shared/g2');
  await page.getByRole('button', { name: 'Add payment' }).click();
  await dlg(page).getByLabel('Amount', { exact: true }).fill('8');
  await saveTx(page);
  // Without groups: nothing. One of them can be put back, but not both taken away.
  await open(page, 'transactions?from=2020-01-01');
  await eyes('Whole group').click();
  await expect(main).toContainText('Spent £107.00');
  const show = page.getByRole('group', { name: 'Show', exact: true });
  await show.getByRole('button', { name: 'Trip' }).click();
  await expect(main).toContainText('Spent £8.00');
  await show.getByRole('button', { name: 'Parents' }).click();
  await expect(main).toContainText('Spent £8.00');
  await eyes('Without group').click();
  await expect(main).toContainText('Spent £33.00');
  await readable(page);
});
/** The row of an account, a person or a transaction on the page. */
const rowOf = (page: Page, name: string) =>
  page
    .locator('main')
    .getByRole('button', { name: new RegExp('^' + name) })
    .first();
test('joint account: the group pays from it, money goes in and out, and my part is mine', async ({ page }) => {
  await start(page);
  await addAccount(page, 'Bank', '1000');
  await addGroup(page, 'Our family', ['Ravi'], 'Joint group');
  await saveGroup(page, 'Our family');
  const main = page.locator('main'),
    joint = 'Home account (GBP)';
  // Until the group has an account, nothing asks for one.
  await page.getByRole('button', { name: 'Add payment' }).click();
  let d = dlg(page);
  await d.getByRole('button', { name: 'Our family paid', exact: true }).click();
  await expect(d.getByLabel('From account')).toHaveCount(0);
  await d.getByRole('button', { name: 'Close' }).click();
  await page.waitForFunction(() => !history.state?.dialog);

  await page.getByRole('button', { name: 'Add joint account' }).click();
  await expect(d.getByLabel('Belongs to')).toHaveValue(/.+/);
  await expect(d.getByLabel('Type').getByRole('option', { name: 'Investment' })).toHaveCount(1);
  await d.getByLabel('Name').fill('Home account');
  await d.getByLabel('Balance when you start').fill('200');
  await readable(page);
  await d.getByRole('button', { name: 'Add account' }).click();
  await expect(d).toBeHidden();
  await page.waitForFunction(() => !history.state?.dialog);
  // Half of it is mine: 1000 + 100.
  await open(page, 'accounts');
  await expect(main).toContainText('Your part of them is £100.00');
  await open(page, 'home');
  await expect(main.locator('.hero')).toHaveText('£1,100.00');

  // An expense still starts without an account. Choosing the joint one makes the group pay, for itself.
  d = await newTx(page);
  const from = d.getByLabel('From account'),
    whom = d.getByRole('group', { name: 'For' }).getByRole('button', { name: 'Our family' });
  await expect(from.locator('option:checked')).toHaveText('No account');
  await expect(from.locator('optgroup')).toHaveAttribute('label', 'Our family');
  await d.getByLabel('Amount', { exact: true }).fill('40');
  await d.getByLabel('Description').fill('Groceries');
  await from.selectOption({ label: joint });
  await expect(whom).toHaveAttribute('aria-pressed', 'true');
  await expect(d.getByText('Your part: £20.00')).toBeVisible();
  // My own account again: I paid, for the group. And back.
  await from.selectOption({ label: 'Bank (GBP)' });
  await expect(d.getByText('Only you can see which accounts you used.')).toBeVisible();
  await expect(whom).toHaveAttribute('aria-pressed', 'true');
  await from.selectOption({ label: joint });
  await readable(page);
  await saveTx(page);
  await expect(rowOf(page, 'Groceries')).toContainText('Our family paid from Home account');
  await expect(rowOf(page, 'Groceries')).toContainText('-£20.00');
  // Nobody owes anything for it, and it opens the way it was saved.
  await rowOf(page, 'Groceries').click();
  await expect(from.locator('option:checked')).toHaveText(joint);
  await saveTx(page);

  // From the group's page: in, out and an income.
  const family = async () => {
    await open(page, 'shared');
    await main.getByRole('button', { name: /^Our family/ }).click();
    await expect(page.getByRole('heading', { name: 'Our family', level: 1 })).toBeVisible();
  };
  await family();
  await page.getByRole('button', { name: 'Put money in' }).click();
  await expect(d.getByLabel(/^From/).locator('option:checked')).toHaveText('Bank (GBP)');
  await expect(d.getByLabel(/^To/).locator('option:checked')).toHaveText(joint);
  await expect(d.getByLabel('Put in by')).toHaveCount(0);
  await expect(d.getByText('Everyone in Our family sees this. Not which account of yours.')).toBeVisible();
  await d.getByLabel('Amount', { exact: true }).fill('300');
  await saveTx(page);
  await page.getByRole('button', { name: 'Put money in' }).click();
  await d.getByLabel(/^From/).selectOption({ label: 'Outside ExFin' });
  await d.getByLabel('Put in by').selectOption({ label: 'Ravi' });
  await d.getByLabel('Amount', { exact: true }).fill('100');
  await readable(page);
  await saveTx(page);
  await page.getByRole('button', { name: 'Take money out' }).click();
  await d.getByLabel('Amount', { exact: true }).fill('50');
  await d.getByLabel(/^To/).selectOption({ label: 'Outside ExFin' });
  await expect(d.getByLabel('Taken out by').locator('option:checked')).toHaveText('You');
  await saveTx(page);
  await page.getByRole('button', { name: 'Add income' }).click();
  await d.getByLabel('Amount', { exact: true }).fill('10');
  await d.getByLabel('Description').fill('Interest');
  await saveTx(page);
  // 200 - 40 + 300 + 100 - 50 + 10.
  await expect(main).toContainText('£520.00in the accounts of the group. Your part is £260.00.');
  await expect(main).toContainText('You£300.00 in, £50.00 out£250.00');
  await expect(main).toContainText('£40.00spent by the group. Your part is £20.00.');
  await expect(main).toContainText('Everyone is settled up.');
  await expect(rowOf(page, 'Transfer')).toContainText(/Home account to you|Ravi to Home account|Bank to Home account/);
  await readable(page);

  // 1000 - 300 is my own. Half of 520 is mine too.
  await open(page, 'home');
  const eyes = (n: string) => page.getByRole('group', { name: 'Whose spending' }).getByRole('button', { name: n });
  await expect(main.locator('.hero')).toHaveText('£960.00');
  await expect(main).toContainText('Income this month£5.00');
  await eyes('Without group').click();
  await expect(main.locator('.hero')).toHaveText('£700.00');
  await expect(rowOf(page, 'Home account')).toHaveCount(0);
  await eyes('Whole group').click();
  await expect(main).toContainText('What the group has');
  await expect(main.locator('.hero')).toHaveText('£520.00');
  await expect(main).toContainText('Income of the group this month£10.00');
  await expect(rowOf(page, 'Home account')).toContainText('Our family, your part £260.00');
  await readable(page);
  await open(page, 'insights');
  await expect(main.getByRole('heading', { name: 'What the group has, last 12 months' })).toBeVisible();
  await main.getByRole('button', { name: 'Income' }).click();
  await expect(main.locator('.hero').first()).toHaveText('£10.00');
  await eyes('All mine').click();
  await expect(main.locator('.hero').first()).toHaveText('£5.00');
});
test('joint account: from an account of mine, and what the form allows', async ({ page }) => {
  await start(page);
  await addAccount(page, 'Bank', '1000');
  await addAccount(page, 'Savings', '50');
  const main = page.locator('main');
  let d = await newTx(page);
  await d.getByLabel('Amount', { exact: true }).fill('30');
  await d.getByLabel('Description').fill('Secret');
  await d.getByLabel('From account').selectOption({ label: 'Bank (GBP)' });
  await saveTx(page);
  await open(page, 'accounts');
  await rowOf(page, 'Bank').click();
  await expect(page.getByRole('button', { name: 'Make it a joint account' })).toHaveCount(0); // there is no group yet
  for (const n of ['Our family', 'Parents']) {
    await addGroup(page, n, ['Ravi'], 'Joint group');
    await saveGroup(page, n);
  }
  await open(page, 'accounts');
  await rowOf(page, 'Bank').click();
  await page.getByRole('button', { name: 'Make it a joint account' }).click();
  await d.getByLabel('Joint group').selectOption({ label: 'Our family' });
  await expect(d).toContainText('the £970.00 in it now moves there');
  await readable(page);
  await d.getByRole('button', { name: 'Make it a joint account' }).click();
  await expect(main).toContainText('Checking balance of Our family'.replace('Checking', 'Savings'));
  await expect(main.locator('.hero')).toHaveText('£970.00');
  await expect(main).not.toContainText('Secret');
  await expect(page.getByRole('button', { name: 'Delete', exact: true })).toHaveCount(0); // money went through it
  await open(page, 'accounts');
  await expect(main).toContainText('Your part of them is £485.00');
  await page.getByText('Archived (1)').click();
  await expect(main.locator('details').getByRole('button', { name: /^Bank/ })).toContainText('£0.00');

  // An account of the other group, too. One can be deleted while nothing goes through it.
  await page.getByRole('button', { name: 'Add account' }).click();
  await d.getByLabel('Name').fill('Garden');
  await d.getByLabel('Type').selectOption({ label: 'Savings' });
  await d.getByLabel('Belongs to').selectOption({ label: 'Parents' });
  await expect(d.getByLabel('Type').locator('option:checked')).toHaveText('Savings');
  await d.getByRole('button', { name: 'Add account' }).click();
  await expect(d).toBeHidden();
  await page.waitForFunction(() => !history.state?.dialog);
  await rowOf(page, 'Garden').click();
  await expect(page.getByRole('button', { name: 'Delete', exact: true })).toBeVisible();

  // Money can't go straight from one group to the other: neither would see where it came from.
  await page.getByRole('button', { name: 'Put money in' }).click();
  await d.getByLabel('Amount', { exact: true }).fill('5');
  await d.getByLabel(/^From/).selectOption({ label: 'Bank (GBP)' });
  await d.getByRole('button', { name: 'Add transaction' }).click();
  await expect(d.getByText('Money can’t go straight from one joint group to another.')).toBeVisible();
  await d.getByLabel(/^From/).selectOption({ label: 'Savings (GBP)' });
  await saveTx(page);
  await expect(main.locator('.hero')).toHaveText('£5.00');

  // "Add payment" on the account's page: the group pays. Another type keeps the account.
  await page.getByRole('button', { name: 'Add payment' }).click();
  await expect(d.getByLabel('From account').locator('option:checked')).toHaveText('Garden (GBP)');
  await d.getByRole('button', { name: 'Income', exact: true }).click();
  await expect(d.getByLabel('Into account').locator('option:checked')).toHaveText('Garden (GBP)');
  await d.getByRole('button', { name: 'Transfer', exact: true }).click();
  await expect(d.getByLabel(/^From/).locator('option:checked')).toHaveText('Garden (GBP)');
  await expect(d.getByLabel(/^To/).locator('option:checked')).toHaveText('Savings (GBP)');
  await d.getByRole('button', { name: 'Expense', exact: true }).click();
  await expect(d.getByLabel('From account').locator('option:checked')).toHaveText('Garden (GBP)');
  await d.getByRole('button', { name: 'Investment', exact: true }).click();
  await expect(d.getByLabel('From account').locator('option:checked')).toHaveText('Garden (GBP)');
  await expect(d).toContainText('The group buys it, and your part counts as yours.');
  await d.getByRole('button', { name: 'Expense', exact: true }).click();
  await d.getByLabel('Amount', { exact: true }).fill('2');
  await d.getByLabel('From account').selectOption({ label: 'Garden (GBP)' });
  // Several paid: each group that did says from which account.
  await d.getByRole('button', { name: 'You also paid' }).click();
  await d.getByRole('button', { name: 'Everyone paid the same' }).click();
  await d.getByLabel('From account').selectOption({ label: 'Savings (GBP)' });
  await expect(d.getByLabel('Account of Parents').locator('option:checked')).toHaveText('Garden (GBP)');
  await expect(d.getByLabel('From account').locator('optgroup')).toHaveCount(0);
  await readable(page);
  await saveTx(page);
  await expect(main.locator('.hero')).toHaveText('£4.00');

  // Settling up with the group: my account on my side, the group's on its side.
  d = await newTx(page, 'Settle up');
  await d.getByLabel('Amount', { exact: true }).fill('1');
  await d.getByRole('button', { name: 'Change You' }).click();
  for (const [who, name] of [
    ['Paid by', 'Parents'],
    ['Paid to', 'You'],
  ]) {
    await d.getByLabel(who).fill(name);
    await d.getByLabel(who).press('Enter');
  }
  await d.getByLabel('Into account').selectOption({ label: 'Savings (GBP)' });
  await expect(d.getByLabel('Account of Parents').locator('option:checked')).toHaveText('Garden (GBP)');
  await saveTx(page);
  await expect(main.locator('.hero')).toHaveText('£3.00');
});
test('joint budget: limits and a target for all that the group spends', async ({ page }) => {
  await start(page);
  await addAccount(page, 'Bank', '1000');
  await addGroup(page, 'Our family', ['Ravi'], 'Joint group');
  await saveGroup(page, 'Our family');
  const main = page.locator('main'),
    d = dlg(page),
    line = (n: string) => main.locator('button.budget').filter({ hasText: n }),
    eyes = (n: string) => page.getByRole('group', { name: 'Whose spending' }).getByRole('button', { name: n }),
    done = async () => {
      await expect(d).toBeHidden();
      await page.waitForFunction(() => !history.state?.dialog); /* as in saveTx */
    },
    family = async () => {
      await open(page, 'shared');
      await main.getByRole('button', { name: /^Our family/ }).click();
      await expect(page.getByRole('heading', { name: 'Our family', level: 1 })).toBeVisible();
    };
  await expect(main).toContainText('Set a limit for all that Our family spends');
  // A target counts what the group's accounts gain, and it has none yet.
  await page.getByRole('button', { name: 'Add target' }).click();
  await expect(d.getByLabel('Belongs to').locator('option:checked')).toHaveText('Our family');
  await expect(d).toContainText('Add a joint account to Our family first.');
  await expect(d.getByRole('button', { name: 'Add target' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await done();
  await page.getByRole('button', { name: 'Add budget' }).click();
  await expect(d).toContainText('Everyone in Our family sees this budget and can change it.');
  await d.getByLabel('All spending, not one category').check();
  await d.getByLabel(/^Amount/).fill('500');
  await d.getByRole('button', { name: 'Add budget' }).click();
  await done();
  await expect(line('All spending')).toContainText('£500.00 left');
  // One for a category, which is made here.
  await page.getByRole('button', { name: 'Add budget' }).click();
  await d.getByLabel('Category of Our family').fill('Groceries');
  await d.getByLabel('Category of Our family').press('Enter');
  await expect(d.getByRole('button', { name: 'Remove Groceries' })).toBeVisible();
  await d.getByLabel(/^Amount/).fill('100');
  await readable(page);
  await d.getByRole('button', { name: 'Add budget' }).click();
  await done();

  await page.getByRole('button', { name: 'Add payment' }).click();
  await d.getByLabel('Amount', { exact: true }).fill('90');
  await d.getByLabel('Description').fill('Market');
  await d.getByLabel('Category of Our family').click();
  await d.getByRole('button', { name: 'Groceries', exact: true }).click();
  await expect(d).toContainText('Everyone in Our family sees the category.');
  await expect(d.getByLabel('Your own tags')).toBeVisible();
  await readable(page);
  await saveTx(page);
  await expect(line('Groceries')).toContainText('£10.00 left');
  await expect(line('All spending')).toContainText('£410.00 left');
  await expect(rowOf(page, 'Market')).toContainText('Groceries');
  // The next one is sorted by itself. It opens as it was saved, and the category can go.
  await page.getByRole('button', { name: 'Add payment' }).click();
  await d.getByLabel('Amount', { exact: true }).fill('20');
  await d.getByLabel('Description').fill('market');
  await expect(d.getByRole('button', { name: 'Remove Groceries' })).toBeVisible();
  await saveTx(page);
  await expect(line('Groceries')).toContainText('£10.00 over');
  await page.getByRole('button', { name: 'Add payment' }).click();
  await d.getByLabel('Amount', { exact: true }).fill('5');
  await d.getByLabel('Description').fill('Market');
  await d.getByRole('button', { name: 'Remove Groceries' }).click();
  await d.getByLabel('Description').fill('Market ');
  await expect(d.getByRole('button', { name: 'Remove Groceries' })).toHaveCount(0);
  await saveTx(page);
  await expect(line('Groceries')).toContainText('£110.00 of £100.00 per month');
  await expect(line('All spending')).toContainText('£115.00 of £500.00 per month');
  await main.getByRole('button', { name: /^No category/ }).click();
  await expect(d).toHaveCount(0);
  await expect(page.getByLabel('Only without a category of Our family')).toBeChecked();
  const markets = main.getByRole('button', { name: /^market/i });
  await expect(markets).toHaveCount(1);
  await page.getByLabel('Only without a category of Our family').uncheck();
  await page.getByRole('button', { name: 'Filters' }).click();
  await expect(markets).toHaveCount(3);

  // Home warns, and leads to the group.
  await open(page, 'home');
  await expect(main).toContainText('Our family: All spending');
  await main.getByText('Our family: Groceries is £10.00 over budget.').click();
  await expect(page.getByRole('heading', { name: 'Our family', level: 1 })).toBeVisible();

  // My own tag of that name is inside another one. My part counts in my own budget for it.
  await open(page, 'budgets');
  await expect(line('Groceries')).toHaveCount(1);
  await page.getByRole('button', { name: 'Add budget' }).click();
  await expect(d.getByLabel('Belongs to').locator('option:checked')).toHaveText('You');
  await d.getByLabel('Tag', { exact: true }).fill('Groceries');
  await d.getByLabel('Tag', { exact: true }).press('Enter');
  await expect(d.getByRole('button', { name: 'Remove Food / Groceries' })).toBeVisible();
  await d.getByLabel(/^Amount/).fill('200');
  await d.getByRole('button', { name: 'Add budget' }).click();
  await done();
  await expect(line('Groceries').first()).toContainText('£55.00 of £200.00 per month');
  await expect(line('Groceries').last()).toContainText('£110.00 of £100.00 per month');
  await readable(page);
  await eyes('Without group').click();
  await expect(line('Groceries')).toHaveCount(1);
  await expect(line('Groceries')).toContainText('£0.00 of £200.00');
  await eyes('Whole group').click();
  await expect(line('Groceries')).toHaveCount(1);
  await expect(line('Groceries')).toContainText('£110.00 of £100.00');
  await expect(main).not.toContainText('Left to budget');
  // Added from here, it is for the group.
  await page.getByRole('button', { name: 'Add budget' }).click();
  await expect(d.getByLabel('Belongs to').locator('option:checked')).toHaveText('Our family');
  await d.getByLabel('All spending, not one category').check();
  await expect(d.getByText('There is already a budget like this.')).toBeVisible();
  await d.getByLabel(/^Every(Week|$)/).selectOption({ label: 'Year' });
  await d.getByLabel(/^Amount/).fill('5000');
  await d.getByRole('button', { name: 'Add budget' }).click();
  await done();
  await expect(line('All spending')).toHaveCount(2);
  await eyes('All mine').click();

  // Changed, deleted and brought back.
  await family();
  await line('Groceries').click();
  await expect(d.getByLabel('Belongs to')).toBeDisabled();
  await d.getByLabel(/^Amount/).fill('150');
  await d.getByRole('button', { name: 'Save budget' }).click();
  await done();
  await expect(line('Groceries')).toContainText('£40.00 left');
  await line('Groceries').click();
  await d.getByRole('button', { name: 'Delete' }).click();
  await done();
  await expect(line('Groceries')).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(line('Groceries')).toContainText('£40.00 left');

  // Now with an account, and something to save in it.
  await page.getByRole('button', { name: 'Add joint account' }).click();
  await d.getByLabel('Name').fill('Home account');
  await d.getByRole('button', { name: 'Add account' }).click();
  await done();
  await family();
  await page.getByRole('button', { name: 'Add target' }).click();
  await expect(d.getByLabel('What counts').locator('option')).toHaveText([
    'Everything the group keeps',
    'Money put into Home account',
  ]);
  await d.getByLabel(/^Amount/).fill('400');
  await readable(page);
  await d.getByRole('button', { name: 'Add target' }).click();
  await done();
  await page.getByRole('button', { name: 'Put money in' }).click();
  await d.getByLabel('Amount', { exact: true }).fill('300');
  await saveTx(page);
  await expect(line('All saving')).toContainText('£300.00 saved');
  await expect(line('All saving')).toContainText('£100.00 to go');
  await readable(page);
});
test('joint budget: categories of the group on the Tags page, in an import and for several', async ({ page }) => {
  const doc: any = sample(0),
    fam = 'fam';
  doc.tables.groups.push({
    id: fam,
    name: 'Our family',
    memberIds: ['p1'],
    joint: {
      categories: [
        { id: 'cf', name: 'Food at home' },
        { id: 'cs', name: 'School' },
      ],
      budgets: [
        {
          id: 'jb',
          kind: 'expense',
          tagId: 'cf',
          period: 'month',
          amount: 10000,
          currency: 'GBP',
          rollover: false,
          startDate: daysAgo(40),
        },
      ],
    },
  });
  doc.tables.accounts.push({
    id: 'j1',
    name: 'Home account',
    type: 'checking',
    currency: 'GBP',
    order: 10,
    openingBalance: 0,
    groupId: fam,
  });
  await start(page);
  await restore(page, doc);
  const main = page.locator('main'),
    d = dlg(page),
    done = async () => {
      await expect(d).toBeHidden();
      await page.waitForFunction(() => !history.state?.dialog); /* as in saveTx */
    };
  // What the statement calls it becomes a category of the group, and no tag of mine.
  await open(page, 'import');
  await page.getByLabel('Into account').selectOption({ label: 'Home account (GBP)' });
  await page.getByLabel('Statement file').setInputFiles({
    name: 'a.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      `Date,Description,Amount,Category\n${daysAgo(0)},Bakery,-12.50,food at home\n${daysAgo(0)},Fuel,-20.00,Car\n`,
    ),
  });
  await expect(page.getByLabel('Turn categories into those of Our family')).toBeChecked();
  await page.getByRole('button', { name: 'Import 2', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Transactions', exact: true })).toBeVisible();
  await expect(rowOf(page, 'Bakery')).toContainText('Food at home');
  await expect(rowOf(page, 'Fuel')).toContainText('Car');
  await open(page, 'shared/fam');
  await expect(main.locator('button.budget')).toContainText('£12.50 of £100.00 per month');

  await open(page, 'tags');
  const card = main.locator('section, .card').filter({ hasText: 'Categories of Our family' }).last();
  await expect(card.getByRole('button', { name: /^(Car|Food at home|School)/ })).toHaveCount(3);
  await readable(page);
  await card.getByRole('button', { name: 'Add category' }).click();
  await expect(d.getByLabel('Inside')).toHaveCount(0);
  await d.getByLabel('Name').fill('school');
  await expect(d.getByText('That category already exists here.')).toBeVisible();
  await d.getByLabel('Name').fill('Pets / dog');
  await d.getByRole('button', { name: 'Add category' }).click();
  await done();
  await card.getByRole('button', { name: /^Pets-dog/ }).click();
  await d.getByLabel('Name').fill('Pets');
  await readable(page);
  await d.getByRole('button', { name: 'Save category' }).click();
  await done();
  await expect(card.getByRole('button', { name: /^Pets/ })).toBeVisible();

  // Several chosen ones get another category. My own tags are added next to it.
  await open(page, 'transactions');
  await page.getByRole('button', { name: 'Select', exact: true }).click();
  await page.getByRole('button', { name: /^Select all/ }).click();
  await main.getByLabel('Category of Our family for 2 of them').click();
  await main.getByRole('button', { name: 'Pets', exact: true }).click();
  await expect(rowOf(page, 'Bakery')).toContainText('Pets');
  await expect(rowOf(page, 'Fuel')).toContainText('Pets');
  // Any tag and any category can be looked for.
  await page.getByRole('button', { name: 'Filters' }).click();
  await page.getByLabel('Tag', { exact: true }).click();
  await main.getByRole('button', { name: 'Pets (Our family)', exact: true }).click();
  await expect(main.getByRole('button', { name: /^(Bakery|Fuel)/ })).toHaveCount(2);

  // Deleting one takes its budget along, and leaves the payments.
  await open(page, 'tags');
  await card.getByRole('button', { name: /^Food at home/ }).click();
  await d.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByRole('dialog').last()).toContainText('It is deleted for everyone in Our family');
  await page.getByRole('dialog').last().getByRole('button', { name: 'Delete category' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.waitForFunction(() => !history.state?.dialog); /* as in saveTx */
  await expect(card.getByRole('button', { name: /^Food at home/ })).toHaveCount(0);
  await open(page, 'shared/fam');
  await expect(main.locator('button.budget')).toHaveCount(0);
  // Several at once, which only wide screens offer.
  await open(page, 'home');
  if (await page.getByRole('button', { name: 'Add several' }).isVisible()) {
    await page.getByRole('button', { name: 'Add several' }).click();
    await d.getByLabel(/^Account/).selectOption({ label: 'Home account (GBP)' });
    await d.getByLabel('Description 1').fill('Pens');
    await d.getByLabel('Amount 1').fill('3');
    await d.getByLabel('Category 1').click();
    await d.getByRole('button', { name: 'School', exact: true }).click();
    await d.getByRole('button', { name: 'Add 1' }).click();
    await done();
    await open(page, 'accounts/j1');
    await expect(rowOf(page, 'Pens')).toContainText('School');
  }
});
test('joint account: an import leaves out what is there, and asks which account it was', async ({ page }) => {
  const doc: any = sample(0),
    fam = 'fam',
    paid = (o: object) => ({
      type: 'shared',
      date: '2026-01-31',
      amount: 1250,
      currency: 'GBP',
      tags: [],
      status: 'cleared',
      createdAt: 5000,
      ...o,
    });
  doc.tables.groups.push({ id: fam, name: 'Our family', memberIds: ['p1'], joint: {} });
  doc.tables.accounts.push({
    id: 'j1',
    name: 'Home account',
    type: 'checking',
    currency: 'GBP',
    order: 10,
    openingBalance: 0,
    groupId: fam,
  });
  const all = { [fam]: 1250 };
  doc.tables.transactions.push(
    paid({
      id: 'cafe',
      description: 'Cafe',
      shared: { payers: all, shares: all, mode: 'equal', groupId: fam, accounts: { [fam]: 'j1' } },
    }),
    paid({
      id: 'milk',
      description: 'Milk',
      date: daysAgo(0),
      shared: { payers: all, shares: all, mode: 'equal', groupId: fam },
    }),
  );
  await start(page);
  await restore(page, doc);
  const main = page.locator('main'),
    d = dlg(page);
  // Entered without an account, such as by a friend's older ExFin.
  await open(page, 'home');
  await expect(main).toContainText('Which account of Our family was it?');
  await main.getByRole('button', { name: /Milk.*Which account/ }).click();
  await expect(d.getByLabel('From account').locator('option:checked')).toHaveText('Home account (GBP)');
  await saveTx(page);
  await expect(main).not.toContainText('Which account of Our family was it?');
  // Someone else had the first of these already.
  await open(page, 'import');
  await page.getByLabel('Into account').selectOption({ label: 'Home account (GBP)' });
  await expect(main).toContainText('Everyone in Our family sees what you import here');
  await page.getByLabel('Statement file').setInputFiles({
    name: 'a.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      'Date,Description,Amount\n2026-01-31,CAFE 123,-12.50\n2026-01-30,Gas,-20.00\n2026-01-29,Interest,3.00\n',
    ),
  });
  await expect(main).toContainText('2 new, 1 already there');
  await page.getByRole('button', { name: 'Import 2', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Transactions', exact: true })).toBeVisible();
  await open(page, 'accounts/j1');
  await expect(main.locator('.hero')).toHaveText('-£42.00');
  await expect(rowOf(page, 'Gas')).toContainText('Our family paid from Home account');
  // Several at once, which only wide screens offer. The group pays these too.
  await open(page, 'home');
  if (await page.getByRole('button', { name: 'Add several' }).isVisible()) {
    await page.getByRole('button', { name: 'Add several' }).click();
    await d.getByLabel(/^Account/).selectOption({ label: 'Home account (GBP)' });
    await expect(d).toContainText('Everyone in Our family sees these.');
    await d.getByLabel('Description 1').fill('Bread');
    await d.getByLabel('Amount 1').fill('3');
    await d.getByRole('button', { name: 'Add 1' }).click();
    await expect(d).toBeHidden();
    await open(page, 'accounts/j1');
    await expect(main.locator('.hero')).toHaveText('-£45.00');
    await expect(rowOf(page, 'Bread')).toContainText('Our family paid from Home account');
  }
  // The accounts of a group keep it from being deleted, also without any bill.
  await open(page, 'shared/fam');
  await expect(page.getByRole('button', { name: 'Delete', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Archive', exact: true })).toBeVisible();
});
test('joint repeats: rent of the group, with my part of it, due ones, and it stops for everyone', async ({ page }) => {
  await start(page);
  await addAccount(page, 'Bank', '1000');
  await addGroup(page, 'Our family', ['Ravi'], 'Joint group');
  await saveGroup(page, 'Our family');
  const main = page.locator('main'),
    d = dlg(page),
    card = main.locator('.card').filter({ has: page.getByRole('heading', { name: 'Repeating payments' }) }),
    all = main.locator('.card', { hasText: 'All repeating transactions' }),
    costs = main.locator('.card', { hasText: 'What repeating payments cost' }).locator('.hero'),
    line = (n: string) => card.getByRole('listitem').filter({ hasText: n }),
    eyes = (n: string) => page.getByRole('group', { name: 'Whose spending' }).getByRole('button', { name: n }),
    done = async () => {
      await expect(d).toBeHidden();
      await page.waitForFunction(() => !history.state?.dialog); /* as in saveTx */
    },
    family = async () => {
      await open(page, 'shared');
      await main.getByRole('button', { name: /^Our family/ }).click();
      await expect(page.getByRole('heading', { name: 'Our family', level: 1 })).toBeVisible();
    };
  await page.getByRole('button', { name: 'Add joint account' }).click();
  await d.getByLabel('Name').fill('Home account');
  await d.getByLabel('Balance when you start').fill('500');
  await d.getByRole('button', { name: 'Add account' }).click();
  await done();
  await family();
  await expect(card).toContainText('ExFin adds each payment once');

  // Rent, each month from today. The form begins with the group’s account.
  await page.getByRole('button', { name: 'Add repeating payment' }).click();
  await expect(d.getByLabel('From account').locator('option:checked')).toHaveText('Home account (GBP)');
  await expect(d.getByLabel('Repeat')).toHaveValue('month');
  await expect(d).toContainText('Everyone in Our family sees it, and can change or stop it. Whoever opens ExFin first');
  await d.getByLabel('Amount', { exact: true }).fill('300');
  await d.getByLabel('Description').fill('Rent');
  await readable(page);
  await saveTx(page);
  await expect(card).toContainText('£300.00 a month on average.');
  await expect(line('Rent')).toContainText('added automatically');
  await expect(line('Rent')).not.toContainText('Our family');
  await readable(page);

  // One that is asked about. Its first day was eight days ago, so the second one waits.
  await page.getByRole('button', { name: 'Add repeating payment' }).click();
  await d.getByLabel('Amount', { exact: true }).fill('20');
  await d.getByLabel('Description').fill('Cleaning');
  await setDate(page, d.getByLabel(/^Date/), daysAgo(8));
  await d.getByLabel('Repeat').selectOption('week');
  await d.getByLabel('Add automatically on the due date').uncheck();
  await expect(d).not.toContainText('Whoever opens ExFin first');
  await saveTx(page);
  await expect(card.getByRole('heading', { name: 'Due now' })).toBeVisible();
  await readable(page);
  await card.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(card.getByRole('heading', { name: 'Due now' })).toHaveCount(0);
  await expect(main.getByRole('button', { name: /^Cleaning/ })).toHaveCount(2);
  // Someone from outside is in it: then it is mine alone, and not on the page of the group.
  await page.getByRole('button', { name: 'Add repeating payment' }).click();
  await d.getByLabel('Amount', { exact: true }).fill('30');
  await d.getByLabel('Description').fill('Garage');
  await d.getByLabel('Add a person').fill('Meera');
  await d.getByLabel('Add a person').press('Enter');
  await expect(d).toContainText('Someone from outside Our family is in it, so it is yours.');
  await saveTx(page);
  await expect(line('Rent')).toBeVisible();
  await expect(line('Garage')).toHaveCount(0);
  // And one that has nothing to do with the group.
  const own = await newTx(page);
  await own.getByLabel('Amount', { exact: true }).fill('10');
  await own.getByLabel('Description').fill('Gym');
  await own.getByLabel('Repeat').selectOption('month');
  await expect(own).not.toContainText('sees it, and can change');
  await saveTx(page);

  // Nothing is added twice.
  await page.reload();
  await page.waitForTimeout(500);
  await open(page, 'accounts');
  await expect(main.getByRole('button', { name: /^Home account/ })).toContainText('£130.00'); // 500 - 300 - 2 × 20 - 30
  await open(page, 'home');
  await expect(
    main.locator('.card', { hasText: 'Coming up' }).getByRole('listitem').filter({ hasText: 'Cleaning' }),
  ).toContainText('Our family');
  await open(page, 'recurring');
  await expect(all.getByRole('listitem').filter({ hasText: 'Rent' })).toContainText('Our family. Every month');
  await expect(all.getByRole('listitem').filter({ hasText: 'Garage' })).not.toContainText('Our family.');
  await eyes('Whole group').click();
  await expect(all).toContainText('Rent');
  await expect(all).not.toContainText('Gym');
  await eyes('Without group').click();
  await expect(all).toContainText('Gym');
  await expect(all).not.toContainText('Rent');
  await expect(costs).toHaveText('£10.00');
  await readable(page);
  await eyes('All mine').click();

  // A higher rent, and then none any more. What was paid stays.
  await family();
  await line('Rent').getByRole('button', { name: 'Edit' }).click();
  await d.getByLabel('Amount', { exact: true }).fill('320');
  await d.getByRole('button', { name: 'Save changes' }).click();
  await done();
  await expect(line('Rent')).toContainText('£320.00');
  for (const n of ['Rent', 'Cleaning']) {
    await line(n).getByRole('button', { name: 'Stop' }).click();
    await expect(d).toContainText('It stops for everyone in Our family. Transactions already added stay.');
    await d.getByRole('button', { name: 'Stop repeating' }).click();
    await done();
    await expect(line(n)).toHaveCount(0);
  }
  await expect(card).toContainText('ExFin adds each payment once');
  await expect(main.getByRole('button', { name: /^Rent/ })).toHaveCount(1);
});
test('joint repeats: asks for my account, and an account that goes takes its income along', async ({ page }) => {
  const once = { currency: 'GBP', tags: [], status: 'pending' },
    fam = 'fam',
    doc: any = sample(0);
  doc.tables.people = [{ id: 'r', name: 'Ravi' }];
  doc.tables.groups = [{ id: fam, name: 'Our family', memberIds: ['r'], joint: {} }];
  doc.tables.accounts.push({
    id: 'j1',
    name: 'Home account',
    type: 'checking',
    currency: 'GBP',
    order: 9,
    openingBalance: 0,
    groupId: fam,
  });
  doc.tables.recurring = [
    {
      id: 'net',
      freq: 'month',
      startDate: daysAgo(-5),
      autoAdd: true,
      template: {
        ...once,
        type: 'shared',
        amount: 2000,
        description: 'Broadband',
        check: 'account',
        shared: { payers: { me: 2000 }, shares: { [fam]: 2000 }, mode: 'equal', groupId: fam },
      },
    },
    {
      id: 'interest',
      freq: 'month',
      startDate: daysAgo(-6),
      autoAdd: true,
      template: {
        ...once,
        type: 'income',
        amount: 300,
        description: 'Interest',
        accountId: 'j1',
        shared: { payers: { [fam]: 300 }, shares: { [fam]: 300 }, mode: 'equal', groupId: fam },
      },
    },
  ];
  await start(page);
  await restore(page, doc);
  const main = page.locator('main'),
    d = dlg(page),
    line = (n: string) => main.getByRole('listitem').filter({ hasText: n }).filter({ hasText: 'Stop' });
  await open(page, 'shared/fam');
  await expect(line('Broadband')).toContainText('You pay it. Press Edit to choose your account.');
  await readable(page);
  await line('Broadband').getByRole('button', { name: 'Edit' }).click();
  await d.getByLabel('From account').selectOption({ index: 1 });
  await d.getByRole('button', { name: 'Save changes' }).click();
  await expect(d).toBeHidden();
  await page.waitForFunction(() => !history.state?.dialog); /* as in saveTx */
  await expect(line('Broadband')).not.toContainText('You pay it.');
  await expect(line('Interest')).toBeVisible();
  // Without its account, an income of the group has nowhere to go.
  await open(page, 'accounts/j1');
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await d.getByRole('button', { name: /^Delete/ }).click();
  await expect(d).toBeHidden();
  await page.waitForFunction(() => !history.state?.dialog); /* as in saveTx */
  await open(page, 'shared/fam');
  await expect(line('Broadband')).toBeVisible();
  await expect(line('Interest')).toHaveCount(0);
});
test('joint investments: what the group holds, its gain, and my part of it', async ({ page }) => {
  await start(page);
  await addAccount(page, 'Bank', '1000');
  await addGroup(page, 'Our family', ['Ravi'], 'Joint group');
  await saveGroup(page, 'Our family');
  const main = page.locator('main'),
    d = dlg(page),
    card = main.locator('.card').filter({ has: page.getByRole('heading', { name: 'Investments', exact: true }) }),
    line = (n: string) => card.getByRole('listitem').filter({ hasText: n }),
    eyes = (n: string) => page.getByRole('group', { name: 'Whose investments' }).getByRole('button', { name: n }),
    done = async () => {
      await expect(d).toBeHidden();
      await page.waitForFunction(() => !history.state?.dialog); /* as in saveTx */
    },
    family = async () => {
      await open(page, 'shared');
      await main.getByRole('button', { name: /^Our family/ }).click();
      await expect(page.getByRole('heading', { name: 'Our family', level: 1 })).toBeVisible();
    };
  await expect(card).toContainText('that Our family owns together');
  await readable(page);
  await card.getByRole('button', { name: 'Add investment account' }).click();
  await expect(d.getByLabel('Type').locator('option:checked')).toHaveText('Investment');
  await expect(d.getByLabel('Belongs to').locator('option:checked')).toHaveText('Our family');
  await d.getByLabel('Name').fill('Family demat');
  await d.getByRole('button', { name: 'Add account' }).click();
  await done();
  await family();
  await card.getByRole('button', { name: 'Add holding' }).click();
  await expect(d.getByLabel(/^Account/).locator('option:checked')).toHaveText('Family demat (GBP)');
  await expect(d).toContainText('Everyone in Our family sees this holding, what was paid for it and its price.');
  await d.getByLabel('Name or symbol').fill('World fund');
  await d.getByLabel('Kind').selectOption({ label: 'Fund or ETF' });
  await d.getByLabel('Quantity').fill('10');
  await d.getByLabel(/Price now/).fill('60');
  await d.getByLabel(/Total paid/).fill('400');
  await readable(page);
  await d.getByRole('button', { name: 'Add holding' }).click();
  await done();
  await expect(card.locator('.hero')).toHaveText('£600.00');
  await expect(card).toContainText('+£200.00 (50.0%) since purchase');
  await expect(card).toContainText('Your part is £300.00.');
  await card.getByRole('button', { name: 'Update prices' }).click();
  await d.getByLabel('World fund (GBP)').fill('70');
  await d.getByRole('button', { name: 'Save prices' }).click();
  await done();
  await expect(line('World fund')).toContainText('£700.00');
  await readable(page);

  // Beside one of my own: all mine, without the group, and the whole group.
  await addAccount(page, 'ISA', '', { type: 'Investment' });
  await rowOf(page, 'ISA').click();
  await main.getByRole('button', { name: 'Add holding' }).click();
  await expect(d.getByLabel(/^Account/).locator('option:checked')).toHaveText('ISA (GBP)');
  await d.getByLabel('Name or symbol').fill('Gold');
  await d.getByLabel('Quantity').fill('1');
  await d.getByLabel(/Price now/).fill('50');
  await d.getByRole('button', { name: 'Add holding' }).click();
  await done();
  await expect(main.locator('.hero')).toHaveText('£50.00');
  await open(page, 'investments');
  const total = main.locator('.hero').first();
  await expect(total).toHaveText('£400.00');
  await expect(main).toContainText(
    'A joint account. Your part of the £700.00 in it is £350.00, and that counts above.',
  );
  await readable(page);
  await eyes('Without group').click();
  await expect(total).toHaveText('£50.00');
  await expect(main).not.toContainText('World fund');
  await eyes('Whole group').click();
  await expect(main).toContainText('What the group holds');
  await expect(total).toHaveText('£700.00');
  await expect(main).not.toContainText('Gold');
  await expect(main).not.toContainText('The mix you aim for');
  await readable(page);
  await eyes('All mine').click();
  await open(page, 'home');
  await expect(main).toContainText('£1,400.00'); // 1,000 + half of 700 + 50

  // The group buys more, and gets a dividend. A target counts what it buys.
  await open(page, 'accounts');
  await rowOf(page, 'Family demat').click();
  await expect(page.getByRole('button', { name: 'Delete', exact: true })).toHaveCount(0); // something is in it
  await page.getByRole('button', { name: 'Add payment' }).click();
  await d.getByRole('button', { name: 'Investment', exact: true }).click();
  await expect(d).toContainText('Update the holding on the page of Our family.');
  await expect(d).toContainText('Everyone in Our family sees this. The group buys it, and your part counts as yours.');
  await d.getByLabel('Amount', { exact: true }).fill('70');
  await d.getByLabel('Description').fill('More of it');
  await saveTx(page);
  await page.getByRole('button', { name: 'Add payment' }).click();
  await d.getByRole('button', { name: 'Investment', exact: true }).click();
  await d.getByLabel(/^Action/).selectOption('dividend');
  await expect(d).toContainText('It is an income of the group');
  await d.getByLabel('Amount', { exact: true }).fill('6');
  await d.getByLabel('Description').fill('Paid out');
  await saveTx(page);
  await expect(main.locator('.hero')).toHaveText('£700.00'); // it is worth what it holds
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(d).toContainText('Fixed, because the account has holdings.');
  await expect(d.getByLabel(/^Type/)).toBeDisabled();
  await page.keyboard.press('Escape');
  await done();
  await family();
  await expect(main.getByRole('button', { name: /^More of it/ })).toContainText('£70.00');
  await expect(main.getByRole('button', { name: /^Paid out/ })).toContainText('+£6.00');
  await expect(main).toContainText('£0.00spent by the group.');
  await main.getByRole('button', { name: 'Add target' }).click();
  await d.getByRole('button', { name: 'Invest', exact: true }).click();
  await expect(d).toContainText('What the group puts into its investment accounts or buys');
  await d.getByLabel(/^Amount/).fill('100');
  await d.getByRole('button', { name: 'Add target' }).click();
  await done();
  await expect(main.locator('button.budget')).toContainText('£70.00 of £100.00 per month');
  await readable(page);

  // Deleted, and brought back.
  await line('World fund').getByRole('button').click();
  await d.getByRole('button', { name: 'Delete' }).click();
  await done();
  await expect(line('World fund')).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(line('World fund')).toContainText('£700.00');
});
test('joint investments: an account of mine with holdings becomes a joint one, and one moves back', async ({
  page,
}) => {
  await start(page);
  await addAccount(page, 'Broker', '', { type: 'Investment' });
  const main = page.locator('main'),
    d = dlg(page),
    done = async () => {
      await expect(d).toBeHidden();
      await page.waitForFunction(() => !history.state?.dialog); /* as in saveTx */
    },
    held = main.locator('.card').filter({ has: page.getByRole('heading', { name: 'Holdings' }) });
  await rowOf(page, 'Broker').click();
  for (const [n, price] of [
    ['Fund', '30'],
    ['Gold', '50'],
  ]) {
    await held.getByRole('button', { name: 'Add holding' }).click();
    await d.getByLabel('Name or symbol').fill(n);
    await d.getByLabel('Quantity').fill('2');
    await d.getByLabel(/Price now/).fill(price);
    await d.getByRole('button', { name: 'Add holding' }).click();
    await done();
  }
  await expect(main.locator('.hero')).toHaveText('£160.00');
  await addGroup(page, 'Our family', ['Ravi'], 'Joint group');
  await saveGroup(page, 'Our family');
  await open(page, 'accounts');
  await rowOf(page, 'Broker').click();
  await page.getByRole('button', { name: 'Make it a joint account' }).click();
  await expect(d).toContainText('and its 2 holdings, worth £160.00, move there');
  await expect(d).toContainText('sees what it holds, what was paid for that, and all that goes through it.');
  await readable(page);
  await d.getByRole('button', { name: 'Make it a joint account' }).click();
  await expect(main).toContainText('Investment balance of Our family');
  await expect(main.locator('.hero')).toHaveText('£160.00');
  await expect(held).toContainText('Gold');
  await open(page, 'accounts');
  await expect(main).toContainText('Your part of them is £80.00');
  // The gold is mine after all.
  await addAccount(page, 'My broker', '', { type: 'Investment' });
  await rowOf(page, 'Broker').click();
  await held.getByRole('button', { name: /^Gold/ }).click();
  await d.getByLabel(/^Account/).selectOption({ label: 'My broker (GBP)' });
  await expect(d).toContainText('It is then yours alone. Our family no longer has it.');
  await d.getByRole('button', { name: 'Save holding' }).click();
  await done();
  await expect(held).not.toContainText('Gold');
  await expect(main.locator('.hero')).toHaveText('£60.00');
  await open(page, 'investments');
  await expect(main.locator('.hero').first()).toHaveText('£130.00'); // half of 60, and 100
});
test('joint activity: a family takes part as one, pays, shares and settles', async ({ page }) => {
  await start(page);
  await addAccount(page, 'Bank', '1000');
  await addGroup(page, 'Our family', ['Ravi'], 'Joint group');
  await saveGroup(page, 'Our family');
  const main = page.locator('main'),
    d = dlg(page),
    card = (name: string) => main.locator('.card').filter({ has: page.getByRole('heading', { name, exact: true }) }),
    line = (name: string, text: string | RegExp) => card(name).getByRole('listitem').filter({ hasText: text }),
    group = async (name: string) => {
      await open(page, 'shared');
      await main.getByRole('button', { name: new RegExp(`^${name}`) }).click();
      await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
    },
    done = async () => {
      await expect(d).toBeHidden();
      await page.waitForFunction(() => !history.state?.dialog); /* as in saveTx */
    };
  await open(page, 'shared');
  await main.getByRole('button', { name: 'Add activity' }).click();
  await d.getByLabel('Activity name').fill('Goa');
  await d.getByLabel('Budget for all of you (optional)').fill('500');
  await person(page, 'Meera');
  await expect(d).toContainText('A joint group takes part as one: it pays, shares and settles like one person.');
  await d.getByRole('button', { name: 'Our family', exact: true }).click();
  await expect(d).toContainText('Our family counts as one: You, Ravi.');
  await expect(d.getByRole('button', { name: 'Remove Our family' })).toBeVisible();
  await expect(d.getByRole('button', { name: 'Remove Ravi' })).toHaveCount(0);
  await expect(d).toContainText('The others in this activity see the name of your group and who is in it.');
  await readable(page);
  await d.getByRole('button', { name: 'Add activity' }).click();
  await done();
  await expect(line('Who takes part', 'Our family')).toContainText('You, Ravi');
  await expect(card('Who takes part').getByRole('listitem')).toHaveCount(2);

  // I pay a dinner for all from my own bank. For Meera, my family has paid it.
  await main.getByRole('button', { name: 'Add bill' }).click();
  await expect(d.getByLabel('Group').locator('option:checked')).toHaveText('Goa');
  await expect(d.getByRole('button', { name: 'Remove Our family' })).toBeVisible();
  await expect(d.getByRole('button', { name: 'Remove You' })).toHaveCount(0);
  await d.getByLabel('Amount', { exact: true }).fill('90');
  await d.getByLabel('Description').fill('Dinner');
  await expect(d).toContainText('Your part: £22.50');
  await readable(page);
  await saveTx(page);
  await expect(card('Who pays whom').getByRole('listitem')).toHaveText([/^Meera pays Our family.*£45\.00/]);
  await expect(line('Balances', 'Our family')).toContainText('gets back £45.00');
  await expect(line('Balances', 'Our family')).toContainText('You, Ravi');
  await expect(card('Activity')).toContainText('£90.00');
  await readable(page);
  await open(page, 'shared');
  await expect(main.getByRole('button', { name: /^Goa/ })).toContainText('3 people');
  await expect(main.getByRole('button', { name: /^Goa/ })).toContainText('Our family is owed £45.00');

  // The page of the family has both: what it owes me, and what Meera owes it.
  await group('Our family');
  await expect(card('Who pays whom').getByRole('listitem')).toHaveText([
    /^Our family pays you.*£90\.00/,
    /^Meera pays Our family.*Goa.*£45\.00/,
  ]);
  await expect(line('Activities', 'Goa')).toContainText('£45.00');
  await expect(card('Bills and payments')).toContainText('Dinner');
  await readable(page);
  await open(page, 'people');
  await expect(main.getByRole('button', { name: /^Our family/ })).toContainText('owes you £90.00');
  await expect(main.getByRole('button', { name: /^Meera/ })).not.toContainText('£');

  // Meera pays the family. That belongs to the activity, and settles it for both.
  await group('Our family');
  await line('Who pays whom', 'Goa').getByRole('button', { name: 'Settle' }).click();
  await expect(d.getByLabel('Group').locator('option:checked')).toHaveText('Goa');
  await saveTx(page, true);
  await expect(card('Who pays whom').getByRole('listitem')).toHaveCount(1);
  await group('Goa');
  await expect(card('Who pays whom')).toContainText('Everyone is settled up.');

  // By the number of people: the family then has two of three parts.
  await main.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(d).toContainText('It is in bills of this activity, so it stays.');
  await d.getByLabel('Split by the number of people').check();
  await expect(d).toContainText('Of a new bill, Our family gets 2, Meera gets 1 of 3 shares.');
  await readable(page);
  await d.getByRole('button', { name: 'Save activity' }).click();
  await done();
  await main.getByRole('button', { name: 'Add bill' }).click();
  await d.getByLabel('Amount', { exact: true }).fill('60');
  await d.getByLabel('Description').fill('Boat');
  await d.getByRole('button', { name: 'Meera paid', exact: true }).click();
  await expect(d.getByLabel('Our family shares')).toHaveValue('2');
  await saveTx(page);
  await expect(card('Who pays whom').getByRole('listitem')).toHaveText([/^Our family pays Meera.*£40\.00/]);

  // Someone new in the family is in the activity, too.
  await group('Our family');
  await main.getByRole('button', { name: 'Edit', exact: true }).click();
  await person(page, 'Zoe');
  await saveGroup(page, 'Our family');
  await group('Goa');
  await expect(line('Who takes part', 'Our family')).toContainText('You, Ravi, Zoe');
  await open(page, 'shared');
  await expect(main.getByRole('button', { name: /^Goa/ })).toContainText('4 people');
});
test('joint activity: a family joins one that is there, pays from its own account, and comes along to the next', async ({
  page,
}) => {
  // Phones would open their share sheet, which a test can't press.
  await page.addInitScript(() => Object.defineProperty(navigator, 'canShare', { value: () => false }));
  await start(page);
  await addAccount(page, 'Bank', '1000');
  await open(page, 'shared');
  const main = page.locator('main'),
    d = dlg(page),
    card = (name: string) => main.locator('.card').filter({ has: page.getByRole('heading', { name, exact: true }) }),
    done = async () => {
      await expect(d).toBeHidden();
      await page.waitForFunction(() => !history.state?.dialog); /* as in saveTx */
    };
  await main.getByRole('button', { name: 'Add activity' }).click();
  await d.getByLabel('Activity name').fill('Goa');
  await person(page, 'Meera');
  await person(page, 'Ravi');
  await d.getByRole('button', { name: 'Add activity' }).click();
  await done();
  // Without a joint group there is nothing to take part as.
  await expect(card('Who pays whom')).toBeVisible();
  await expect(card('Who takes part')).toHaveCount(0);
  await main.getByRole('button', { name: 'Add bill' }).click();
  await d.getByLabel('Amount', { exact: true }).fill('30');
  await d.getByLabel('Description').fill('Taxi');
  await d.getByRole('button', { name: 'Meera paid', exact: true }).click();
  await saveTx(page);
  await expect(card('Who pays whom').getByRole('listitem')).toHaveCount(2);
  for (const who of ['You pay', 'Ravi pays']) await expect(card('Who pays whom')).toContainText(`${who} Meera£10.00`);

  await addGroup(page, 'Our family', ['Ravi'], 'Joint group');
  await saveGroup(page, 'Our family');
  await open(page, 'accounts?new=1');
  await d.getByLabel('Name').fill('Joint account');
  await d.getByLabel('Belongs to').selectOption({ label: 'Our family' });
  await d.getByLabel(/Balance when you start/).fill('500');
  await d.getByRole('button', { name: 'Add account' }).click();
  await done();
  await open(page, 'shared');
  await main.getByRole('button', { name: /^Goa/ }).click();
  await expect(card('Who takes part')).toContainText('Is a joint group of yours in it?');
  await readable(page);
  await card('Who takes part').getByRole('button', { name: 'Take part as Our family' }).click();
  await expect(d).toContainText('Our family counts as one: You, Ravi.');
  await d.getByRole('button', { name: 'Save activity' }).click();
  await done();
  await expect(card('Who takes part')).not.toContainText('Is a joint group of yours in it?');
  // The earlier bill stays divided by name, and the two owe Meera together now.
  await expect(card('Who pays whom').getByRole('listitem')).toHaveText([/^Our family pays Meera.*£20\.00/]);

  // The joint account pays. The bill stays in the activity.
  await main.getByRole('button', { name: 'Add bill' }).click();
  await d.getByLabel('Amount', { exact: true }).fill('60');
  await d.getByLabel('Description').fill('Hotel');
  await d.getByLabel('From account').selectOption({ label: 'Joint account (GBP)' });
  await expect(d.getByLabel('Group').locator('option:checked')).toHaveText('Goa');
  await saveTx(page);
  await expect(card('Who pays whom').getByRole('listitem')).toHaveText([/^Meera pays Our family.*£10\.00/]);
  await open(page, 'accounts');
  await expect(rowOf(page, 'Joint account')).toContainText('£440.00');

  // The next activity gets everyone from this one, the family as one.
  await open(page, 'shared');
  await main.getByRole('button', { name: 'Add activity' }).click();
  await d.getByLabel('Activity name').fill('Delhi');
  await d.getByLabel('Add a person or a whole group').fill('goa');
  await expect(d.getByRole('button', { name: 'Everyone in Goa' })).toContainText('Meera, Ravi');
  await d.getByRole('button', { name: 'Everyone in Goa' }).click();
  await expect(d).toContainText('Our family counts as one: You, Ravi.');
  // It can also go again, and I stay in it by myself.
  await d.getByRole('button', { name: 'Remove Our family' }).click();
  await expect(d).not.toContainText('counts as one:');
  await expect(d.getByText('You', { exact: true })).toBeVisible();
  await expect(d.getByRole('button', { name: 'Remove Ravi' })).toHaveCount(0);
  await d.getByRole('button', { name: 'Our family', exact: true }).click();
  await d.getByRole('button', { name: 'Add activity' }).click();
  await done();
  await expect(card('Who takes part').getByRole('listitem')).toHaveText([/^Our family/, /^Meera/]);
  // A copy for others names the family once, and not who is in it.
  await open(page, 'shared');
  await main.getByRole('button', { name: /^Goa/ }).click();
  const f = await download(page, page.getByRole('button', { name: 'As web page' }));
  expect(readFileSync(f.path, 'utf8')).toContain('Meera pays Our family');
});
