import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import {
  addAccount,
  daysAgo,
  dlg,
  download,
  expect,
  newTx,
  open,
  person,
  restore,
  sample,
  saveTx,
  setDate,
  start,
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
  const corner = crop.getByRole('button', { name: /^Bottom right corner/ }),
    box = (await crop.locator('.crop').boundingBox())!;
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
