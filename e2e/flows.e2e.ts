import { readFileSync } from 'node:fs';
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
test('changing account keeps the typed amount, whatever the currency', async ({ page }) => {
  await start(page);
  await addAccount(page, 'Yen', '100000', { currency: 'JPY' });
  await addAccount(page, 'Bank', '5000');
  const d = await newTx(page);
  await d.getByLabel('From account').selectOption({ label: 'Yen (JPY)' });
  await d.getByLabel('Amount').fill('1000');
  await d.getByLabel('From account').selectOption({ label: 'Bank (GBP)' });
  await expect(d.getByLabel('Amount')).toHaveValue(/^1000(\.00)?$/);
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
    await open(page, 'shared');
    await expect(page.getByRole('button', { name: /^Ana/ })).toContainText((ana / 100).toFixed(2));
    await expect(page.getByRole('button', { name: /^Bo/ })).toContainText((bo / 100).toFixed(2));
  }
  await open(page, 'transactions');
  for (const [mode] of cases) {
    await page.getByRole('button', { name: new RegExp('^' + mode) }).click();
    await expect(dlg(page).getByRole('button', { name: mode, exact: true })).toHaveAttribute('aria-pressed', 'true');
    await saveTx(page);
  }
  await open(page, 'shared');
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
  await d.getByLabel('You paid').fill('60');
  await d.getByRole('button', { name: 'Add transaction' }).click();
  await expect(d.getByRole('alert')).toContainText('must add up');
  await d.getByLabel('Ana paid', { exact: true }).and(d.locator('input')).fill('30');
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
  await open(page, 'shared');
  await expect(page.getByRole('button', { name: /^Bo/ })).toContainText('you owe £10.00');
  await page.getByRole('button', { name: /^Trip/ }).click();
  await page.getByRole('button', { name: 'Archive' }).click();
  await open(page, 'shared');
  await expect(page.getByRole('button', { name: /^Bo/ })).toContainText('£10.00');
  await expect(page.getByText('Archived')).toBeVisible();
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
  await d.getByRole('button', { name: 'Add transaction' }).click();
  await expect(d.getByRole('alert')).toContainText('must add up');
  await d.getByLabel('Tag 2 amount').fill('10');
  await d.getByLabel('Repeat').selectOption('month');
  await d.getByRole('button', { name: 'More details' }).click();
  await d.getByLabel('Receipt').setInputFiles({ name: 'r.png', mimeType: 'image/png', buffer: Buffer.from('png') });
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
  await d.getByLabel('Date').fill(daysAgo(21));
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
test('filters, search and bulk delete', async ({ page }) => {
  await start(page);
  await restore(page, sample());
  await open(page, 'transactions');
  await page.getByPlaceholder(/Search/).fill('Dinner');
  await expect(page.locator('.tx')).toHaveCount(1);
  await page.getByPlaceholder(/Search/).fill('zzz');
  await expect(page.locator('.tx')).toHaveCount(0);
  await page.getByPlaceholder(/Search/).fill('Shop 1');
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
