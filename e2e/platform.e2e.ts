import type { Locator, Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { DESIGNS } from '../src/lib/designs';
import {
  addAccount,
  backupFile,
  daysAgo,
  dlg,
  download,
  expect,
  getWords,
  newTx,
  oldVersion,
  open,
  PAGES,
  restore,
  sample,
  saveTx,
  person,
  start,
  test,
  setDate,
  still,
} from './helpers';
import { readFileSync as readSource } from 'node:fs';
import { findPlaces, PLACES, type MenuPage, type Need } from '../src/lib/places';

const MENU_PAGES = [
  ...readSource('src/App.tsx', 'utf8')
    .match(/const NAV[^=]*= \[([\s\S]*?)\n\];/)![1]
    .matchAll(/\['([^']+)', '([^']+)', '([^']+)'\]/g),
].map(m => m.slice(1) as MenuPage);

/** Phones widen the page itself to fit wide content, so compare with the real screen. */
const overflow = async (page: Page) =>
  Math.max(await page.evaluate(() => Math.max(document.documentElement.scrollWidth, innerWidth))) -
  (page.viewportSize()?.width ?? (await page.evaluate(() => screen.width)));
for (const scheme of ['light', 'dark'] as const)
  test(`every page: accessible, no sideways scroll (${scheme})`, async ({ page }) => {
    // A phone needs about three times as long as a computer to examine all pages.
    test.setTimeout(test.info().project.name === 'android-device' ? 360_000 : 180_000);
    await page.emulateMedia({ colorScheme: scheme });
    await start(page);
    await restore(page, sample());
    await expect(page.locator('.toast')).toHaveCount(0, { timeout: 12000 });
    const bad: string[] = [];
    const check = async (name: string) => {
      const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
      for (const v of r.violations)
        bad.push(
          `${name}: ${v.id} (${v.nodes.length}) ${v.nodes[0].html.slice(0, 130)} | ${v.nodes[0].any[0]?.message ?? ''}`,
        );
      const x = await overflow(page);
      if (x > 0) bad.push(`${name}: scrolls sideways by ${x}`);
    };
    for (const p of PAGES) {
      await open(page, p);
      await page.waitForTimeout(150);
      await check(p);
    }
    for (const t of ['Expense', 'Transfer', 'Shared bill', 'Loan']) {
      await open(page, 'home');
      await newTx(page, t);
      await page.waitForTimeout(250);
      await check('form ' + t);
      await page.keyboard.press('Escape');
      await expect(dlg(page)).toBeHidden();
    }
    expect(bad).toEqual([]);
  });
test('very long names and huge amounts stay inside the screen', async ({ page }) => {
  await start(page);
  await restore(page, sample(40, true));
  const bad: string[] = [];
  for (const p of PAGES) {
    await open(page, p);
    await page.waitForTimeout(120);
    const x = await overflow(page);
    if (x > 0) bad.push(`${p} ${x}`);
  }
  expect(bad).toEqual([]);
});
test('small phone (320px)', async ({ page }) => {
  test.skip(
    test.info().project.name === 'android-device',
    'A device has its own screen size. Use `adb shell wm density 540` to try 320px there.',
  );
  await page.setViewportSize({ width: 320, height: 568 });
  await start(page);
  await restore(page, sample());
  const bad: string[] = [];
  for (const p of PAGES) {
    await open(page, p);
    await page.waitForTimeout(120);
    const x = await overflow(page);
    if (x > 0) bad.push(`${p} ${x}`);
  }
  expect(bad).toEqual([]);
  await open(page, 'home');
  const d = await newTx(page, 'Shared bill');
  const b = (await d.getByRole('button', { name: 'Add transaction' }).boundingBox())!;
  expect(b.y + b.height).toBeLessThanOrEqual(568);
});
test('touch targets are big enough', async ({ page, isMobile }) => {
  test.skip(!isMobile);
  await start(page);
  await restore(page, sample());
  const bad = new Set<string>();
  for (const p of PAGES) {
    await open(page, p);
    await page.waitForTimeout(120);
    for (const s of await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('button,a[href],select,input:not(.sr)')]
        .filter(e => {
          const r = e.getBoundingClientRect();
          return r.width && (r.height < 24 || r.width < 24) && !e.closest('label') && !e.matches('.skip');
        })
        .map(e => e.outerHTML.slice(0, 90)),
    ))
      bad.add(p + ' ' + s);
  }
  expect([...bad]).toEqual([]);
});
test('works offline after the first visit and keeps data', async ({ page, context }) => {
  await start(page);
  await addAccount(page, 'Bank', '42');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForTimeout(1500);
  await expect(page.getByText('A new version of ExFin is ready.')).toHaveCount(0);
  await context.setOffline(true);
  await page.reload();
  await open(page, 'accounts');
  await expect(page.locator('main')).toContainText('£42.00');
  await addAccount(page, 'Cash', '8');
  await page.reload();
  await open(page, 'accounts');
  await expect(page.locator('main')).toContainText('£50.00');
});
test('offline: files that the browser has thrown away are fetched again', async ({ page, context }) => {
  // Without storage to spare, a browser may empty the cache of the offline worker. The entries stay.
  const files = (empty = false) =>
    page.evaluate(async empty => {
      let n = 0;
      for (const k of (await caches.keys()).filter(k => k.startsWith('exfin-'))) {
        const c = await caches.open(k),
          all = await c.keys();
        n += all.length;
        if (empty) for (const r of all) await c.delete(r);
      }
      return n;
    }, empty);
  await start(page);
  await addAccount(page, 'Bank', '42');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(() => files(), { timeout: 15_000 }).toBeGreaterThan(10);
  await page.waitForTimeout(1500);
  const all = await files(true);
  expect(await files()).toBe(0);
  await page.reload();
  await expect(page.locator('main')).toContainText('£42.00');
  await expect.poll(() => files(), { timeout: 15_000 }).toBe(all);
  await context.setOffline(true);
  await page.reload();
  await open(page, 'accounts');
  await expect(page.locator('main')).toContainText('£42.00');
});
test('installable', async ({ page, request }) => {
  await page.goto('/');
  const m = await (await request.get('/manifest.webmanifest')).json();
  expect(m.display).toBe('standalone');
  // Android would paint the strip under an installed app in it, day and night. Without it, that strip is light or dark
  // as the phone is. The files for a fixed choice name one: see the next test.
  expect(m.theme_color).toBeUndefined();
  for (const i of m.icons) {
    const r = await request.get('/' + i.src);
    expect([r.ok(), r.headers()['content-type'], (await r.body()).length > 500]).toEqual([true, i.type, true]);
  }
  test.skip(!!process.env.E2E_WEBKIT && test.info().project.name === 'iphone-webkit');
  const c = await page.context().newCDPSession(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  const r = (await c.send('Page.getInstallabilityErrors' as any)) as any;
  expect(r.installabilityErrors.filter((e: any) => e.errorId !== 'in-incognito')).toEqual([]);
});
/** As if ExFin was opened from the Home screen of an Android phone. */
const installed = (page: Page) =>
  page.addInitScript(() => {
    const real = window.matchMedia.bind(window);
    window.matchMedia = q =>
      q === '(display-mode: standalone)' ? ({ matches: true, addEventListener() {} } as any) : real(q);
  });
const installFile = (page: Page) => page.locator('link[rel="manifest"]').getAttribute('href');
for (const colours of ['The design’s own', 'Plum'])
  test(`the strip below the installed app has exactly the colour of the bottom edge, in every design: ${colours}`, async ({
    page,
    request,
  }) => {
    test.skip(
      test.info().project.name !== 'android',
      'The strip is a thing of Android; one screen of its size is enough.',
    );
    test.setTimeout(90_000); // every design, light and dark
    await installed(page);
    await start(page);
    await open(page, 'look');
    const plain = await (await request.get('/manifest.webmanifest')).json(),
      bare = { theme_color: 0, background_color: 0, related_applications: 0 };
    expect(await installFile(page)).toBe('./manifest.webmanifest');
    for (const theme of ['light', 'dark'] as const) {
      await page.getByLabel('Theme').selectOption(theme);
      await page.getByRole('radio', { name: colours }).click();
      for (const design of DESIGNS) {
        const own = colours !== 'Plum' || !['material', 'glass'].includes(design);
        await page.locator(`label:has(.mini[data-design="${design}"]) input`).click();
        await expect
          .poll(() => installFile(page))
          .toBe(`./manifest-${design}-${theme}${own ? '' : '-other'}.webmanifest`);
        const m = await (await request.get('/' + (await installFile(page))!)).json();
        expect({ ...m, ...bare }).toEqual({ ...plain, ...bare });
        // It names itself, so that ExFin can ask whether the installed app has it.
        expect(m.related_applications).toEqual([{ platform: 'webapp', url: await installFile(page) }]);
        // The lowest row of the screen, as it is seen: every point of it, with whatever lies behind a bar that floats.
        const seen = async () =>
          page.evaluate(
            async png => {
              const i = new Image(),
                c = document.createElement('canvas').getContext('2d')!,
                hex = (d: ArrayLike<number>, at: number) =>
                  '#' + [0, 1, 2].map(n => d[at + n].toString(16).padStart(2, '0')).join('');
              i.src = 'data:image/png;base64,' + png;
              await i.decode();
              [c.canvas.width, c.canvas.height] = [i.width, i.height];
              c.drawImage(i, 0, 0);
              const row = c.getImageData(0, i.height - 1, i.width, 1).data,
                all = new Set<string>();
              for (let k = 0; k < row.length - 4; k += 4) all.add(hex(row, k)); // the last is half a point wide here
              c.fillStyle = getComputedStyle(document.body).backgroundColor;
              c.fillRect(0, 0, 1, 1);
              return { edge: [...all].join(), page: hex(c.getImageData(0, 0, 1, 1).data, 0) };
            },
            (await page.screenshot()).toString('base64'),
          );
        await expect.poll(async () => (await seen()).edge, `${design}, ${theme}, ${colours}`).toBe(m.theme_color);
        // While the app starts, Android shows the background of the page to come.
        if (colours !== 'Plum') expect((await seen()).page, `${design}, ${theme}`).toBe(m.background_color);
        // The bar at the top has a colour of its own, also where the page has a picture behind it.
        await expect(page.locator('meta[name="theme-color"]').first()).not.toHaveAttribute('content', /^rgba/);
      }
    }
  });
test('the strip with Same as device: exact once the phone has stayed light or dark for three days', async ({
  page,
}) => {
  test.skip(test.info().project.name === 'android-device', 'A device has a clock of its own.');
  await page.clock.setSystemTime('2026-12-20T10:00:00');
  await page.emulateMedia({ colorScheme: 'dark' });
  await start(page);
  const on = async (day: string) => {
    // The simulated dark ends a moment early for the page that is left. It would note this computer's own setting.
    await page.evaluate(() => {
      Storage.prototype.setItem = () => {};
    });
    await page.clock.setSystemTime(`${day}T10:00:00`);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Welcome to ExFin' })).toBeVisible();
    return installFile(page);
  };
  expect(await installFile(page)).toBe('./manifest.webmanifest');
  expect(await on('2026-12-20')).toBe('./manifest.webmanifest');
  expect(await on('2026-12-21')).toBe('./manifest.webmanifest');
  expect(await on('2026-12-24')).toBe('./manifest-exfin-dark.webmanifest');
  await page.emulateMedia({ colorScheme: 'light' });
  await expect.poll(() => installFile(page)).toBe('./manifest.webmanifest');
});
const pickDesign = (page: Page, design: string) =>
  page.locator(`label:has(.mini[data-design="${design}"]) input`).click();
test('Appearance tells how far the strip is, and how to have it sooner', async ({ page }) => {
  test.skip(test.info().project.name !== 'android', 'The strip is a thing of Android.');
  await installed(page);
  await page.addInitScript(() => {
    const w = window as any;
    w.has = 'manifest.webmanifest'; // the install file that the phone's app was made with
    w.chrome_ = true;
    Object.defineProperty(navigator, 'userAgentData', {
      get: () => ({ brands: [{ brand: w.chrome_ ? 'Google Chrome' : 'Brave' }] }),
    });
    (navigator as any).getInstalledRelatedApps = async () => {
      const file = document.querySelector<HTMLLinkElement>('link[rel="manifest"]')!.href,
        apps = (await (await fetch(file)).json()).related_applications;
      return apps
        .map((a: any) => ({ ...a, url: new URL(a.url, file).href }))
        .filter((a: any) => w.chrome_ && a.url === new URL(w.has, location.href).href);
    };
  });
  await start(page);
  await open(page, 'look');
  const card = page.locator('.card', { has: page.getByRole('heading', { name: 'Strip at the bottom' }) }),
    has = (file: string) =>
      page.evaluate(f => {
        (window as any).has = f;
        document.dispatchEvent(new Event('visibilitychange')); // as on coming back to ExFin
      }, file);
  await expect(card).toContainText('Plain white or black');
  await expect(card.getByRole('listitem')).toHaveCount(0);
  // For those who want it: how to have the page behind the strip.
  const flag = 'chrome://flags/#web-app-short-edges-cutout-mode',
    more = card.getByText('Make the strip see-through');
  await more.click();
  await expect(card).toContainText('Enabled (Standalone also enabled)');
  await expect(card.getByRole('listitem')).toHaveCount(3);
  await page.evaluate(() => {
    (navigator.clipboard as any).writeText = async (t: string) => void ((window as any).copied = t);
  });
  await card.getByRole('button', { name: 'Copy the address' }).click();
  expect(await page.evaluate(() => (window as any).copied)).toBe(flag);
  expect((await new AxeBuilder({ page }).include('main').analyze()).violations.map(v => v.id)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await more.click();
  await expect(page.locator('.toast')).toHaveCount(0, { timeout: 15_000 });
  await page.getByLabel('Theme').selectOption('dark');
  await expect(card).toContainText('Waiting for Chrome');
  await expect(page.locator('.toast')).toHaveCount(0); // it can be read just there
  // Someone who chooses far down the page is told once, and led there.
  await pickDesign(page, 'glass');
  await expect(page.locator('.toast')).toContainText('The strip at the bottom of the screen follows later.');
  await pickDesign(page, 'garden');
  await expect(page.locator('html')).toHaveAttribute('data-design', 'garden');
  await expect(page.locator('.toast')).toHaveCount(1);
  await page.getByRole('button', { name: 'Why?' }).click();
  await expect(card).toBeInViewport();
  await expect(card).toContainText('chrome://webapks');
  await expect(card.getByRole('listitem')).toHaveCount(3);
  // An update to one of the looks tried on the way is not the last word.
  await has('manifest-glass-dark.webmanifest');
  await page.waitForTimeout(300);
  await expect(card).toContainText('Waiting for Chrome');
  await has('manifest-garden-dark.webmanifest');
  await expect(card).toContainText('Up to date');
  await expect(card.getByRole('button')).toHaveCount(0);
  expect((await new AxeBuilder({ page }).include('main').analyze()).violations.map(v => v.id)).toEqual([]);
  // Brave only puts an icon on the Home screen, and never changes it.
  await page.evaluate(() => ((window as any).chrome_ = false));
  await has('');
  await expect(card).toContainText('This browser keeps the colour');
  await more.click();
  await expect(card).toContainText('It works only if you add ExFin with Chrome');
  await more.click();
  await page.context().setOffline(true);
  await has('');
  await expect(card).toContainText('ExFin needs a connection');
  await expect(more).toHaveCount(0);
  await page.context().setOffline(false);
});
test('without an app on an Android phone, Appearance says nothing about a strip', async ({ page }) => {
  await start(page);
  await open(page, 'look');
  await expect(page.getByLabel('Theme')).toBeVisible();
  await expect(page.getByText('Strip at the bottom')).toHaveCount(0);
});
test('someone who tries looks quickly gets the last one, also when it is the first again', async ({ page }) => {
  await start(page);
  await open(page, 'look');
  const press = (designs: string[]) =>
      page.evaluate(async list => {
        for (const d of list) {
          document.querySelector<HTMLInputElement>(`label:has(.mini[data-design="${d}"]) input`)!.click();
          await new Promise(done => setTimeout(done, 15));
        }
      }, designs),
    shown = async (design: string) => {
      await page.waitForTimeout(700); // until every change is through
      await expect(page.locator('html')).toHaveAttribute('data-design', design);
      await expect(page.locator(`label:has(.mini[data-design="${design}"]) input`)).toBeChecked();
      expect(await page.evaluate(() => JSON.parse(localStorage.getItem('look')!).design)).toBe(design);
    };
  await press(['glass', 'neo', 'bento', 'raw', 'garden']);
  await shown('garden');
  await press(['glass', 'garden']);
  await shown('garden');
  await press(['swiss', 'apple', 'garden', 'flat', 'garden', 'apple']);
  await shown('apple');
});
test('a bar that floats has no light line around it, and the page goes on behind it where the strip is see-through', async ({
  page,
}) => {
  test.skip(test.info().project.name !== 'android', 'The strip is a thing of Android.');
  await installed(page);
  await start(page);
  await open(page, 'look');
  const bar = page.locator('.tabs'),
    fades = () =>
      page.evaluate(() => [
        parseFloat(getComputedStyle(document.body, '::after').height),
        parseFloat(getComputedStyle(document.body, '::before').height),
      ]);
  for (const design of ['apple', 'glass', 'bento']) {
    await pickDesign(page, design);
    await expect(page.locator('html')).toHaveAttribute('data-design', design);
    for (const side of ['top', 'right', 'bottom', 'left'])
      await expect(bar, `${design}, ${side}`).toHaveCSS(`border-${side}-color`, 'rgba(0, 0, 0, 0)');
  }
  expect(await fades()).toEqual([48, 0]);
  // As with the experiment in Chrome that draws installed apps behind the clock and the swipe handle.
  const c = await page.context().newCDPSession(page),
    before = (await bar.boundingBox())!;
  await c.send('Emulation.setSafeAreaInsetsOverride' as any, { insets: { top: 28, bottom: 24 } });
  await expect.poll(fades).toEqual([0, 28]);
  expect(before.y - (await bar.boundingBox())!.y).toBeCloseTo(24, 0);
  // Appearance then says so, and how to undo it.
  const card = page.locator('.card', { has: page.getByRole('heading', { name: 'Strip at the bottom' }) });
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); // as on coming back to ExFin
  await expect(card).toContainText('What you see behind the swipe handle is ExFin itself.');
  await expect(card.getByText('Make the strip see-through')).toHaveCount(0);
  await card.getByText('Have a colour there again').click();
  await expect(card).toContainText('chrome://flags/#web-app-short-edges-cutout-mode');
});
for (const app of [false, true])
  test(`the bar at the bottom covers what is behind it, in every design: ${app ? 'the installed app' : 'the browser'}`, async ({
    page,
  }) => {
    // For a picture, Safari's engine gets a style that ExFin's own rules refuse, and says so each time.
    test.skip(test.info().project.name !== 'android', 'One screen of a phone is enough.');
    test.setTimeout(120_000); // every design, light and dark
    await page.emulateMedia({ reducedMotion: 'reduce' }); // a design that is still fading in would be measured halfway
    if (app) await installed(page);
    await start(page);
    await open(page, 'look');
    // Nothing but one colour behind the bar: first black, then white. What differs is what shows through.
    await page.evaluate(() => {
      const d = document.createElement('div');
      d.id = 'behind';
      Object.assign(d.style, { position: 'fixed', inset: '0', zIndex: '8', display: 'none' });
      document.body.append(d);
    });
    const bar = page.locator('.tabs'),
      behind = (colour: string) =>
        page.evaluate(c => {
          const d = document.getElementById('behind')!;
          d.style.display = c ? 'block' : 'none';
          d.style.background = c;
        }, colour),
      seen = async (colour: string) => {
        await behind(colour);
        const b = (await bar.boundingBox())!;
        // Without the round ends of a bar that floats, and without the edge that fades into the strip.
        const clip = { x: b.x + 24, y: b.y + 6, width: b.width - 48, height: 48 };
        return (await page.screenshot({ clip })).toString('base64');
      };
    for (const theme of ['light', 'dark'] as const) {
      await page.getByLabel('Theme').selectOption(theme);
      for (const design of DESIGNS) {
        await pickDesign(page, design);
        await expect(page.locator('html')).toHaveAttribute('data-design', design);
        const through = async () => {
          const shots = [await seen('#000'), await seen('#fff')];
          await behind('');
          return page.evaluate(async list => {
            const [a, b] = await Promise.all(
              list.map(async png => {
                const i = new Image(),
                  c = document.createElement('canvas').getContext('2d')!;
                i.src = 'data:image/png;base64,' + png;
                await i.decode();
                [c.canvas.width, c.canvas.height] = [i.width, i.height];
                c.drawImage(i, 0, 0);
                return c.getImageData(0, 0, i.width, i.height).data;
              }),
            );
            // Without the ten pixels that differ most: at a corner of a button, one is sometimes drawn a shade
            // differently from one picture to the next. Even a thin line that is see-through has hundreds.
            return a.map((v, k) => Math.abs(v - b[k])).sort()[a.length - 1 - 4 * 10];
          }, shots);
        };
        // Two designs are of glass: a hint of it, blurred, and never enough to read or to disturb. More than one look,
        // as a design needs a moment to settle. What is see-through stays so.
        await expect
          .poll(through, { message: `${design}, ${theme}`, timeout: 3000 })
          .toBeLessThanOrEqual(['apple', 'glass'].includes(design) ? 50 : 2);
      }
    }
  });
test('on a wide screen too, nothing lies behind the clock or the swipe handle, in every design', async ({ page }) => {
  test.skip(test.info().project.name !== 'android', 'A tablet with Android, as the installed app.');
  test.setTimeout(90_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await installed(page);
  await page.setViewportSize({ width: 900, height: 700 }); // so low that the menu has to be scrolled
  const c = await page.context().newCDPSession(page),
    clock = 34,
    handle = 24;
  await c.send('Emulation.setSafeAreaInsetsOverride' as any, { insets: { top: clock, bottom: handle } });
  await page.goto('/');
  const top = async (what: Locator) => (await what.boundingBox())!.y;
  await expect(page.locator('.welcome')).toBeVisible();
  expect(await top(page.locator('.welcome > *').first())).toBeGreaterThanOrEqual(clock);
  await start(page);
  await open(page, 'look');
  const side = page.locator('.side'),
    links = side.getByRole('link');
  for (const design of DESIGNS) {
    await pickDesign(page, design);
    await expect(page.locator('html')).toHaveAttribute('data-design', design);
    await page.evaluate(() => scrollTo(0, 0));
    await side.evaluate(e => e.scrollTo(0, 0));
    expect(await top(page.locator('.side .logo')), `${design}, menu`).toBeGreaterThanOrEqual(clock);
    expect(await top(page.locator('h1')), `${design}, page`).toBeGreaterThanOrEqual(clock);
    // Scrolled to its end, the menu stays below the clock, and its last line is above the handle.
    await side.evaluate(e => e.scrollTo(0, e.scrollHeight));
    const end = (await links.last().boundingBox())!;
    expect(end.y + end.height, `${design}, end of the menu`).toBeLessThanOrEqual(700 - handle);
    expect(await side.evaluate(e => e.clientTop), `${design}, what is scrolled`).toBe(clock);
    // What fades out behind the clock does not lie over the menu.
    expect(
      await page.evaluate(() => !!document.elementFromPoint(100, 40)?.closest('.side')),
      `${design}, the menu is on top`,
    ).toBe(true);
  }
  await newTx(page);
  expect(await top(page.locator('dialog.sheet[open]'))).toBeGreaterThanOrEqual(clock);
});
/** For what only a phone shows: a narrow screen in a browser on the computer, or the phone's own screen. That is slower. */
async function onPhone(page: Page, time?: number) {
  test.skip(['desktop', 'iphone-size'].includes(test.info().project.name), 'Phones only.');
  const computer = !!page.viewportSize();
  if (time || !computer) test.setTimeout(computer ? time! : 300_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  if (computer) await page.setViewportSize({ width: 360, height: 740 });
}
test('a line between rows is one line, and no link looks like a spelling mistake, in every design', async ({
  page,
}) => {
  test.skip(['android', 'iphone-size'].includes(test.info().project.name), 'The same rules on every screen.');
  if (!page.viewportSize()) test.setTimeout(300_000); // a real phone or its simulator is slower
  await start(page);
  await addAccount(page, 'Bank', '100');
  await addAccount(page, 'Cash', '50');
  const form = await newTx(page);
  await form.getByLabel('Amount').fill('5');
  await form.getByLabel('Description').fill('Tea');
  await saveTx(page);
  const faults = (at: string) =>
    page.evaluate(place => {
      const out: string[] = [],
        lines = (e: Element, own: string) => {
          const s = getComputedStyle(e) as any;
          for (const side of ['Top', 'Right', 'Bottom', 'Left'])
            if (side !== own && parseFloat(s[`border${side}Width`])) out.push(`${place}: ${e.tagName} ${side}`);
        };
      document.querySelectorAll('.rows > li + li').forEach(e => lines(e, 'Top'));
      document.querySelectorAll('.txs h3').forEach(e => lines(e, 'Bottom'));
      for (const e of document.querySelectorAll('a, button.link'))
        if (getComputedStyle(e).textDecorationStyle === 'wavy') out.push(`${place}: ${e.textContent}`);
      return out;
    }, at);
  for (const design of DESIGNS) {
    await open(page, 'look');
    await pickDesign(page, design);
    await expect(page.locator('html')).toHaveAttribute('data-design', design);
    await open(page, '');
    await expect(page.locator('.rows > li + li').first()).toBeVisible();
    expect(await faults(`${design}, Home`)).toEqual([]);
    await open(page, 'transactions');
    await expect(page.locator('.txs h3').first()).toBeVisible();
    expect(await faults(`${design}, History`)).toEqual([]);
  }
});
test('a finger can hit every button: 44 points high, and none reaches over another, in every design', async ({
  page,
}) => {
  await onPhone(page, 120_000); // every page
  await start(page);
  await addAccount(page, 'Bank', '100');
  /** What takes the tap, which can be more than what is drawn. A day of the calendar has less room for its plus. */
  const small = (at: string) =>
    page.evaluate(where => {
      const out = new Set<string>();
      for (const e of document.querySelectorAll<HTMLElement>('button, .button, summary')) {
        const r = e.getBoundingClientRect(),
          more = getComputedStyle(e, '::after');
        if (!r.width || e.closest('.sr, .skip, .side, .heat.small, .daypick, .crop')) continue;
        const own = more.content !== 'none' && more.position === 'absolute' ? parseFloat(more.height) || 0 : 0;
        if (Math.max(r.height, own) < (e.matches('.heat-add') ? 30 : 43.9))
          out.add(
            `${where}: ${e.className || e.tagName} "${(e.ariaLabel || e.textContent || '').trim().slice(0, 30)}"`,
          );
      }
      return [...out];
    }, at);
  /** Places where the invisible part of one button lies over something else that takes a tap. */
  const taken = (at: string) =>
    page.evaluate(where => {
      const out = new Set<string>(),
        what = 'button, .button, a[href], input, select, textarea, summary',
        name = (e: Element) =>
          `${e.className || e.tagName} "${(e.ariaLabel || e.textContent || '').trim().slice(0, 30)}"`;
      for (const e of (document.querySelector('dialog[open]') ?? document).querySelectorAll<HTMLElement>(what)) {
        if (!e.getClientRects().length || e.closest('.sr, .skip, .crop')) continue;
        e.scrollIntoView({ block: 'center', behavior: 'instant' });
        const r = e.getBoundingClientRect(),
          x = r.x + r.width / 2,
          y = r.y + r.height / 2;
        for (const [px, py] of [
          [x, y],
          [x, r.top + 3],
          [x, r.bottom - 3],
          [r.left + 3, y],
          [r.right - 3, y],
        ]) {
          const hit = document.elementFromPoint(px, py)?.closest<HTMLElement>(`${what}, .chip`);
          // The plus on the corner of its own day is meant to be there. What it leaves of the day is checked below.
          if (!hit || hit === e || hit.contains(e) || e.contains(hit) || hit.matches('.heat-add')) continue;
          const h = hit.getBoundingClientRect();
          if (px < h.left || px > h.right || py < h.top || py > h.bottom)
            out.add(`${where}: ${name(hit)} lies over ${name(e)}`);
        }
      }
      scrollTo(0, 0);
      return [...out];
    }, at);
  const low: string[] = [];
  for (const p of PAGES) {
    await open(page, p);
    await page.waitForTimeout(80);
    low.push(...(await small(p)), ...(await taken(p)));
  }
  await open(page, 'shared');
  await page.getByRole('button', { name: 'Add activity' }).click();
  await expect(dlg(page).getByLabel('Activity name')).toBeVisible();
  low.push(...(await small('activity')), ...(await taken('activity')));
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !history.state?.dialog); /* as in saveTx */
  await open(page, 'transactions');
  await page.getByRole('button', { name: 'Calendar' }).click();
  await expect(page.locator('.heat-day').first()).toBeVisible();
  low.push(...(await small('calendar')), ...(await taken('calendar')));
  // The plus on the chosen day covers its number in no design, and a tap in the middle still means the day.
  const chosen = (design: string) =>
    page.locator('.heat-day[aria-pressed="true"]').evaluate((e, name) => {
      const text = document.createRange(),
        b = e.getBoundingClientRect(),
        plus = e.nextElementSibling!.getBoundingClientRect();
      text.selectNodeContents(e.querySelector('span')!);
      const covered = text.getBoundingClientRect().right > plus.left + 1,
        middle = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)?.closest('button') !== e;
      return [covered && `${name}: number covered`, middle && `${name}: middle taken`].filter(x => x !== false);
    }, design);
  for (const type of ['Expense', 'Shared bill', 'Transfer', 'Investment']) {
    await newTx(page, type);
    low.push(...(await small(type)), ...(await taken(type)));
    await page.keyboard.press('Escape');
    await expect(dlg(page)).toBeHidden();
  }
  for (const design of DESIGNS) {
    await open(page, 'look');
    await pickDesign(page, design);
    await expect(page.locator('html')).toHaveAttribute('data-design', design);
    for (const p of ['home', 'transactions']) {
      await open(page, p);
      await page.waitForTimeout(60);
      low.push(...(await small(`${design}, ${p}`)));
    }
    await open(page, 'transactions?view=calendar');
    await expect(page.locator('.heat-day[aria-pressed="true"]')).toBeVisible();
    await page.locator('.heat-day[aria-pressed="true"]').scrollIntoViewIfNeeded();
    low.push(...(await chosen(design)));
  }
  expect(low).toEqual([]);
});
test('the hint in the search box is not cut off on a narrow phone, in every design', async ({ page }) => {
  await onPhone(page);
  await start(page);
  for (const design of DESIGNS) {
    await open(page, 'look');
    await pickDesign(page, design);
    await expect(page.locator('html')).toHaveAttribute('data-design', design);
    await open(page, 'transactions');
    const box = page.getByRole('searchbox', { name: 'Search transactions' });
    await expect(box).toBeVisible();
    const [text, room] = await box.evaluate((e: HTMLInputElement) => {
      const s = getComputedStyle(e),
        c = document.createElement('canvas').getContext('2d')!;
      c.font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
      return [
        c.measureText(e.placeholder).width,
        e.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight),
      ];
    });
    expect(text, design).toBeLessThanOrEqual(room);
  }
});
test('the amount on a day of the calendar is never cut off on a narrow phone, in every design', async ({ page }) => {
  await onPhone(page);
  await start(page);
  await addAccount(page, 'Bank', '100');
  const form = await newTx(page);
  await form.getByLabel('Amount').fill('987654');
  await form.getByLabel('Description').fill('House');
  await saveTx(page);
  await open(page, 'transactions?view=calendar');
  const cut: string[] = [];
  // The longest: with a minus. In lakhs where the device is set to India.
  await page.getByLabel('Colour the days by').selectOption({ label: 'Income less spending' });
  for (const design of DESIGNS) {
    await open(page, 'look');
    await pickDesign(page, design);
    await expect(page.locator('html')).toHaveAttribute('data-design', design);
    await open(page, 'transactions?view=calendar');
    const amount = page.locator('.heat-day[aria-current] b').filter({ visible: true });
    await expect(amount, design).toHaveText(/988K|9\.9L/);
    const [text, room] = await amount.evaluate(e => {
      const words = document.createRange(),
        s = getComputedStyle(e.parentElement!);
      words.selectNodeContents(e);
      return [
        words.getBoundingClientRect().width,
        e.parentElement!.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight),
      ];
    });
    if (text > room + 0.5) cut.push(`${design}: ${text} wide, room for ${room}`);
  }
  expect(cut).toEqual([]);
});
test('About on a phone: the logo is above the headline, which has room', async ({ page }) => {
  await start(page);
  await open(page, 'about');
  const logo = (await page.locator('.about svg').first().boundingBox())!,
    words = (await page.locator('.about .hero').boundingBox())!,
    narrow = await page.evaluate(() => innerWidth <= 560);
  if (narrow) {
    expect(words.y).toBeGreaterThanOrEqual(logo.y + logo.height);
    expect(words.x).toBeCloseTo(logo.x, 0);
  } else expect(words.x).toBeGreaterThanOrEqual(logo.x + logo.width);
});
test('after everything is erased, no other screen shows before ExFin starts again', async ({ page }) => {
  await start(page);
  await addAccount(page, 'Bank', '100');
  await open(page, 'settings');
  let seen = 0;
  await page.exposeFunction('sawFirstScreen', () => void seen++);
  await page.getByRole('button', { name: 'Erase this device' }).click();
  // Looks at every picture that the old page still draws. The new page does not have this.
  await page.evaluate(() => {
    const look = () => {
      if (document.querySelector('.welcome')?.getClientRects().length) (window as any).sawFirstScreen();
      requestAnimationFrame(look);
    };
    look();
  });
  const again = page.waitForEvent('load');
  await dlg(page).getByRole('button', { name: 'Erase everything' }).click();
  await again;
  await expect(page.getByLabel('Main currency')).toBeVisible();
  expect(seen).toBe(0);
  // The first press counts.
  await page.getByRole('button', { name: 'Restore a backup' }).click();
  await expect(page).toHaveURL(/#\/backup/);
});
test('Home opens at its top: after the first start, and in the installed app on Android', async ({ page }) => {
  test.skip(test.info().project.name !== 'android', 'Only there does going Home go back in the history.');
  await installed(page);
  await page.setViewportSize({ width: 915, height: 330 }); // so low that Home can be scrolled
  await page.goto('/');
  await page.getByLabel('Main currency').selectOption('GBP');
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await page.getByRole('button', { name: 'Start' }).click();
  await expect(page.locator('.side')).toBeVisible();
  const down = () => page.evaluate(() => scrollY),
    side = (name: string) => page.locator('.side').getByRole('link', { name, exact: true }).click();
  await expect.poll(down).toBe(0);
  for (let i = 0; i < 2; i++) {
    await page.evaluate(() => scrollTo(0, 60));
    await expect.poll(down).toBe(60);
    await side('Shared');
    await expect(page).toHaveURL(/#\/shared/);
    await side('Home');
    await expect(page).toHaveURL(/#\/home/);
    await page.waitForTimeout(400); // the browser scrolls a moment after going back
    expect(await down()).toBe(0);
  }
});
test('Back on Home closes the installed app on Android, wherever someone has been before', async ({ page }) => {
  test.skip(test.info().project.name !== 'android', 'On an iPhone nothing but the person closes an app.');
  await installed(page);
  await start(page);
  const index = () => page.evaluate(() => (window as any).navigation.currentEntry.index),
    tab = (name: string) => page.locator('.tabs').getByRole('link', { name }).click(),
    home = page.getByRole('heading', { name: 'Welcome to ExFin' });
  await tab('History');
  await expect(page).toHaveURL(/#\/transactions/);
  await tab('Shared');
  await expect(page).toHaveURL(/#\/shared/);
  // Elsewhere, Back goes to the page before, as always.
  await page.goBack();
  await expect(page).toHaveURL(/#\/transactions/);
  await tab('More');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(page).toHaveURL(/#\/settings/);
  expect(await index()).toBeGreaterThan(1);
  await tab('Home');
  await expect(home).toBeVisible();
  await expect.poll(index).toBe(0);
  await expect(page).toHaveURL(/#\/home/);
  expect(await page.evaluate(() => scrollY)).toBe(0);
  // Buttons and forms work as before, and Back closes a form first.
  await tab('History');
  await expect(page).toHaveURL(/#\/transactions/);
  await tab('Home');
  await tab('More'); // straight after
  await expect(page).toHaveURL(/#\/more/);
  // To and fro without a pause, faster than anyone presses.
  for (let i = 0; i < 12; i++)
    await page.evaluate(async n => {
      document.querySelectorAll<HTMLElement>('.tabs a')[n % 2 ? 0 : 1 + (n % 3)].click();
      await new Promise(done => setTimeout(done, 90));
    }, i);
  await page.waitForTimeout(1200); // until nothing waits any more
  await expect(page).toHaveURL(/#\/home/);
  await expect(home).toBeVisible();
  await expect.poll(index).toBe(0);
  await page.getByRole('button', { name: 'Add transaction' }).last().click();
  await expect(page.locator('dialog')).toBeVisible();
  await page.goBack();
  await expect(page.locator('dialog')).toHaveCount(0);
  await expect(home).toBeVisible();
  // Loaded again somewhere else, and then Home.
  await tab('Shared');
  await tab('More');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'More' })).toBeVisible();
  await tab('Home');
  await expect(home).toBeVisible();
  await expect.poll(index).toBe(0);
  await page.goBack();
  expect(page.url()).toBe('about:blank'); // what was there before ExFin: on a phone, the app closes
});
test('in a browser, Back on Home goes to the page before', async ({ page }) => {
  await start(page);
  await open(page, 'accounts');
  await open(page, 'home');
  await expect(page.getByRole('heading', { name: 'Welcome to ExFin' })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/#\/accounts/);
});
test('what lights up under a finger stays inside the bar, in every design', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'The bar is on small screens.');
  test.setTimeout(90_000);
  await start(page);
  await open(page, 'look');
  for (const design of DESIGNS) {
    await page.locator(`label:has(.mini[data-design="${design}"]) input`).click();
    await expect(page.locator('html')).toHaveAttribute('data-design', design);
    // How far the round corners at both ends of the bar stand out over those of the bar itself.
    const far = await page.evaluate(() => {
      const bar = document.querySelector('.tabs')!,
        b = bar.getBoundingClientRect(),
        round = (e: Element, pseudo?: string) => {
          const { width, height } = e.getBoundingClientRect();
          return Math.min(parseFloat(getComputedStyle(e, pseudo).borderTopLeftRadius), width / 2, height / 2);
        },
        R = round(bar);
      return [...bar.querySelectorAll('a')].map(a => {
        const r = a.getBoundingClientRect(),
          c = round(a, '::before'),
          // The point of the corner that comes closest to the bar's own corner, seen from the nearer end.
          x = Math.min(r.left - b.left, b.right - r.right) + c * (1 - Math.SQRT1_2),
          y = Math.min(r.top - b.top, b.bottom - r.bottom) + c * (1 - Math.SQRT1_2);
        return x < R && y < R ? Math.hypot(R - x, R - y) - R : 0;
      });
    });
    expect(Math.max(...far), design).toBeLessThanOrEqual(0);
    // Where the bar floats, there is the same room all around.
    if (['apple', 'glass', 'bento'].includes(design)) expect(far[0], design).toBeCloseTo(-5, 0);
  }
});
test('the small i beside a heading tells more: over it with a mouse, or when pressed', async ({ page, isMobile }) => {
  await start(page);
  await open(page, 'security');
  const i = page.getByRole('button', { name: 'More about App lock' }),
    more = page.getByText(/With app lock, only your passphrase/);
  const tap = async () => {
    if (test.info().project.name !== 'android-device') return i.tap();
    // Playwright offers no taps on a device, so this sends the touch itself.
    const b = (await i.boundingBox())!,
      c = await page.context().newCDPSession(page),
      touchPoints = [{ x: b.x + b.width / 2, y: b.y + b.height / 2 }];
    await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints });
    await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await c.detach();
  };
  await expect(more).toBeHidden();
  if (isMobile) await tap();
  else await i.hover();
  await expect(more).toBeVisible();
  // All of it is on the screen, and nothing on the page has moved.
  const box = (await more.boundingBox())!,
    view = page.viewportSize() ?? { width: await page.evaluate(() => innerWidth), height: 0 };
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(view.width);
  if (isMobile) await tap();
  else {
    await i.click(); // stays, though it was open already
    await expect(more).toBeVisible();
    await page.mouse.move(2, 2);
  }
  await expect(more).toBeHidden();
  await i.focus();
  await page.keyboard.press('Enter');
  await expect(more).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(more).toBeHidden();
  await expect(i).toBeFocused();
});
test('a notice with two buttons keeps its text readable on a phone, and no button lets its words be marked', async ({
  page,
}) => {
  await start(page);
  // The same notice that shows when a device was signed out.
  const at = await page.evaluate(() => {
    const b = document.createElement('div');
    b.className = 'banner';
    const text = document.createElement('span'),
      one = document.createElement('button'),
      two = document.createElement('button');
    text.textContent = 'This device is signed out, so it is no longer in step with your others.';
    one.textContent = 'Sign in';
    two.textContent = 'Stay signed out';
    two.className = 'link';
    b.append(text, one, two);
    document.querySelector('main')!.prepend(b);
    const r = b.getBoundingClientRect();
    return {
      text: text.getBoundingClientRect().width / r.width,
      inside: two.getBoundingClientRect().right <= r.right,
      marks: getComputedStyle(one).webkitUserSelect || getComputedStyle(one).userSelect,
    };
  });
  expect(at.text).toBeGreaterThan(0.5);
  expect(at.inside).toBe(true);
  expect(at.marks).toBe('none');
});
test('the title of a page is level with the lock and the bell, also with buttons below it', async ({ page }) => {
  await start(page);
  for (const at of ['security', 'people', 'shared', 'accounts']) {
    await open(page, at);
    const [title, lock] = await page.evaluate(() => {
      const r = document.createRange();
      r.selectNodeContents(document.querySelector('.page-head h1')!);
      return [r, document.querySelector('.lock')!].map(x => {
        const b = x.getBoundingClientRect();
        return (b.top + b.bottom) / 2;
      });
    });
    expect(Math.abs(title - lock), at).toBeLessThan(2);
  }
});
test('two tabs stay in step', async ({ page, context }) => {
  await start(page);
  const b = await context.newPage();
  await b.goto('/#/accounts');
  await addAccount(page, 'Bank', '10');
  await expect(b.locator('main')).toContainText('£10.00');
});
test('a paused tab that keeps the storage to itself is explained, not a blank page', async ({ page }) => {
  await page.addInitScript(() => {
    void navigator.locks.request('exfin-vault', () => new Promise(done => Object.assign(window, { release: done })));
  });
  await page.goto('/');
  await expect(page.getByText('Opening ExFin…')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Still opening' })).toBeVisible({ timeout: 9000 });
  await page.evaluate(() => (window as any).release());
  await expect(page.getByLabel('Main currency')).toBeVisible();
});
for (const what of ['lock', 'storage'] as const)
  test(`a paused tab that holds up saving (${what}) is explained, and the change is saved once it lets go`, async ({
    page,
  }) => {
    await start(page);
    await addAccount(page, 'Bank', '10');
    // Paused while it only reads, a tab has no lock, but nobody can write.
    if (what === 'storage')
      await page.evaluate(async () => {
        for (const { name } of await indexedDB.databases()) {
          const db = await new Promise<IDBDatabase>((ok, no) => {
            const r = indexedDB.open(name!);
            r.onsuccess = () => ok(r.result);
            r.onerror = () => no(r.error);
          });
          if (!db.objectStoreNames.contains('rows')) {
            db.close();
            continue;
          }
          let on = true;
          Object.assign(window, { release: () => (on = false) });
          const rows = db.transaction('rows').objectStore('rows'),
            read = () => {
              if (on) rows.count().onsuccess = read;
              else db.close();
            };
          read();
        }
      });
    else
      await page.evaluate(
        () =>
          new Promise<void>(taken => {
            void navigator.locks.request('exfin-vault', () => {
              taken();
              return new Promise(done => Object.assign(window, { release: done }));
            });
          }),
      );
    const d = await newTx(page),
      note = page.getByText('Waiting for another ExFin tab');
    await d.getByLabel('Amount').first().fill('4');
    await d.getByLabel('From account').selectOption({ label: 'Bank (GBP)' });
    await d.getByRole('button', { name: 'Add transaction' }).click();
    await expect(note).toBeVisible({ timeout: 9000 });
    // Shown after the form and in the same layer, so above it.
    expect(await note.evaluate(e => e.matches(':popover-open'))).toBe(true);
    await page.evaluate(() => (window as any).release());
    await expect(note).toBeHidden();
    await expect(d).toBeHidden();
    await open(page, 'accounts');
    await expect(page.locator('main')).toContainText('£6.00');
  });
const css = (page: Page, name: string) =>
  page.evaluate(n => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), name);
const tabPicture = (page: Page) => page.locator('link[rel="icon"]').getAttribute('href');
/** Text that is hard to read, and pages wider than the screen. */
async function hardToRead(page: Page, at: string) {
  // Colours that are still changing would be measured halfway.
  await still(page);
  const measure = () => new AxeBuilder({ page }).withRules(['color-contrast']).analyze();
  let r = await measure();
  if (r.violations.length) {
    // A message can begin to fade while it is measured. What is really hard to read still is a moment later.
    await page.waitForTimeout(500);
    await still(page);
    r = await measure();
  }
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  return [
    ...r.violations.flatMap(v => v.nodes.map(n => `${at} ${n.target}`)),
    ...(wide > 0 ? [`${at} is ${wide} too wide`] : []),
  ];
}
test('colours: chosen, kept, readable in light and dark, and the logo takes them', async ({ page }) => {
  await start(page);
  await addAccount(page, 'Bank', '1500');
  const green = await css(page, '--deep'),
    first = await tabPicture(page);
  for (const [name, deep] of [
    ['Blue', '#12354e'],
    ['Russet', '#793327'],
    ['Plum', '#7d133a'],
    ['Green', green],
  ]) {
    await open(page, 'look');
    await page.getByRole('radio', { name, exact: true }).click();
    await expect.poll(() => css(page, '--deep')).toBe(deep);
    await open(page, 'home');
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      expect(await hardToRead(page, `${name} ${colorScheme}`)).toEqual([]);
    }
  }
  await page.emulateMedia({ colorScheme: 'light' });
  await open(page, 'look');
  await page.getByRole('radio', { name: 'Plum' }).click();
  await expect.poll(() => tabPicture(page)).toContain('%237d133a');
  expect(await tabPicture(page)).not.toBe(first);
  const coin = () => page.evaluate(() => getComputedStyle(document.querySelector('.logo path')!).fill),
    light = await coin();
  await page.emulateMedia({ colorScheme: 'dark' });
  expect(await coin()).not.toBe(light);
  await page.reload();
  await expect.poll(() => css(page, '--deep')).toBe('#7d133a');
});
test('colours: any combination of the book, found by name or number', async ({ page }) => {
  await start(page);
  await open(page, 'look');
  await page.getByRole('button', { name: 'All 348 combinations' }).click();
  const book = dlg(page);
  await expect(book.getByRole('radio')).toHaveCount(348);
  await expect(book.getByRole('status')).toHaveText('348 combinations');
  await book.getByRole('button', { name: '2 colours' }).click();
  await expect(book.getByRole('radio')).toHaveCount(120);
  await book.getByRole('button', { name: 'All', exact: true }).click();
  await book.getByLabel('Search').fill('pansy olive ocher');
  await expect(book.getByRole('radio', { name: /^157/ })).toBeVisible();
  await book.getByLabel('Search').fill('2');
  await expect(book.getByRole('status')).toHaveText('1 combination');
  await book.getByRole('radio').click();
  await expect.poll(() => css(page, '--deep')).toBe('#12354e');
  expect(await css(page, '--beside')).toBe('#f99d1b');
  await book.getByRole('button', { name: 'Close' }).click();
  await expect(book).toBeHidden();
  await expect(page.getByRole('radio', { name: /^Number 2 / })).toBeChecked();
  await page.getByRole('radio', { name: 'The design’s own' }).click();
  await expect.poll(() => css(page, '--deep')).toBe('#004f46');
});
for (let part = 0; part < 8; part++)
  test(`designs: each can be chosen and read, part ${part + 1} of 8`, async ({ page }) => {
    test.setTimeout(90_000); // two designs, each on many pages: slow in Safari's engine on GitHub
    await start(page);
    await restore(page, sample(40));
    for (const design of DESIGNS.filter((_, i) => i % 8 === part)) {
      await open(page, 'look');
      await page.locator('input[name=design]').nth(DESIGNS.indexOf(design)).click();
      await expect.poll(() => page.evaluate(() => document.documentElement.dataset.design)).toBe(design);
      for (const colorScheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme });
        for (const at of ['look', 'home', 'transactions']) {
          await open(page, at);
          expect(await hardToRead(page, `${design} ${colorScheme} ${at}`)).toEqual([]);
        }
        // The button that adds something has to stand out from what is around it.
        const add = page.getByRole('button', { name: 'Add transaction' }).filter({ visible: true }).first(),
          seen = await add.evaluate(b =>
            [b, b.parentElement!, document.body].map(e => getComputedStyle(e).backgroundColor),
          );
        expect(seen.slice(1), `${design} ${colorScheme}`).not.toContain(seen[0]);
        expect(seen[0]).not.toBe('rgba(0, 0, 0, 0)');
        const s = await page.evaluate(() => {
          const v = getComputedStyle(document.documentElement);
          return ['--wash', '--surface'].map(n => {
            const e = document.createElement('i');
            e.style.color = v.getPropertyValue(n);
            document.body.append(e);
            const c = getComputedStyle(e).color;
            e.remove();
            return c;
          });
        });
        expect(s, `${design} ${colorScheme}`).not.toContain(seen[0]);
      }
      await newTx(page);
      expect(await hardToRead(page, `${design} form`)).toEqual([]);
      await dlg(page).getByRole('button', { name: 'Close' }).click();
      await expect(dlg(page)).toBeHidden();
    }
  });
test('the look is there before ExFin is unlocked, and says nothing else', async ({ page }) => {
  await start(page);
  await open(page, 'look');
  await page.getByRole('radio', { name: 'Swiss' }).click();
  await page.getByLabel('Theme').selectOption('Dark');
  const kept = () => page.evaluate(() => JSON.parse(localStorage.getItem('look')!));
  await expect.poll(async () => (await kept())?.theme).toBe('dark');
  expect(Object.keys(await kept()).sort()).toEqual(['bars', 'design', 'own', 'seen', 'theme', 'vars']);
  expect((await kept()).seen).toMatchObject({ is: 'light', days: 1 });
  expect(await page.evaluate(() => localStorage.length)).toBe(1);
  // Noted when the page's body begins, which is before anything is drawn: no flash of light where dark was chosen.
  await page.addInitScript(() =>
    new MutationObserver((_, o) => {
      if (!document.body) return;
      o.disconnect();
      const { theme, design } = document.documentElement.dataset;
      (window as any).early = [
        theme,
        design,
        getComputedStyle(document.documentElement).getPropertyValue('--deep').trim(),
        ...[...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')].map(m => m.content),
      ];
    }).observe(document, { childList: true, subtree: true }),
  );
  await page.reload();
  const { vars, bars } = await kept();
  expect(bars.dark).toBe('rgb(16, 16, 16)');
  expect(await page.evaluate(() => (window as any).early)).toEqual([
    'dark',
    'swiss',
    vars['--deep'],
    bars.dark,
    bars.dark,
  ]);
  await open(page, 'settings');
  await page.getByRole('button', { name: 'Erase this device' }).click();
  const again = page.waitForEvent('load'); // erasing opens the page again
  await dlg(page).getByRole('button', { name: 'Erase everything' }).click();
  await again;
  await expect(page.getByLabel('Main currency')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-design', 'exfin');
  expect((await kept()).design).toBe('exfin');
});
test('movement: what closes leaves softly and takes no taps, and not where less movement is wanted', async ({
  page,
}) => {
  await start(page);
  // Notes what is on its way out, and whether something could still be pressed or read out there.
  await page.evaluate(() => {
    (window as any).left = [];
    new MutationObserver(all => {
      for (const m of all)
        for (const e of m.addedNodes)
          if (e instanceof HTMLElement && e.classList.contains('leaving'))
            (window as any).left.push([e.tagName, e.inert, e.ariaHidden, e.querySelector('h2')?.textContent]);
    }).observe(document.body, { childList: true });
  });
  const left = () => page.evaluate(() => (window as any).left),
    close = async () => {
      await newTx(page);
      await dlg(page).getByRole('button', { name: 'Close' }).click();
      await expect(dlg(page)).toHaveCount(0);
    };
  await close();
  expect(await left()).toEqual([['DIALOG', true, 'true', 'Add transaction']]);
  await expect(page.locator('.leaving')).toHaveCount(0);
  // The page can be used at once, and another form opens as usual.
  await newTx(page);
  await dlg(page).getByRole('button', { name: 'Close' }).click();
  await open(page, 'accounts');
  await expect(page.locator('html')).not.toHaveAttribute('data-still');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.evaluate(() => ((window as any).left = []));
  await close();
  expect(await left()).toEqual([]);
  const moving = () =>
    page.evaluate(() =>
      document
        .getAnimations()
        .map(a => (a as CSSAnimation).animationName)
        .filter(Boolean),
    );
  await newTx(page);
  expect(await moving()).toEqual([]);
});
test('the search in the menu: every page and part is found and shown', async ({ page, isMobile }) => {
  test.setTimeout(test.info().project.name === 'android-device' ? 360_000 : 120_000);
  await start(page);
  await restore(page, sample());
  const box = page.getByRole('combobox', { name: 'Search the menu' }),
    list = page.getByRole('listbox', { name: 'Found' });
  if (!isMobile) {
    // Below Add transaction, above the menu.
    const y = async (l: Locator) => (await l.boundingBox())!.y,
      side = page.getByRole('navigation', { name: 'Main' }).first();
    expect(await y(box)).toBeGreaterThan(await y(side.getByRole('button', { name: 'Add transaction' })));
    expect(await y(box)).toBeLessThan(await y(side.getByRole('link', { name: 'Home' })));
  }
  const ready = async () => {
    if (isMobile) await open(page, 'more');
  };
  await ready();
  await box.fill('settings');
  await expect(list.getByRole('option').first()).toHaveText('Settings');
  await expect(list.getByRole('option', { name: 'Currency' })).toBeVisible();
  expect(await hardToRead(page, 'the answers')).toEqual([]);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${test.info().project.name}-menu.png` });
  await box.press('Escape');
  await expect(list).toHaveCount(0);

  // These are only there with enough data or when signed in. Until then the search opens their page.
  const sometimes = [
    'people: You owe them',
    'insights: Payments that keep coming back',
    'account: Your devices',
    'account: Sign-in history',
  ];
  const has: Need[] = isMobile ? [] : ['wide'];
  if (await page.evaluate(() => 'showDirectoryPicker' in window)) has.push('folder');
  const lost: string[] = [];
  for (const [key, places] of Object.entries(PLACES))
    for (const p of places) {
      if (p.needs && !has.includes(p.needs)) continue;
      await ready();
      await box.fill(p.name);
      // Two pages can have a part with the same name.
      const n = findPlaces(MENU_PAGES, p.name, has).findIndex(f => f.page[0] === key && f.place === p);
      await list.getByRole('option').nth(n).click();
      if (sometimes.includes(`${key}: ${p.name}`)) {
        await expect(page.getByRole('heading', { level: 1 })).toHaveText(MENU_PAGES.find(m => m[0] === key)![1]);
        continue;
      }
      const there = page.locator('#main .here');
      await there
        .waitFor({ timeout: 4000 })
        .then(async () => {
          const name = (await there.getAttribute('aria-label')) ?? '';
          expect(`${name} ${await there.textContent()}`).toContain(p.name);
          await expect(there).toBeInViewport();
          await page.evaluate(() => document.querySelector('.here')?.classList.remove('here'));
        })
        .catch(() => lost.push(`${key}: ${p.name}`));
    }
  expect(lost).toEqual([]);

  // With the keyboard, and among the transactions.
  await ready();
  await box.fill('dinner');
  await box.press('ArrowUp'); // from the first to the last
  await box.press('Enter');
  await expect(page.locator('.tx').first()).toContainText('Dinner');
});
test('Find: goes to pages, adds, searches and changes the design with the keyboard', async ({ page }) => {
  await start(page);
  await addAccount(page, 'Bank', '10');
  const find = async (text: string) => {
    await page.keyboard.press('Control+k');
    await expect(dlg(page).getByRole('combobox')).toBeFocused();
    await page.keyboard.type(text);
    await page.keyboard.press('Enter');
  };
  await find('budg');
  await expect(page.getByRole('heading', { name: 'Budgets', level: 1 })).toBeVisible();
  await page.keyboard.press('Control+k');
  await page.keyboard.type('add a');
  await page.keyboard.press('ArrowDown');
  expect(await hardToRead(page, 'Find')).toEqual([]);
  expect((await new AxeBuilder({ page }).analyze()).violations.map(v => v.id)).toEqual([]);
  await expect(dlg(page).getByRole('option', { selected: true })).toHaveText('Add an income');
  await page.keyboard.press('Escape');
  await expect(dlg(page)).toBeHidden();
  await find('design bento');
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.design)).toBe('bento');
  await find('coffee');
  await expect(page.getByLabel('Search transactions')).toHaveValue('coffee');
  await find('expense');
  await expect(dlg(page).getByLabel('Amount')).toBeVisible();
});
test('a mouse that rests where a list of answers appears chooses nothing', async ({ page, isMobile }) => {
  await start(page);
  await restore(page, sample());
  if (isMobile) await open(page, 'more');
  const menu = page.getByRole('combobox', { name: 'Search the menu' }),
    find = dlg(page).getByRole('combobox');
  // Safari says that the mouse has moved whenever something new is below it, with the place where it was before.
  const move = (l: Locator, x: number) =>
    l.evaluate(
      (e, at) => e.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, screenX: at, screenY: 300 })),
      x,
    );
  for (const box of [menu, find]) {
    if (box === find) await page.keyboard.press('Control+k');
    const list = box === find ? dlg(page) : page.getByRole('listbox', { name: 'Found' }),
      third = list.getByRole('option').nth(2),
      chosen = list.getByRole('option', { selected: true });
    await move(page.locator('body'), 200);
    await box.fill('budg');
    await expect(chosen).toHaveText('Budgets');
    await move(third, 200);
    await page.waitForTimeout(100);
    await expect(chosen).toHaveText('Budgets');
    // Once it moves, it chooses.
    await move(third, 201);
    await expect(third).toHaveAttribute('aria-selected', 'true');
    await box.press('ArrowUp');
    await box.press('ArrowUp');
    await box.press('Enter');
    await expect(page.getByRole('heading', { name: 'Budgets', level: 1 })).toBeVisible();
    await page.waitForFunction(() => !history.state?.dialog); /* as in saveTx */
  }
});
test('the About page opens before ExFin is set up, and leads back', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'About ExFin' }).click();
  await expect(page.getByRole('heading', { name: 'About ExFin' })).toBeVisible();
  await page.getByRole('link', { name: 'Back' }).click();
  // Rupees, whatever the language of the browser.
  await expect(page.getByLabel('Main currency')).toHaveValue('INR');
});
test('Home: the buttons under the net worth open the right form', async ({ page }) => {
  await start(page);
  await addAccount(page, 'Bank', '100');
  await open(page, 'home');
  // Nothing is known about the months before, so there is no chart that says it was £100 all year.
  await expect(page.getByRole('region', { name: 'Net worth' })).toContainText('£100.00');
  await expect(page.getByRole('region', { name: 'Net worth' }).getByText('Show as table')).toHaveCount(0);
  const quick = page.getByRole('group', { name: 'Add', exact: true });
  await quick.getByRole('button', { name: 'Income' }).click();
  await dlg(page).getByLabel('Amount').fill('40');
  await saveTx(page);
  await expect(page.getByRole('button', { name: /^Income this month/ })).toContainText('£40.00');
  await expect(page.getByRole('button', { name: /^Left this month/ })).toContainText('£40.00');
  await expect(page.getByRole('region', { name: 'Net worth' })).toContainText('£40.00 more than on');
  // A payment from two months back: the chart now begins there, and not a year ago.
  await quick.getByRole('button', { name: 'Expense' }).click();
  await dlg(page).getByLabel('Amount').fill('10');
  const back = new Date();
  back.setDate(1);
  back.setMonth(back.getMonth() - 2);
  await setDate(
    page,
    dlg(page).getByLabel('Date', { exact: true }),
    `${back.getFullYear()}-${String(back.getMonth() + 1).padStart(2, '0')}-01`,
  );
  await saveTx(page);
  const worth = page.getByRole('region', { name: 'Net worth' });
  if (process.env.SHOTS && test.info().project.name !== 'iphone-webkit') {
    await worth.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${process.env.SHOTS}/worth-${test.info().project.name}.png` });
  }
  await worth.getByText('Show as table').click();
  await expect(worth.locator('tbody tr')).toHaveText([/£90\.00$/, /£90\.00$/, /£130\.00$/]);
  await quick.getByRole('button', { name: 'Shared bill' }).click();
  await expect(dlg(page).getByRole('button', { name: 'Shared bill', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});
test('hostile text is shown as text', async ({ page }) => {
  await start(page);
  await addAccount(page, '<img src=x onerror="window.hacked=1">', '1');
  const d = await newTx(page);
  await d.getByLabel('Amount').fill('1');
  await d.getByLabel('Description').fill('<script>window.hacked=1</script>');
  await saveTx(page);
  await open(page, 'transactions');
  await expect(page.locator('main')).toContainText('<script>');
  expect(await page.evaluate(() => (window as any).hacked)).toBeUndefined();
});
test('a broken record does not blank the whole app', async ({ page }) => {
  await start(page);
  const doc = sample(5);
  (doc.tables.transactions as any).push({ id: 'broken' });
  await restore(page, doc);
  await open(page, 'transactions');
  await expect(page.locator('main')).toContainText('6 transactions');
  delete (doc.tables as any).budgets;
  await open(page, 'backup');
  await page.getByLabel('Restore from file').setInputFiles(backupFile(doc));
  await expect(dlg(page).getByRole('alert')).toContainText('incomplete');
});
test('the browser refuses scripts and addresses ExFin does not need', async ({ page }, info) => {
  test.skip(info.project.name === 'iphone-webkit', 'Safari words these errors differently.');
  await start(page);
  const r = await page.evaluate(async () => {
    const tried = async (f: () => unknown) => {
      try {
        await f();
        return 'allowed';
      } catch {
        return 'refused';
      }
    };
    const hit: string[] = [];
    document.addEventListener('securitypolicyviolation', e => hit.push(e.effectiveDirective));
    return {
      html: await tried(() => {
        document.createElement('div').innerHTML = '<b>x</b>';
      }),
      drive: await tried(() => fetch('https://www.googleapis.com/storage/v1/b')),
      hit: await new Promise(r => setTimeout(() => r(hit), 100)),
    };
  });
  expect(r).toMatchObject({ html: 'refused', drive: 'refused' });
  expect(r.hit).toContain('connect-src');
});
test('large history: 10,000 transactions', async ({ page }) => {
  await start(page);
  await restore(page, sample(10000));
  const t: Record<string, number> = {};
  for (const p of ['home', 'transactions', 'insights', 'forecast', 'budgets', 'accounts'])
    t[p] = await page.evaluate(async h => {
      const s = performance.now();
      location.hash = '/' + h;
      await new Promise(r => setTimeout(r));
      await new Promise(r => requestAnimationFrame(() => setTimeout(r)));
      return Math.round(performance.now() - s);
    }, p);
  console.log(test.info().project.name, JSON.stringify(t));
  for (const v of Object.values(t)) expect(v).toBeLessThan(1500);
});
test('a crash offers a retry and a backup', async ({ page }) => {
  // A damaged record, as an old bug might have left it.
  const { tables } = sample(5);
  await oldVersion(page, {
    ...tables,
    transactions: [...tables.transactions, { id: 'bad', type: 'shared', date: daysAgo(0) }],
  });
  await page.goto('/');
  await expect(page.getByText('Something went wrong')).toBeVisible();
  expect((await download(page, page.getByRole('button', { name: 'Download backup' }))).name).toMatch(
    /\.exfin$|\.exfin \(\d+\)$|\(\d+\)\.exfin$/,
  );
  await expect(page.locator('.words li')).toHaveCount(12);
});
/**
 * Puts other versions in the place of the build that is served: the same program under other file names, which is what a
 * version is to the browser. Tests that use it run apart from the rest (@alone, see package.json).
 */
async function serving() {
  const { readdirSync, readFileSync, rmSync, writeFileSync } = await import('node:fs'),
    [sw, html] = ['dist/sw.js', 'dist/index.html'].map(f => readFileSync(f, 'utf8')),
    parts = readdirSync('dist/assets').filter(f => /^(index|screens)-[\w-]+\.js$/.test(f)),
    made: string[] = [];
  let n = 0;
  return {
    html,
    /** Serves one more version, kept under this name. Returns its page, and the start of the name of its first file. */
    next: (name: string, change = (s: string) => s) => {
      const first = `index-v${++n}-`,
        as = (s: string) => change(s.replace(/\b(index|screens)-(?=[\w-]+\.js)/g, `$1-v${n}-`));
      for (const f of parts) {
        made.push(`dist/assets/${as(f)}`);
        writeFileSync(made.at(-1)!, as(readFileSync(`dist/assets/${f}`, 'utf8')));
      }
      writeFileSync('dist/index.html', as(html));
      writeFileSync('dist/sw.js', as(sw).replace(/exfin-/, `exfin-${name}-`));
      return { html: as(html), first };
    },
    /** Serves the real build again. The files of the others are gone. */
    real: () => {
      writeFileSync('dist/sw.js', sw);
      writeFileSync('dist/index.html', html);
      for (const f of made.splice(0)) rmSync(f, { force: true });
    },
  };
}
/** Whether the page has the file that starts with this. */
const runs = (p: Page, first: string) =>
  p.evaluate(first => [...document.scripts].some(s => s.src.includes(`/${first}`)), first);
test('offers a new version and switches to it without losing data @alone', async ({ page }) => {
  const { readFileSync, writeFileSync } = await import('node:fs'),
    site = await serving(),
    notes = readFileSync('dist/notes.json', 'utf8');
  await start(page);
  await addAccount(page, 'Bank', '42');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForTimeout(500);
  // A mark on the libraries that this version has. The new version should take them over, not load them again.
  await page.evaluate(async () => {
    const [name] = (await caches.keys()).filter(k => k.startsWith('exfin-')),
      c = await caches.open(name),
      lib = (await c.keys()).find(r => r.url.includes('/libraries-'))!,
      had = (await c.match(lib))!;
    await c.put(lib, new Response(await had.blob(), { headers: { 'Content-Type': 'text/javascript', Kept: 'yes' } }));
  });
  try {
    const news = { id: 'Tea is made', name: '1 January 2027: tea', points: ['Tea is made by itself.'] };
    writeFileSync('dist/notes.json', JSON.stringify([news, ...JSON.parse(notes)]));
    const { first } = site.next(`${test.info().project.name}-${Date.now()}`);
    await page.evaluate(async () => {
      await (await navigator.serviceWorker.getRegistration())!.update();
    });
    // Its notes can be read first, without a connection, and only what is new is in them.
    const read = page.getByRole('button', { name: 'What’s new' });
    await expect(read).toBeVisible();
    await page.context().setOffline(true);
    await read.click();
    await expect(dlg(page).getByText('Tea is made by itself.')).toBeVisible();
    await expect(dlg(page).getByRole('listitem')).toHaveCount(1);
    if (process.env.SHOTS)
      await page.screenshot({ path: `${process.env.SHOTS}/${test.info().project.name}-notes.png` });
    await dlg(page).getByRole('button', { name: 'Later' }).click();
    await expect(page.getByText('A new version of ExFin is ready.')).toBeVisible();
    await page.context().setOffline(false);
    await read.click();
    await dlg(page).getByRole('button', { name: 'Update now' }).click();
    await expect(page.getByText('A new version of ExFin is ready.')).toHaveCount(0);
    await expect.poll(() => runs(page, first).catch(() => false)).toBe(true);
    await open(page, 'accounts');
    await expect(page.locator('main')).toContainText('£42.00');
    // The window with the notes was open when the page was loaded again. Back needs no extra press for that.
    await page.evaluate(() => history.back());
    await expect
      .poll(() => page.evaluate(() => [location.hash, history.state?.dialog ?? null]))
      .toEqual(['#/home', null]);
    const kept = await page.evaluate(async () => {
      const lib = document.querySelector<HTMLLinkElement>('link[href*="libraries-"]')!.href;
      return [
        (await caches.match(lib))!.headers.get('Kept'),
        (await caches.keys()).filter(k => k.startsWith('exfin-')).length,
      ];
    });
    expect(kept).toEqual(['yes', 2]); // this version and the one before
    // The next one takes the place of the oldest, so there are never more than two.
    site.next(`${test.info().project.name}-next-${Date.now()}`);
    await page.evaluate(async () => {
      await (await navigator.serviceWorker.getRegistration())!.update();
    });
    await page.getByRole('button', { name: 'Update', exact: true }).click();
    const copies = () =>
      page.evaluate(async () =>
        (await caches.keys()).filter(k => k.startsWith('exfin-')).map(k => k.split('-').length),
      );
    await expect
      .poll(async () => (await copies().catch(() => [])).sort())
      .toEqual([test.info().project.name.split('-').length + 3, test.info().project.name.split('-').length + 4]);
  } finally {
    writeFileSync('dist/notes.json', notes);
    site.real();
  }
});
test('Update works in a second tab after the first one updated @alone', async ({ page, context }) => {
  const site = await serving(),
    offer = 'A new version of ExFin is ready.';
  await start(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  const second = await context.newPage();
  await second.goto(page.url());
  await expect(second.getByRole('heading', { name: 'Welcome to ExFin' })).toBeVisible();
  await second.waitForTimeout(500);
  try {
    const { first } = site.next(`${test.info().project.name}-${Date.now()}`);
    await page.evaluate(async () => {
      await (await navigator.serviceWorker.getRegistration())!.update();
    });
    await expect(second.getByText(offer)).toBeVisible();
    await page.getByRole('button', { name: 'Update' }).click();
    await expect(page.getByText(offer)).toHaveCount(0);
    await page.waitForTimeout(500);
    // The version has started already, so nothing waits any more. The button must open it all the same, and at once.
    const opened = second.waitForEvent('domcontentloaded', { timeout: 3000 });
    await second.getByRole('button', { name: 'Update' }).click();
    await opened;
    await expect(second.getByRole('heading', { name: 'Welcome to ExFin' })).toBeVisible();
    await expect(second.getByText(offer)).toHaveCount(0);
    expect(await runs(second, first)).toBe(true);
  } finally {
    site.real();
  }
});
test('a page of the version before still starts when the new one has just taken over @alone', async ({ page }) => {
  // Seen in the app installed on an iPhone: it opened the old page, let the new version take over, and stayed bare.
  const { copyFileSync, rmSync } = await import('node:fs'),
    site = await serving(),
    styles = /assets\/index-[\w-]+\.css/.exec(site.html)![0],
    before = 'assets/index-before.css';
  copyFileSync(`dist/${styles}`, `dist/${before}`);
  try {
    const old = site.next('before', s => s.replace(styles, before));
    await start(page);
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.waitForTimeout(500);
    // The new version. The server has the files of the old one no more.
    rmSync(`dist/${before}`);
    site.real();
    await page.evaluate(async old => {
      const r = (await navigator.serviceWorker.getRegistration())!,
        taken = new Promise(done => navigator.serviceWorker.addEventListener('controllerchange', done, { once: true }));
      await r.update();
      while (!r.waiting) await new Promise(done => setTimeout(done, 50));
      r.waiting.postMessage('update');
      await taken;
      // The next opening gets the page of the version before, once more.
      const now = (await caches.keys()).find(k => k.startsWith('exfin-') && !k.includes('before'))!;
      await (await caches.open(now)).put('./', new Response(old, { headers: { 'Content-Type': 'text/html' } }));
    }, old.html);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Welcome to ExFin' })).toBeVisible();
    expect(await page.locator('link[rel="stylesheet"]').first().getAttribute('href')).toContain('index-before.css');
    expect(await page.evaluate(() => getComputedStyle(document.body).margin)).toBe('0px');
    expect(await runs(page, old.first)).toBe(true);
  } finally {
    rmSync(`dist/${before}`, { force: true });
    site.real();
  }
});
for (const late of [false, true])
  test(`a file that does not arrive at the start is asked for again${late ? ', also when that is known late' : ''}`, async ({
    page,
  }) => {
    let refused = 0;
    await page.route(/assets\/index-[\w-]+\.css/, async r => {
      // Not once but until ExFin has noticed: Safari asks twice by itself, early and for real.
      if (await page.evaluate(() => sessionStorage.getItem('again')).catch(() => null)) return r.continue();
      refused++;
      return r.abort();
    });
    // The browser can tell that the styles failed after ExFin has started. Here it always does.
    if (late)
      await page.addInitScript(() =>
        addEventListener(
          'error',
          e => {
            const file = e.target;
            if (!(file instanceof HTMLLinkElement)) return;
            if (!document.querySelector('[data-opening]')) return sessionStorage.setItem('late', 'yes');
            e.stopImmediatePropagation();
            const started = new MutationObserver(() => {
              if (document.querySelector('[data-opening]')) return;
              started.disconnect();
              file.dispatchEvent(new Event('error'));
            });
            started.observe(document, { childList: true, subtree: true });
          },
          true,
        ),
      );
    await page.goto('/');
    // It may show itself bare for a moment. Then it opens once more, with its styles.
    await expect
      .poll(() => page.evaluate(() => getComputedStyle(document.body).margin).catch(() => 'opening'))
      .toBe('0px');
    await expect(page.getByRole('heading', { name: 'Set up in a moment' })).toBeVisible();
    expect(refused).toBeGreaterThan(0);
    if (late) expect(await page.evaluate(() => sessionStorage.getItem('late'))).toBe('yes');
  });
test('ExFin says so when its styles never arrive', async ({ page }) => {
  // Otherwise it could have them from there.
  await page.addInitScript(() => (navigator.serviceWorker.register = () => new Promise(() => {})));
  await page.route(/assets\/index-[\w-]+\.css/, r => r.abort());
  await page.goto('/');
  await expect(page.getByText('ExFin could not load. Check your connection')).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(1500);
  await expect(page.getByRole('heading', { name: 'Set up in a moment' })).toBeHidden();
});
test('a file that fails once ExFin has started does not load the page again', async ({ page }) => {
  // The browser fetches the other screens while the opening screen is still there. Here that fails at once.
  await page.addInitScript(() => {
    const seen = new MutationObserver(() => {
      if (!document.querySelector('[data-opening]')) return;
      seen.disconnect();
      const link = document.createElement('link');
      document.head.append(link);
      link.dispatchEvent(new Event('error'));
    });
    seen.observe(document, { childList: true, subtree: true });
  });
  await page.goto('/');
  await page.getByLabel('Main currency').selectOption('GBP');
  expect(await page.evaluate(() => sessionStorage.getItem('again'))).not.toBeNull(); // it had noticed
  // A page that is loaded again has no such mark. The currency alone doesn't tell, because it is kept.
  await page.evaluate(() => ((window as any).marked = true));
  await page.waitForTimeout(2000);
  expect(await page.evaluate(() => (window as any).marked)).toBe(true);
  await expect(page.getByLabel('Main currency')).toHaveValue('GBP');
});
test('the first page keeps what was chosen on it when it is loaded again', async ({ page }) => {
  await page.goto('/');
  const cur = page.getByLabel('Main currency'),
    tags = page.getByLabel(/Start with common tags/),
    all = page.getByLabel('Show everything');
  // What makes no sense is not taken over.
  await page.evaluate(() => sessionStorage.setItem('first', '{"cur":"XXX","tags":5,"all":"yes"}'));
  await page.reload();
  await expect(cur).toHaveValue('INR');
  await expect(tags).toBeChecked();
  await expect(all).not.toBeChecked();
  await cur.selectOption('GBP');
  await tags.uncheck();
  await all.check();
  await page.reload();
  await expect(cur).toHaveValue('GBP');
  await expect(tags).not.toBeChecked();
  await expect(all).toBeChecked();
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Welcome to ExFin' })).toBeVisible();
  // It is not needed any more, and something else may stand there.
  expect(await page.evaluate(() => sessionStorage.getItem('first'))).toBeNull();
});
test('ExFin says so when it can not load at all', async ({ page }) => {
  await page.route(/assets\/index-[\w-]+\.js/, r => r.abort());
  await page.goto('/');
  await expect(page.getByText('ExFin could not load. Check your connection')).toBeVisible({ timeout: 15_000 });
});
test('an update that arrives with the page of the version before waits for the right one @alone', async ({ page }) => {
  const { writeFileSync } = await import('node:fs'),
    site = await serving(),
    name = `${test.info().project.name}-${Date.now()}`,
    offer = page.getByText('A new version of ExFin is ready.');
  await start(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForTimeout(500);
  try {
    // While a release spreads, one server can send the new sw.js and another still the old page.
    const { html, first } = site.next(name);
    writeFileSync('dist/index.html', site.html);
    await page.evaluate(async () => {
      void (await navigator.serviceWorker.getRegistration())!.update();
    });
    await page.waitForTimeout(3000);
    await expect(offer).toHaveCount(0);
    writeFileSync('dist/index.html', html);
    await expect(offer).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: 'Update' }).click();
    await expect(offer).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Welcome to ExFin' })).toBeVisible();
    // What is kept is the page that belongs to it.
    const kept = await page.evaluate(async name => {
      const c = await caches.open((await caches.keys()).find(k => k.includes(name))!);
      return (await c.match('./'))!.text();
    }, name);
    expect(kept).toContain(first);
    expect(await runs(page, first)).toBe(true);
  } finally {
    site.real();
  }
});
test('About: the licence, the public page, the code, and a coffee link only where one is set', async ({ page }) => {
  await start(page);
  await open(page, 'about');
  await expect(page.getByRole('heading', { name: 'Licence' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Buy me a coffee' })).toHaveCount(0);
  const tour = page.getByRole('link', { name: 'Open the public page' });
  await expect(tour).toHaveAttribute('href', 'https://exfinapp.pages.dev/');
  await expect(tour).toHaveAttribute('rel', 'noopener noreferrer');
  const code = page.getByRole('link', { name: 'Code on GitHub' });
  await expect(code).toHaveAttribute('href', 'https://github.com/jomkuriakose/exfin');
  await expect(code).toHaveAttribute('rel', 'noopener noreferrer');
  if (process.env.SHOTS && test.info().project.name !== 'iphone-webkit') {
    await tour.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${process.env.SHOTS}/about-${test.info().project.name}.png` });
  }
  const file = await download(page, page.getByRole('link', { name: /licence, and those of its parts/ })),
    text = (await import('node:fs')).readFileSync(file.path, 'utf8');
  for (const part of ['The ExFin authors', 'Meta Platforms', 'Matt DesLauriers', 'David Fahlander'])
    expect(text).toContain(part);
  // In the page itself: Safari's engine passes requests by the test once the service worker runs.
  await page.evaluate(() => {
    const real = window.fetch;
    window.fetch = async (u, i) =>
      String(u).endsWith('/api/me')
        ? Response.json({ ready: true, user: null, joined: false, account: false, coffee: 'exfin' })
        : real(u, i);
  });
  await open(page, 'home');
  await open(page, 'about');
  const link = page.getByRole('link', { name: 'Buy me a coffee' });
  await expect(link).toHaveAttribute('href', 'https://buymeacoffee.com/exfin');
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
});
test('Settings: looks for a new version, and says which one is in use', async ({ page }) => {
  await start(page);
  await addAccount(page, 'Bank', '42');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await open(page, 'settings');
  await expect(page.getByText(/^ExFin \d+\.\d+\.\d+, from \d+ \w+ \d{4}$/)).toBeVisible();
  await page.getByRole('button', { name: 'Look for a new version' }).click();
  await expect(page.getByText('You have the latest version.')).toBeVisible();
});
test('your data: says where everything is, before and after setting up', async ({ page }) => {
  await page.goto('/#/privacy');
  await expect(page.getByText('Nothing: you are not signed in')).toBeVisible();
  await expect(page.getByText('This address has no server part.')).toBeVisible();
  await page.getByRole('link', { name: 'Back', exact: true }).click();
  await start(page);
  await restore(page, sample());
  await open(page, 'privacy');
  await expect(page.locator('main')).toContainText('301 transactions');
  await expect(page.locator('main')).toContainText('Nothing: not connected');
  for (const [link, to] of [
    ['Import and export', 'import'],
    ['Settings', 'settings'],
  ]) {
    await page.locator('main').getByRole('link', { name: link }).click();
    await expect(page).toHaveURL(new RegExp(`#/${to}$`));
    await open(page, 'privacy');
  }
});
test.describe('while the other screens are still loading', () => {
  // Without the part that keeps ExFin for offline use, because it would load the file too. Private windows can refuse it as well.
  test.beforeEach(({ page }) =>
    page.addInitScript(() => {
      ServiceWorkerContainer.prototype.register = () => Promise.reject(new Error('refused'));
    }),
  );
  const file = '**/assets/screens-*.js';
  test('the first screen works before they arrive', async ({ page }) => {
    let send = () => {};
    const held = new Promise<void>(f => (send = f));
    await page.route(file, async r => {
      await held;
      await r.continue();
    });
    await page.goto('/', { waitUntil: 'commit' }); // Safari's "loaded" also waits for this file
    await page.getByLabel('Main currency').selectOption('GBP');
    await page.getByRole('button', { name: 'Start', exact: true }).click();
    await page.getByRole('button', { name: 'Add transaction' }).filter({ visible: true }).click();
    // Not by its words alone: after a slow start, the first opening screen is still fading away here, without a role.
    const opening = page.getByRole('status').filter({ hasText: 'Opening ExFin…' });
    await expect(opening).toBeVisible();
    send();
    await expect(dlg(page).getByLabel('Amount')).toBeVisible(); // what was pressed too early still happens
    await expect(opening).toHaveCount(0);
  });
  // Their styles come with the first file. For that one, see "a file that does not arrive at the start".
  test('says so when their code did not arrive, and keeps what was done', async ({ page }) => {
    await page.route(file, r => r.fulfill({ status: 503, contentType: 'text/plain', body: 'x' }));
    await page.goto('/');
    await page.getByLabel('Main currency').selectOption('GBP');
    await page.getByRole('button', { name: 'Start', exact: true }).click();
    await expect(page.getByText('ExFin could not load completely.')).toBeVisible();
    await page.unroute(file);
    // The files are fetched first, and then the page is loaded anew. This tells the new one from the old.
    await page.evaluate(() => void ((window as any).before = true));
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByText('ExFin could not load completely.')).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => !(window as any).before).catch(() => false)).toBe(true);
    await addAccount(page, 'Bank', '42');
    await expect(page.locator('main')).toContainText('£42.00');
  });
});
test('a notification says the same few words, and is closed only while someone is using ExFin', async ({
  page,
  context,
}) => {
  test.skip(
    ['iphone-webkit', 'android-device'].includes(test.info().project.name),
    'Only Chrome on a computer does it.',
  );
  await context.grantPermissions(['notifications']);
  await page.goto('/');
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => 1));
  const c = await context.newCDPSession(page),
    found = new Promise<string>(done =>
      c.on(
        'ServiceWorker.workerRegistrationUpdated',
        e => e.registrations[0] && done(e.registrations[0].registrationId),
      ),
    );
  await c.send('ServiceWorker.enable');
  const registrationId = await found,
    send = () =>
      c.send('ServiceWorker.deliverPushMessage', { origin: 'http://localhost:5198', registrationId, data: '' }),
    worker = context.serviceWorkers()[0];
  // Writes down what ExFin asks for. What stays on screen after that is up to the computer: Chrome on a Mac sometimes
  // reports a notification as gone that nobody closed, also with no other browser open.
  await worker.evaluate(() => {
    const self = globalThis as any,
      show = self.registration.showNotification,
      close = self.Notification.prototype.close;
    self.did = [];
    self.registration.showNotification = async function (title: string, o: any) {
      await show.call(this, title, o);
      self.did.push(`${title}: ${o.body} (${o.tag}${o.silent ? ', silent' : ''}${o.renotify ? ', again' : ''})`);
    };
    // Whether the window has the focus is up to the computer too, so say it here.
    self.inUse = true;
    Object.defineProperty(self.WindowClient.prototype, 'focused', { get: () => self.inUse });
    self.Notification.prototype.close = function () {
      self.did.push('closed');
      return close.call(this);
    };
  });
  const did = () => worker.evaluate(() => (globalThis as any).did as string[]),
    says = 'ExFin: There is something new in the bills you share.';
  await page.evaluate(() => {
    navigator.serviceWorker.addEventListener('message', e => (document.title = e.data));
  });
  await send();
  await expect(page).toHaveTitle('news');
  await expect.poll(did).toEqual([`${says} (news, silent)`, 'closed']);
  // On a computer the window can be in sight while someone works in another: it fetches the change, and this stays.
  await worker.evaluate(() => void ((globalThis as any).inUse = false));
  await page.evaluate(() => (document.title = 'x'));
  await send();
  await expect(page).toHaveTitle('news');
  await expect.poll(async () => (await did()).slice(2)).toEqual([`${says} (news, again)`]);
  await worker.evaluate(() => void (globalThis as any).did.pop());
  // ExFin is not on screen: they stay. The second takes the place of the first, because it has the same tag.
  await page.goto('about:blank');
  await expect
    .poll(() => worker.evaluate(async () => (await (globalThis as any).clients.matchAll({ type: 'window' })).length))
    .toBe(0);
  await send();
  await send();
  await expect.poll(async () => (await did()).slice(2)).toEqual([`${says} (news, again)`, `${says} (news, again)`]);
  await page.waitForTimeout(300);
  expect((await did()).length).toBe(4);
  // A time this device asked to be woken at has passed: a reminder, once. The one of tomorrow stays.
  const times = (at?: number[]) =>
    worker.evaluate(async at => {
      const c = await caches.open('wake');
      if (at) await c.put('./at', new Response(JSON.stringify(at)));
      return (await (await c.match('./at'))!.json()) as number[];
    }, at);
  const tomorrow = Date.now() + 86_400_000;
  await times([Date.now() - 60_000, tomorrow]);
  await send();
  await expect
    .poll(async () => (await did()).slice(4))
    .toEqual(['ExFin: You have a reminder. Open ExFin to see it. (reminder, again)']);
  expect(await times()).toEqual([tomorrow]);
  await send();
  await expect.poll(async () => (await did()).slice(5)).toEqual([`${says} (news, again)`]);
});
test('help: opens before setting up, finds topics, and leads to the pages', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'How it works' }).click();
  await expect(page.getByRole('heading', { name: 'Help', level: 1 })).toBeVisible();
  await page.locator('summary', { hasText: 'Split a bill' }).click();
  await expect(page.getByText('ExFin does not move any money.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Go to Shared' })).toHaveCount(0); // nothing to go to yet
  await page.getByRole('link', { name: 'Back', exact: true }).click();
  await start(page);
  await open(page, 'help/backup');
  const topic = page.locator('#help-backup');
  await expect(topic).toContainText('the newest seven are kept');
  await expect(topic.getByText('Backup and restore')).toBeInViewport();
  await page.getByLabel('Search help').fill('lost phone');
  await expect(page.locator('.topic')).toHaveCount(1);
  await expect(page.getByText('the lost phone is shut out')).toBeVisible();
  await page.getByRole('link', { name: 'Go to Account' }).click();
  await expect(page).toHaveURL(/#\/account$/);
  await open(page, 'help');
  await page.getByLabel('Search help').fill('zebra');
  await expect(page.getByText('Nothing found.')).toBeVisible();
});
test('basic view: hides the advanced pages and brings them back, without losing anything', async ({
  page,
  isMobile,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Start' }).click();
  await expect(page.getByRole('heading', { name: 'Welcome to ExFin' })).toBeVisible();
  await addAccount(page, 'Bank', '10');
  const menu = async () => {
    if (isMobile) await open(page, 'more');
    return isMobile ? page.locator('main .morelist') : page.getByRole('navigation', { name: 'Main' }).first();
  };
  await expect(await menu()).toContainText('Budgets');
  for (const x of ['Investments', 'Forecast', 'Retirement', 'Rules']) await expect(await menu()).not.toContainText(x);
  const d = await newTx(page);
  await expect(d.getByRole('button', { name: 'Loan', exact: true })).toBeVisible();
  await expect(d.getByRole('button', { name: 'Investment', exact: true })).toHaveCount(0);
  await d.getByRole('button', { name: 'Close' }).click();
  await open(page, 'settings');
  await page.getByRole('button', { name: 'Everything' }).click();
  await expect(await menu()).toContainText('Investments');
  await open(page, 'accounts');
  await expect(page.locator('main')).toContainText('Bank');
});
/**
 * A server of its own that can go away, and has two versions of ExFin: this one, and an older one. The older one is the
 * same program under other file names, which is what a version is to the browser.
 */
async function releases() {
  const { existsSync, readFileSync } = await import('node:fs'),
    { createServer } = await import('node:http'),
    types: Record<string, string> = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml' },
    now = { older: true, up: true },
    server = createServer((q, r) => {
      if (!now.up) return void q.socket.destroy();
      const { pathname } = new URL(q.url!, 'http://x');
      if (pathname === '/api/me') {
        r.writeHead(200, { 'Content-Type': 'application/json' });
        return void r.end('{"ready":false,"user":null}');
      }
      let name = pathname.slice(1) || 'index.html';
      if (now.older) name = name.replace(/(index|screens)-0/, '$1-');
      if (!existsSync(`dist/${name}`)) return void r.writeHead(404).end();
      const body = readFileSync(`dist/${name}`),
        kind = name.split('.').pop()!;
      r.writeHead(200, { 'Content-Type': types[kind] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' });
      if (!now.older || !/^(html|js)$/.test(kind)) return void r.end(body);
      r.end(
        String(body)
          .replace(/\b(index|screens)-(?=[\w-]+\.js)/g, '$1-0')
          .replace("CACHE = 'exfin-", "CACHE = 'exfin-0"),
      );
    });
  await new Promise<void>(done => server.listen(0, 'localhost', done));
  return {
    now,
    at: `http://localhost:${(server.address() as { port: number }).port}/`,
    stop: () => {
      server.close();
      server.closeAllConnections();
    },
  };
}
/** Which of the two versions of `releases` a page shows. */
const shown = (p: Page) =>
  p.evaluate(() => ([...document.scripts].some(s => s.src.includes('/index-0')) ? 'older' : 'newer'));
test('closed completely: opens without a connection, and then finds a new version', async ({
  playwright,
  browserName,
}) => {
  test.skip(test.info().project.name === 'android-device', 'There is only one Chrome there, and it stays open.');
  test.setTimeout(90_000);
  // Safari's engine once opened ExFin only from the server after this, and did not look for new versions any more.
  const { mkdtempSync, rmSync } = await import('node:fs'),
    dir = mkdtempSync(`${(await import('node:os')).tmpdir()}/exfin-`),
    { channel, viewport, userAgent, isMobile, hasTouch } = test.info().project.use,
    site = await releases(),
    opened = async (then: (p: Page) => Promise<unknown>) => {
      const c = await playwright[browserName].launchPersistentContext(dir, {
        ...{ channel, viewport, userAgent, isMobile, hasTouch },
        locale: 'en-GB',
      });
      try {
        const p = c.pages()[0] ?? (await c.newPage());
        await p.goto(site.at);
        await then(p);
      } finally {
        await c.close();
      }
    },
    kept = (p: Page) => expect(p.getByText('£42.00').filter({ visible: true }).first()).toBeVisible();
  try {
    await opened(async p => {
      await start(p, 'GBP', site.at);
      await addAccount(p, 'Bank', '42');
      await p.evaluate(() => navigator.serviceWorker.ready.then(() => 1));
      await p.waitForTimeout(1000);
      expect(await shown(p)).toBe('older');
    });
    site.now.up = false;
    await opened(async p => {
      await kept(p);
      // And away and back, while the offline part still runs.
      await p.goto('about:blank');
      await p.goto(site.at);
      await kept(p);
    });
    Object.assign(site.now, { up: true, older: false });
    await opened(async p => {
      await kept(p);
      const offer = p.getByText('A new version of ExFin is ready.');
      // Safari takes the page that comes first: the one that is kept, or the newer one from the server.
      if ((await shown(p)) === 'older') {
        await expect(offer).toBeVisible({ timeout: 20_000 });
        await p.getByRole('button', { name: 'Update', exact: true }).click();
      } else expect(/Chrom/.test(await p.evaluate(() => navigator.userAgent))).toBe(false);
      await expect.poll(() => shown(p).catch(() => ''), { timeout: 15_000 }).toBe('newer');
      // From now on, this one is kept.
      await expect
        .poll(() => p.evaluate(async () => (await (await fetch('./')).text()).includes('/index-0')).catch(() => true), {
          timeout: 20_000,
        })
        .toBe(false);
      await kept(p);
      await expect(offer).toHaveCount(0);
    });
  } finally {
    site.stop();
    rmSync(dir, { recursive: true, force: true });
  }
});
test('a page that is newer than the version kept for offline use takes that one’s place by itself', async ({
  page,
}) => {
  test.skip(test.info().project.name === 'android-device', 'The phone does not reach this server.');
  const site = await releases(),
    offer = page.getByText('A new version of ExFin is ready.');
  try {
    await start(page, 'GBP', site.at);
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => 1));
    await page.waitForTimeout(1000);
    site.now.older = false;
    // The offline part leaves an address with this mark to the server, as when someone returns from Google.
    let offered = 0;
    await page.exposeFunction('sawOffer', () => offered++);
    await page.addInitScript(() => {
      new MutationObserver(() => {
        if (document.body?.innerText.includes('A new version of ExFin is ready.')) (window as any).sawOffer();
      }).observe(document, { childList: true, subtree: true });
    });
    await page.goto(`${site.at}?from=google`);
    await expect(page.getByRole('heading', { name: 'Welcome to ExFin' })).toBeVisible();
    expect(await shown(page)).toBe('newer');
    // Not by asking for the page: that goes through the older worker, and with this tool attached Chrome can lose a change of
    // workers when a question comes just while the older one stops. In plain Chrome that did not happen in 500 tries.
    const waits = () =>
      page.evaluate(async () => {
        const r = (await navigator.serviceWorker.getRegistration())!;
        return !!(r.installing || r.waiting) || r.active!.state !== 'activated' || (await caches.keys()).length < 2;
      });
    await expect.poll(waits, { timeout: 20_000 }).toBe(false);
    expect(await page.evaluate(async () => (await (await fetch('./')).text()).includes('/index-0'))).toBe(false);
    await page.waitForTimeout(1000);
    await expect(offer).toHaveCount(0);
    expect(offered).toBe(0);
    await page.goto('about:blank');
    await page.goto(site.at);
    await expect(page.getByRole('heading', { name: 'Welcome to ExFin' })).toBeVisible();
    expect(await shown(page)).toBe('newer');
    await expect(offer).toHaveCount(0);
  } finally {
    site.stop();
  }
});
test('says so when a new version took over before the page noticed', async ({ page }) => {
  await start(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  // What the browser has stored for the next opening is another version than the one on screen.
  const swap = (to: string) =>
    page.evaluate(async to => {
      const c = await caches.open((await caches.keys()).find(k => k.startsWith('exfin-'))!),
        html = await (await c.match('./'))!.text(),
        w = window as any;
      w.real ??= html;
      const body = to ? html.replace(/index-[\w-]+\.js/g, to) : w.real;
      await c.put('./', new Response(body, { headers: { 'Content-Type': 'text/html' } }));
      navigator.serviceWorker.dispatchEvent(new Event('controllerchange'));
    }, to);
  await swap('');
  await page.waitForTimeout(500);
  await expect(page.getByText('A new version of ExFin is ready.')).toHaveCount(0);
  await swap('index-newer.js');
  await expect(page.getByText('A new version of ExFin is ready.')).toBeVisible();
  await swap('');
  await page.getByRole('button', { name: 'Update' }).click();
  await expect(page.getByText('A new version of ExFin is ready.')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Welcome to ExFin' })).toBeVisible();
});
test('every press counts: a hand that moves, a form just closed, a message in the way', async ({ page, isMobile }) => {
  await start(page);
  const at = () => new URL(page.url()).hash;
  if (!isMobile) {
    // The mouse moves a little while it is down. The browser must not take that for dragging the link.
    const links = page.locator('nav.side a'),
      n = await links.count(),
      lost: string[] = [];
    expect(n).toBeGreaterThan(20);
    for (let i = 1; i < n; i++) {
      await open(page, 'home');
      await links.nth(i).scrollIntoViewIfNeeded();
      const b = (await links.nth(i).boundingBox())!;
      await page.mouse.move(b.x + 60, b.y + b.height / 2);
      await page.mouse.down();
      await page.mouse.move(b.x + 66, b.y + b.height / 2, { steps: 3 });
      await page.mouse.up();
      // On a busy computer the new address can take a moment. A press that was lost never brings one.
      await page
        .waitForFunction(() => location.hash !== '#/home', null, { timeout: 1000 })
        .catch(async () => lost.push((await links.nth(i).textContent())!));
    }
    expect(lost).toEqual([]);
  }
  // The menu is pressed at once after a form closes, before the browser has taken its step back.
  for (const ms of [0, 3, 10]) {
    await open(page, isMobile ? 'more' : 'accounts');
    await newTx(page);
    await page.evaluate(
      async ([ms, menu]) => {
        document.querySelector<HTMLElement>('dialog[open] [aria-label="Close"]')!.click();
        while (document.querySelector('dialog[open]')) await new Promise(r => setTimeout(r));
        if (ms) await new Promise(r => setTimeout(r, ms));
        [...document.querySelectorAll<HTMLElement>(menu)].find(x => x.textContent === 'Settings')!.click();
      },
      [ms, isMobile ? '.morelist button' : 'nav.side a'] as const,
    );
    await page.waitForTimeout(400);
    expect(at(), `${ms} ms after closing`).toBe('#/settings');
  }
  // What lies under a message can still be pressed.
  await addAccount(page, 'Bank', '10');
  await expect(page.getByText('Account added.')).toBeVisible();
  expect(
    await page.evaluate(() => {
      const b = document.querySelector('.toast')!.getBoundingClientRect();
      return !!document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)?.closest('.toasts');
    }),
  ).toBe(false);
});
test('a press counts when the form moves under the finger', async ({ page }) => {
  await start(page);
  const iPhone = await page.evaluate(() => /iPhone/.test(navigator.userAgent)),
    add = dlg(page).getByRole('button', { name: 'Add person' }),
    /** Moves the form up during the press, as a phone's keyboard does. */
    press = async (how: { off?: number; covered?: boolean; renamed?: boolean; clicked?: boolean } = {}) => {
      const button = (await add.elementHandle())!, // also when its name changes
        b = (await button.boundingBox())!,
        [x, y] = [b.x + 20, b.y + b.height / 2],
        shift = () =>
          button.evaluate((el, how) => {
            el.closest('dialog')!.style.transform = 'translateY(-90px)';
            if (how.renamed) el.firstChild!.textContent = 'Something else';
            if (!how.covered) return;
            const over = document.createElement('div');
            over.id = 'over';
            over.style.cssText = 'position:absolute;inset:0;z-index:9';
            el.closest('dialog')!.append(over);
          }, how),
        // An iPhone drops such a tap, so ExFin gets only the touch.
        touch = (type: string, dx: number) =>
          button.evaluate(
            (el, [type, x, y]) => {
              const p = { clientX: x, clientY: y, target: el };
              el.dispatchEvent(
                Object.assign(new Event(type, { bubbles: true, cancelable: true }), {
                  touches: type === 'touchend' ? [] : [p],
                  changedTouches: [p],
                }),
              );
            },
            [type, x + dx, y] as const,
          );
      if (iPhone) await touch('touchstart', 0);
      else {
        await page.mouse.move(x, y);
        await page.mouse.down();
      }
      await shift();
      if (iPhone) {
        await touch('touchend', how.off ?? 0);
        // Or it does make a click, on what is there now.
        if (how.clicked) await page.mouse.click(x, y);
      } else {
        if (how.off) await page.mouse.move(x + how.off, y);
        await page.mouse.up();
      }
      await page.waitForTimeout(500);
    },
    form = async (name: string) => {
      await page.reload();
      await open(page, 'people');
      await page.locator('main').getByRole('button', { name: 'Add person' }).click();
      await dlg(page).getByLabel('Name').fill(name);
      // On a phone the keyboard moves the form as well: wait until that is over.
      await page.waitForTimeout(test.info().project.name === 'android-device' ? 1200 : 250);
    };
  await form('Asha');
  await press();
  await expect(dlg(page)).toBeHidden();
  await expect(page.locator('main').getByText('Asha', { exact: true })).toHaveCount(1);
  if (iPhone) {
    await form('Chitra');
    await press({ clicked: true });
    await expect(dlg(page)).toBeHidden();
    await expect(page.locator('main').getByText('Chitra', { exact: true })).toHaveCount(1);
  }
  // Let go elsewhere, covered, or not the same button any more: not pressed.
  for (const how of [{ off: 60 }, { covered: true }, { renamed: true }]) {
    await form('Bala');
    await press(how);
    await expect(dlg(page), JSON.stringify(how)).toBeVisible();
  }
});
test('what only screen readers read never lies over a button', async ({ page }) => {
  await start(page);
  await restore(page, sample(40));
  const bad: string[] = [];
  for (const p of PAGES) {
    await open(page, p);
    await page.waitForTimeout(100);
    const over = await page.evaluate(() =>
      [...document.querySelectorAll('.sr')]
        .filter(e => {
          e.scrollIntoView({ block: 'center' });
          const r = document.createRange();
          r.selectNodeContents(e);
          return [...r.getClientRects(), e.getBoundingClientRect()].some(b =>
            [0.1, 0.5, 0.9].some(k => document.elementFromPoint(b.x + b.width * k, b.y + b.height * k) === e),
          );
        })
        .map(e => e.textContent || e.outerHTML.slice(0, 60)),
    );
    if (over.length) bad.push(`${p}: ${over}`);
  }
  expect(bad).toEqual([]);
});
test('pressing Save twice saves once', async ({ page }) => {
  test.slow();
  await start(page);
  await addAccount(page, 'Broker', '1000', { type: 'Investment' });
  const d = dlg(page),
    twice = async (add: string, fill: () => Promise<void>, found: string, at: string, save = add) => {
      await open(page, at);
      await page.locator('main').getByRole('button', { name: add, exact: true }).first().click();
      await fill();
      // Both presses in one go, faster than any form can close.
      await d.getByRole('button', { name: save, exact: true }).evaluate((b: HTMLElement) => {
        b.click();
        b.click();
      });
      await expect(d).toBeHidden();
      await page.waitForFunction(() => !history.state?.dialog);
      await open(page, 'home');
      await open(page, at);
      await expect(page.locator('main li').filter({ hasText: found }), add).toHaveCount(1);
    },
    name = (n: string) => () => d.getByLabel('Name').first().fill(n);
  await twice('Add account', name('Twice bank'), 'Twice bank', 'accounts');
  await twice('Add person', name('Twice person'), 'Twice person', 'people');
  await twice('Add tag', name('Twice tag'), 'Twice tag', 'tags');
  for (const what of ['group', 'activity'])
    await twice(
      `Add ${what}`,
      async () => {
        await name(`Twice ${what}`)();
        await person(page, 'Sam');
      },
      `Twice ${what}`,
      'shared',
    );
  await twice(
    'Add holding',
    async () => {
      await d.getByLabel('Name or symbol').fill('TWICE');
      await d.getByLabel('Quantity').fill('2');
      await d.getByLabel(/^Price/).fill('3');
    },
    'TWICE2 ×',
    'investments',
  );
  await open(page, 'accounts');
  await page.getByRole('button', { name: /^Twice bank/ }).click();
  await page.getByRole('button', { name: 'Correct balance' }).click();
  await d.getByLabel('Actual balance').fill('1200');
  await d.getByRole('button', { name: 'Save correction' }).evaluate((b: HTMLElement) => {
    b.click();
    b.click();
  });
  await expect(d).toBeHidden();
  await expect(page.locator('main').getByText('Balance correction')).toHaveCount(1);
});
test('on a phone no button stays lit after a tap, and what gets the focus is not under the bar', async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, 'only phones have the bar');
  await start(page);
  await open(page, 'settings');
  const under = await page.evaluate(async () => {
    const top = document.querySelector('nav.tabs')!.getBoundingClientRect().top,
      out: string[] = [];
    for (const e of document.querySelectorAll<HTMLElement>('main button, main select, main input')) {
      const hidden = async () => {
        e.scrollIntoView({ block: 'nearest' });
        await new Promise(requestAnimationFrame);
        const b = e.getBoundingClientRect();
        return b.height && b.bottom > top + 1;
      };
      // A page that is still filling can move just then. What is really under the bar still is a moment later.
      if ((await hidden()) && (await new Promise(r => setTimeout(r, 400)), await hidden()))
        out.push(e.textContent || e.tagName);
    }
    return out;
  });
  expect(under).toEqual([]);
  // All choices of a bar are in sight, also with larger text.
  for (const size of ['', '21px']) {
    await page.evaluate(s => (document.documentElement.style.fontSize = s), size);
    for (const p of ['forecast', 'notices', 'insights', 'transactions']) {
      await open(page, p);
      await expect(page.locator('main h1').first()).toBeVisible();
      const cut = await page
        .locator('main .seg')
        .evaluateAll(all => all.filter(s => s.scrollWidth > s.clientWidth + 1).map(s => s.textContent));
      expect(cut, `${p} ${size}`).toEqual([]);
    }
  }
  await page.evaluate(() => (document.documentElement.style.fontSize = ''));
  // Every look for a mouse over something is kept from phones.
  const loose = await page.evaluate(() => {
    const out: string[] = [],
      walk = (rules: CSSRuleList) => {
        for (const r of rules) {
          if (r instanceof CSSMediaRule && /hover/.test(r.conditionText)) continue;
          if (r instanceof CSSStyleRule && /:hover/.test(r.selectorText) && !/fab/.test(r.selectorText))
            out.push(r.selectorText);
          if ('cssRules' in r) walk(r.cssRules as CSSRuleList);
        }
      };
    for (const s of document.styleSheets) walk(s.cssRules);
    return out;
  });
  expect(loose).toEqual([]);
});
test('an iPhone gets a start picture that fits its screen, with the coin where the opening screen has it', async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, 'for phones');
  await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: false, configurable: true }));
  let go = () => {};
  const held = new Promise<void>(done => (go = done));
  await page.route(/assets\/index-[\w-]+\.js/, async r => {
    await held;
    await r.continue();
  });
  await page.goto('/', { waitUntil: 'commit' });
  const logo = page.locator('.splash .logo');
  // It breathes: its size changes a little all the time, its middle does not.
  await expect.poll(async () => (await logo.boundingBox())?.width).toBeGreaterThan(60);
  // How far the logo is from the middle of what the page has.
  const off = await logo.evaluate(el => {
    const b = el.getBoundingClientRect();
    return [b.x + b.width / 2 - innerWidth / 2, b.y + b.height / 2 - innerHeight / 2];
  });
  go();
  const link = page.locator('link[rel="apple-touch-startup-image"]');
  await expect(link).toHaveAttribute('href', /^data:image\/png/);
  const got = await link.evaluate(async (el, [x, y]) => {
    const img = new Image();
    img.src = (el as HTMLLinkElement).href;
    await img.decode();
    const c = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height }).getContext(
      '2d',
      { willReadFrequently: true },
    )!;
    c.drawImage(img, 0, 0);
    const r = devicePixelRatio,
      [w, h] = [Math.min(screen.width, screen.height), Math.max(screen.width, screen.height)],
      /** The colour at a place of the logo, whose drawing is 512 wide. */
      at = (px: number, py: number) => [
        ...c.getImageData((w / 2 + x + ((px - 256) / 512) * 72) * r, (h / 2 + y + ((py - 256) / 512) * 72) * r, 1, 1)
          .data,
      ];
    return {
      size: [img.width, img.height],
      want: [Math.floor(w * r), Math.floor(h * r)],
      corner: [...c.getImageData(0, 0, 1, 1).data],
      coin: [at(140, 256), at(256, 372)],
      beside: [at(108, 256), at(256, 404)],
      slice: at(320, 200),
    };
  }, off);
  expect(got.size).toEqual(got.want);
  const green = [0, 79, 70, 255],
    white = [242, 247, 245, 255];
  expect(got.corner).toEqual(green);
  expect(got.coin).toEqual([white, white]);
  expect(got.beside).toEqual([green, green]);
  expect(got.slice).toEqual([253, 191, 104, 255]);
  // In the installed app there is nothing to add any more.
  await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Set up in a moment' })).toBeVisible();
  await page.waitForTimeout(1300);
  await expect(link).toHaveCount(0);
});
test('a form whose first button is not ready yet puts no frame around the X', async ({ page }) => {
  await start(page);
  await open(page, 'security');
  await page.getByRole('button', { name: 'Get my recovery words' }).click();
  await expect(page.getByRole('dialog', { name: 'Your recovery words' })).toBeVisible();
  const close = page.getByRole('dialog').getByRole('button', { name: 'Close' });
  await expect(close).toBeVisible();
  await expect(close).not.toBeFocused();
  // Still inside the form, so the keyboard goes on from there.
  expect(await page.evaluate(() => !!document.activeElement?.closest('dialog'))).toBe(true);
});
test('a held button opens what it says, whether the menu would come before the finger lifts or after', async ({
  page,
}) => {
  await start(page);
  test.skip(await page.evaluate(() => /iPhone/.test(navigator.userAgent)), 'an iPhone does this by itself');
  // Android brings up its menu while the finger rests, Windows once it is lifted.
  for (const order of [
    ['pointerdown', 'contextmenu', 'pointerup'],
    ['pointerdown', 'pointerup', 'contextmenu'],
  ]) {
    await open(page, 'home');
    const told = await page
      .locator('main')
      .getByRole('button', { name: 'Add an account' })
      .evaluate(async (el, order) => {
        const b = el.getBoundingClientRect(),
          o = {
            bubbles: true,
            cancelable: true,
            isPrimary: true,
            clientX: b.x + 9,
            clientY: b.y + 9,
            pointerType: 'touch',
          };
        let clicks = 0,
          menus = 0;
        const count = () => clicks++;
        addEventListener('click', count);
        for (const type of order) {
          if (el.dispatchEvent(new PointerEvent(type, o)) && type === 'contextmenu') menus++;
          await new Promise(r => setTimeout(r, 60));
        }
        removeEventListener('click', count);
        return { clicks, menus };
      }, order);
    expect(told, order.join()).toEqual({ clicks: 1, menus: 0 });
    await expect(dlg(page)).toBeVisible();
    await dlg(page).getByRole('button', { name: 'Close' }).click();
    await expect(dlg(page)).toHaveCount(0);
  }
});
test('a button that is held a little longer opens what it says, without a menu for websites', async ({
  page,
  context,
  browserName,
  isMobile,
}) => {
  await start(page);
  test.skip(browserName !== 'chromium' || !isMobile, 'only Chrome can be given a real long press');
  test.skip(test.info().project.name === 'android-device', 'on a phone it takes a real finger: see tests/README.md');
  test.skip(await page.evaluate(() => /iPhone/.test(navigator.userAgent)), 'an iPhone does this by itself');
  const at = () => page.evaluate(() => location.hash),
    cdp = await context.newCDPSession(page),
    hold = async (what: Locator, duration = 900) => {
      const b = (await what.boundingBox())!;
      await cdp.send('Input.synthesizeTapGesture', {
        x: b.x + b.width / 2,
        y: b.y + b.height / 2,
        duration,
        gestureSourceType: 'touch',
      });
    };
  await page.evaluate(() => {
    const seen: string[] = [],
      all: string[] = [];
    Object.assign(window, { seen, all });
    addEventListener('click', e => seen.push((e.target as Element).closest('a, button')?.textContent?.trim() ?? ''));
    addEventListener('contextmenu', e => seen.push(e.defaultPrevented ? 'no menu' : 'menu'));
    for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'contextmenu', 'dragstart', 'click'])
      addEventListener(type, e =>
        all.push(`${type} on ${(e.target as Element).tagName} at ${Math.round(e.timeStamp)}`),
      );
  });
  const seen = () => page.evaluate(() => (window as any).seen.splice(0) as string[]),
    all = () => page.evaluate(() => (window as any).all.join(', ') as string);
  await hold(page.locator('nav.tabs a', { hasText: 'More' }));
  await page.waitForTimeout(400);
  if (!(await all()).includes('contextmenu')) {
    console.log('No long press came of it on this computer, only:', await all());
    test.skip(true, 'the browser makes no long press of it on this computer');
  }
  await expect.poll(at, await all()).toBe('#/more');
  await page.waitForTimeout(400);
  expect(await seen()).toEqual(['no menu', 'More']);
  // A tile, and a short tap right after it: one press each.
  await hold(page.locator('main button', { hasText: 'Settings' }));
  await expect.poll(at).toBe('#/settings');
  await hold(page.locator('nav.tabs a', { hasText: 'Home' }), 60);
  await expect.poll(at).toBe('#/home');
  await page.waitForTimeout(400);
  expect(await seen()).toEqual(['no menu', 'Settings', 'Home']);
  // A button that opens a form.
  await hold(page.getByRole('button', { name: 'Add transaction' }).last());
  await expect(page.getByRole('dialog')).toBeVisible();
  // A text box keeps the phone's own menu, for pasting.
  await seen();
  await hold(page.getByRole('dialog').locator('input').first());
  await page.waitForTimeout(300);
  expect(await seen()).not.toContain('no menu');
});
test('on an iPhone a tap counts even when iOS makes no click of it, and never counts twice', async ({
  page,
  isMobile,
}) => {
  await start(page);
  test.skip(!isMobile || !(await page.evaluate(() => /iPhone/.test(navigator.userAgent))), 'only iPhones drop taps');
  const at = () => new URL(page.url()).hash;
  // A touch just after scrolling only stops the page. On a busy phone the page can still be moving after a fixed time.
  await page.evaluate(() => {
    (window as any).rested = () =>
      new Promise<void>(done => {
        let timer = 0;
        const again = () => {
          clearTimeout(timer);
          timer = window.setTimeout(() => {
            removeEventListener('scroll', again, true);
            done();
          }, 250);
        };
        addEventListener('scroll', again, true);
        again();
      });
  });
  /** Only the touch, as ExFin gets it when iOS drops the tap. */
  const touch = async (
    text: string,
    how: { moved?: number; held?: number; scrolled?: boolean; marked?: boolean } = {},
  ) => {
    await page.evaluate(
      async ([text, moved, held, scrolled, marked]) => {
        const el = [...document.querySelectorAll<HTMLElement>('button, nav.tabs a')].find(
          x => x.textContent!.trim() === text,
        )!;
        el.scrollIntoView({ block: 'center' });
        await (window as any).rested();
        const b = el.getBoundingClientRect(),
          send = (type: string, y: number) => {
            const p = { clientX: b.x + 20, clientY: b.y + 10 + y, target: el },
              e = new Event(type, { bubbles: true, cancelable: true });
            Object.assign(e, { touches: type === 'touchend' ? [] : [p], changedTouches: [p] });
            el.dispatchEvent(e);
          };
        if (scrolled) document.dispatchEvent(new Event('scroll'));
        send('touchstart', 0);
        if (held) await new Promise(r => setTimeout(r, held));
        if (marked) {
          el.style.setProperty('user-select', 'text');
          el.style.setProperty('-webkit-user-select', 'text');
          getSelection()!.selectAllChildren(el);
        }
        send('touchend', moved);
      },
      [text, how.moved ?? 0, how.held ?? 0, !!how.scrolled, !!how.marked] as const,
    );
    await page.waitForTimeout(450);
  };
  await open(page, 'more');
  // Scrolling, stopping a scroll, sliding off after a while and marking words are not taps.
  await touch('Settings', { moved: 40 });
  await touch('Settings', { held: 800, moved: 40 });
  await touch('Settings', { scrolled: true });
  await touch('Settings', { held: 800, marked: true });
  // Read from the page: page.url() can be a moment behind it.
  expect(await page.evaluate(() => location.hash)).toBe('#/more');
  await page.evaluate(() => getSelection()!.removeAllRanges());
  // Short or long: iOS makes no click of a finger that rests for more than about a second.
  for (const [text, hash, held] of [
    ['Settings', '#/settings', 0],
    ['Security', '#/security', 0],
    ['Budgets', '#/budgets', 0],
    ['Settings', '#/settings', 800],
    ['Security', '#/security', 2500],
  ] as const) {
    await open(page, 'more');
    await touch(text, { held });
    await expect.poll(at).toBe(hash);
  }
  // The words beside a checkbox press it as well, so a long hold must not mark one of them.
  await open(page, 'settings');
  const label = page.locator('label:has(input[type="checkbox"])').first(),
    box = label.locator('input'),
    on = await box.isChecked();
  await label.evaluate(async el => {
    el.scrollIntoView({ block: 'center' });
    await (window as any).rested();
    const b = el.getBoundingClientRect(),
      p = { clientX: b.x + b.width / 2, clientY: b.y + b.height / 2, target: el },
      send = (type: string) =>
        el.dispatchEvent(
          Object.assign(new Event(type, { bubbles: true, cancelable: true }), {
            touches: type === 'touchend' ? [] : [p],
            changedTouches: [p],
          }),
        );
    send('touchstart');
    await new Promise(r => setTimeout(r, 1500));
    send('touchend');
  });
  await expect(box).toBeChecked({ checked: !on });
  expect(await label.evaluate(el => getComputedStyle(el).webkitUserSelect)).toBe('none');
  // A click of iOS that comes after all is left out, so nothing is pressed twice.
  await page.evaluate(() => {
    (window as any).clicks = 0;
    document.addEventListener('click', () => (window as any).clicks++, true);
  });
  await open(page, 'home');
  await touch('More');
  expect(await page.evaluate(() => (window as any).clicks)).toBe(1);
  const more = (await page.locator('nav.tabs a', { hasText: 'More' }).boundingBox())!;
  await page.mouse.click(more.x + 20, more.y + 10);
  expect(await page.evaluate(() => (window as any).clicks)).toBe(1);
  await page.waitForTimeout(1500);
  // Two quick taps, the first of them dropped: both count, in the order they were made.
  const order = await page.evaluate(async () => {
      const seen: string[] = [];
      (window as any).order = seen;
      document.addEventListener('click', e => seen.push((e.target as Element).closest('a')?.textContent ?? ''), true);
      return seen.length;
    }),
    drop = (text: string) =>
      page.locator('nav.tabs a', { hasText: text }).evaluate(el => {
        const b = el.getBoundingClientRect(),
          p = { clientX: b.x + 20, clientY: b.y + 10, target: el };
        for (const type of ['touchstart', 'touchend'])
          el.dispatchEvent(
            Object.assign(new Event(type, { bubbles: true, cancelable: true }), {
              touches: type === 'touchend' ? [] : [p],
              changedTouches: [p],
            }),
          );
      });
  expect(order).toBe(0);
  await open(page, 'home');
  await drop('History');
  await page.touchscreen.tap(more.x + 20, more.y + 10);
  await page.waitForTimeout(1000);
  expect(await page.evaluate(() => (window as any).order)).toEqual(['History', 'More']);
  await expect.poll(at).toBe('#/more');
  // iOS begins its press and gives it up.
  const home = (await page.locator('nav.tabs a', { hasText: 'Home' }).boundingBox())!;
  await drop('Home');
  await page.mouse.move(home.x + 20, home.y + 10);
  await page.mouse.down();
  await page.mouse.move(200, 200);
  await page.mouse.up();
  await expect.poll(at).toBe('#/home');
  await open(page, 'more');
  await page.waitForTimeout(1500);
  // Real taps: one press each, for a button, and for leaving a text box.
  await page.evaluate(() => ((window as any).clicks = 0));
  await page.locator('.morelist button', { hasText: 'Tags' }).tap();
  await expect.poll(at).toBe('#/tags');
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => (window as any).clicks)).toBe(1);
  await newTx(page);
  await dlg(page).getByLabel('Amount').first().tap();
  await expect(dlg(page).getByLabel('Amount').first()).toBeFocused();
  await dlg(page).getByRole('button', { name: 'Close' }).tap();
  await expect(dlg(page)).toBeHidden();
});
test('Back needs no extra press after the page was loaded again with a form open', async ({ page }) => {
  await start(page);
  await addAccount(page, 'Bank', '42');
  const back = async (to: RegExp) => {
      await page.evaluate(() => history.back());
      await expect(page).toHaveURL(to);
      await page.waitForTimeout(400); // whatever would still move
      await expect(page).toHaveURL(to);
      expect(await page.evaluate(() => history.state?.dialog)).toBeUndefined();
    },
    form = async () => {
      await open(page, 'people');
      await page.locator('main').getByRole('button', { name: 'Add person' }).click();
      await dlg(page).getByLabel('Name').fill('Asha'); // now it has its spare steps too
      expect(await page.evaluate(() => history.state.n)).toBe(3);
    };
  await form();
  await page.reload();
  await expect(page.locator('main').getByRole('button', { name: 'Add person' })).toBeVisible();
  await expect(dlg(page)).toHaveCount(0);
  await page.waitForFunction(() => !history.state?.dialog);
  await expect(page).toHaveURL(/#\/people$/);
  // Forms work as before, and Back goes to the page before.
  await page.locator('main').getByRole('button', { name: 'Add person' }).click();
  await page.evaluate(() => history.back());
  await expect(dlg(page)).toBeHidden();
  await expect(page).toHaveURL(/#\/people$/);
  await back(/#\/accounts$/);

  // Another page was opened while the form was there. Its steps lie in between.
  await form();
  await open(page, 'budgets');
  await expect(dlg(page)).toBeHidden();
  await back(/#\/people$/);
  if (await page.evaluate(() => 'navigation' in window)) {
    // Forward gets there again, one step at a time.
    for (let i = 0; i < 4; i++) {
      await page.evaluate(() => history.forward());
      await page.waitForTimeout(150);
    }
    await expect(page).toHaveURL(/#\/budgets$/);
    await back(/#\/people$/);
  }
  await back(/#\/accounts$/);
});
test('Back closes the open form, and never needs an extra press', async ({ page }) => {
  await start(page);
  await addAccount(page, 'Bank', '10');
  const back = async () => {
      await page.evaluate(() => history.back());
      await page.waitForTimeout(250);
    },
    at = () => new URL(page.url()).hash;
  await open(page, 'transactions');
  await open(page, 'shared');
  await newTx(page);
  await back();
  await expect(dlg(page)).toBeHidden();
  await expect.poll(at).toBe('#/shared');
  await newTx(page);
  await dlg(page).getByRole('button', { name: 'Close' }).click();
  await expect(dlg(page)).toBeHidden();
  await page.waitForFunction(() => !history.state?.dialog);
  await back();
  await expect.poll(at).toBe('#/transactions');
  // A confirmation that took the form's place: one Back closes it, the next leaves the page.
  await open(page, 'tags');
  await page.getByRole('button', { name: /Salary/ }).click();
  await dlg(page).getByRole('button', { name: 'Delete' }).click();
  await expect(dlg(page).getByRole('button', { name: 'Cancel' })).toBeVisible();
  await back();
  await expect(dlg(page)).toBeHidden();
  await page.waitForFunction(() => !history.state?.dialog);
  await expect.poll(at).toBe('#/tags');
  await back();
  await expect.poll(at).not.toBe('#/tags');
  // A dialog that closes and goes somewhere else.
  await open(page, 'home');
  await newTx(page);
  await dlg(page).getByLabel('Amount').fill('1');
  await dlg(page).getByLabel('Description').fill('Tea');
  await saveTx(page);
  await open(page, 'transactions');
  await page.getByRole('button', { name: /Tea/ }).click();
  await dlg(page).getByRole('button', { name: 'Make a rule' }).click();
  await expect(dlg(page).getByRole('heading', { name: /rule/i })).toBeVisible();
  await back();
  await expect(dlg(page)).toBeHidden();
  await back();
  await expect.poll(at).toBe('#/transactions');
  await expect(dlg(page)).toBeHidden();
});
test('the box being typed in is never hidden behind the buttons', async ({ page }) => {
  // About the height left above a phone keyboard. A device has its own keyboard.
  if (test.info().project.name !== 'android-device') await page.setViewportSize({ width: 390, height: 460 });
  await start(page);
  await addAccount(page, 'Bank', '10');
  const bad: string[] = [];
  const walk = async (name: string) => {
    const n = await dlg(page).locator('input:visible, textarea:visible').count();
    for (let i = 0; i < n; i++) {
      const f = dlg(page).locator('input:visible, textarea:visible').nth(i);
      if ((await f.getAttribute('type')) === 'file') continue;
      await f.evaluate(e => {
        e.closest('.sheet-body')!.scrollTop = 0;
        e.focus();
      });
      // Safari's engine scrolls a moment later, and on a slow computer that takes a while.
      const gap = await f.evaluate(async e => {
        const bar = e.closest('form')!.querySelector('.actions')!,
          until = performance.now() + 2000,
          now = () => (bar.contains(e) ? 0 : bar.getBoundingClientRect().top - e.getBoundingClientRect().bottom);
        do await new Promise(r => setTimeout(r, 60));
        while (now() < 0 && performance.now() < until);
        return now();
      });
      if (gap < 0) bad.push(`${name} ${i}: ${Math.round(gap)}`);
    }
  };
  await open(page, 'accounts');
  await page.getByRole('button', { name: 'Add account' }).click();
  await walk('account');
  await dlg(page).getByRole('button', { name: 'Close' }).click();
  await newTx(page);
  await walk('transaction');
  expect(bad).toEqual([]);
});
test('a form with something new in it asks before it closes', async ({ page }) => {
  await start(page);
  await addAccount(page, 'Bank', '10');
  await open(page, 'shared');
  const form = page.getByRole('dialog', { name: 'Add transaction' }),
    ask = page.getByRole('dialog', { name: 'Discard what you entered?' }),
    back = async () => {
      await page.evaluate(() => history.back());
      await page.waitForTimeout(250);
    },
    at = () => new URL(page.url()).hash;
  // Nothing entered, or everything taken out again: it just closes.
  await newTx(page, 'Income');
  await back();
  await expect(form).toBeHidden();
  await newTx(page);
  await form.getByLabel('Description').fill('Tea');
  await form.getByLabel('Description').fill('');
  await back();
  await expect(form).toBeHidden();
  // Back asks, and Back again goes on editing. So does the button.
  await newTx(page);
  await form.getByLabel('Description').fill('Tea');
  await back();
  await expect(ask).toBeVisible();
  await back();
  await expect(ask).toBeHidden();
  await expect(form.getByLabel('Description')).toHaveValue('Tea');
  await form.getByRole('button', { name: 'Close' }).click();
  await ask.getByRole('button', { name: 'Keep editing' }).click();
  await expect(ask).toBeHidden();
  await page.waitForTimeout(250);
  await back();
  await ask.getByRole('button', { name: 'Discard' }).click();
  await expect(form).toBeHidden();
  await page.waitForFunction(() => !history.state?.dialog);
  await expect.poll(at).toBe('#/shared');
  await back();
  await expect.poll(at).toBe('#/accounts');
  // A choice from a list counts too, and saving does not ask.
  await newTx(page);
  await form.getByLabel('Tags').click();
  await form.getByRole('button', { name: 'Health' }).click();
  await page.keyboard.press('Escape');
  await expect(ask).toBeVisible();
  await ask.getByRole('button', { name: 'Keep editing' }).click();
  await expect(ask).toBeHidden();
  await form.getByLabel('Amount').fill('5');
  await form.getByRole('button', { name: 'Add transaction' }).click();
  await expect(dlg(page)).toHaveCount(0);
  await open(page, 'transactions');
  await expect(page.locator('main')).toContainText('£5.00');
});
test('pressing Escape again and again never loses what was entered', async ({ page }) => {
  await start(page);
  await addAccount(page, 'Bank', '10');
  await newTx(page);
  const form = page.getByRole('dialog', { name: 'Add transaction' });
  await form.getByLabel('Description').click();
  await page.keyboard.type('Tea');
  for (let i = 0; i < 15; i++) {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(100);
    await expect(form).toBeVisible();
  }
  await expect(form.getByLabel('Description')).toHaveValue('Tea');
});
test('pressing a suggestion chooses it', async ({ page }) => {
  await start(page);
  await addAccount(page, 'Bank', '10');
  for (const name of ['Ana', 'Bo']) {
    await open(page, 'people');
    await page.getByRole('button', { name: 'Add person' }).click();
    await dlg(page).getByLabel('Name').fill(name);
    await dlg(page).getByRole('button', { name: 'Add person' }).click();
    await expect(dlg(page)).toBeHidden();
  }
  const d = await newTx(page, 'Shared bill');
  await d.getByLabel('Add a person').click();
  await d.getByRole('button', { name: 'Bo', exact: true }).click();
  await expect(d.getByRole('button', { name: 'Remove Bo' })).toBeVisible();
  await d.getByLabel('Tags').click();
  await d.getByRole('button', { name: 'Health' }).click();
  await expect(d.getByRole('button', { name: 'Remove Health' })).toBeVisible();
});
test('every page can be reached from the phone menu', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Computers show every page in the sidebar.');
  await start(page);
  for (const name of [
    'Accounts',
    'Budgets',
    'Insights',
    'Repeating',
    'Forecast',
    'Investments',
    'Retirement',
    'Rules',
    'Tags',
    'Import and export',
    'Backup',
    'Settings',
  ]) {
    await open(page, 'more');
    await page.locator('main').getByRole('button', { name, exact: true }).click();
    await expect(page.locator('h1')).toHaveText(name);
  }
});
const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0 Mobile/15E148 Safari/604.1';
const asIphone = (page: Page, installed: boolean) =>
  page.addInitScript(
    ([ua, standalone]) => {
      Object.defineProperty(navigator, 'userAgent', { get: () => ua });
      Object.defineProperty(navigator, 'standalone', { get: () => standalone });
      Object.assign(navigator, {
        canShare: () => true,
        share: async (x: ShareData) => {
          (window as any).shared = x.files!.map(f => [f.name, f.size]);
          if ((window as any).cancel) throw new DOMException('', 'AbortError');
        },
      });
    },
    [IPHONE, installed] as const,
  );
test('iPhone: says to install before adding data, as the installed app starts empty', async ({ page }, info) => {
  test.skip(info.project.name === 'android-device', 'pretends to be an iPhone');
  await asIphone(page, false);
  await page.goto('/');
  await expect(page.locator('main')).toContainText('install ExFin first');
  await page.getByRole('button', { name: 'Start' }).click();
  await expect(page.getByRole('heading', { name: 'Welcome to ExFin' })).toBeVisible();
  await restore(page, sample());
  await open(page, 'settings');
  await expect(page.locator('main')).toContainText('The installed app starts empty.');
  await page.getByRole('link', { name: 'Go to Backup' }).click();
  await expect(page.getByRole('button', { name: 'Download backup' })).toBeVisible();
});
test('iPhone app: the bar above the keyboard never hides the buttons', async ({ page }, info) => {
  test.skip(info.project.name === 'android-device', 'pretends to be an iPhone');
  await asIphone(page, true);
  // Sizes measured on an iPhone 17: the page starts below the clock, so it is 62px shorter than the screen.
  await page.addInitScript(() => {
    const tall = () => document.documentElement.clientHeight,
      w = window as any;
    w.covered = 0;
    Object.defineProperty(screen, 'height', { get: () => tall() + 62 });
    Object.defineProperty(visualViewport, 'height', { get: () => tall() - w.covered });
  });
  await start(page);
  await page.goto('/#/accounts');
  await page.getByRole('button', { name: 'Add account' }).click();
  const room = (covered: number) =>
    page.evaluate(n => {
      (window as any).covered = n;
      visualViewport!.dispatchEvent(new Event('resize'));
      return document.querySelector('dialog')!.style.paddingBottom;
    }, covered);
  expect(await room(328)).toBe('56px'); // the keyboard alone: leave room for the bar
  expect(await room(396)).toBe(''); // the bar is already counted
  expect(await room(0)).toBe('');
});
test('iPhone app: a backup goes to the share sheet, and cancelling says so', async ({ page }, info) => {
  test.skip(info.project.name === 'android-device', 'pretends to be an iPhone');
  await asIphone(page, true);
  await start(page);
  await restore(page, sample());
  await getWords(page);
  await open(page, 'backup');
  await page.getByRole('button', { name: 'Download backup' }).click();
  await expect
    .poll(() => page.evaluate(() => (window as any).shared?.[0]))
    .toEqual([expect.stringMatching(/^exfin-backup-.*\.exfin$/), expect.any(Number)]);
  await page.evaluate(() => {
    (window as any).cancel = true;
  });
  await page.getByRole('button', { name: 'Download backup' }).click();
  await expect(page.getByText('Not saved.')).toBeVisible();
});
