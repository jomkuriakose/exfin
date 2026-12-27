/*
 * Runs before everything else.
 *
 * Puts the look of the last time in place before the browser draws anything. Without it, ExFin would show itself light
 * for a moment where dark was chosen, at each start, refresh and lock. src/ui/look.ts keeps what this reads, and does
 * the rest.
 */
try {
  const look = JSON.parse(localStorage.getItem('look')),
    root = document.documentElement;
  if (look) {
    if (look.theme !== 'auto') root.dataset.theme = look.theme;
    root.dataset.design = look.design;
    for (const name in look.vars) root.style.setProperty(name, look.vars[name]);
    // The bar at the top of the screen, in the light and in the dark.
    for (const m of document.querySelectorAll('meta[name="theme-color"]')) {
      const c = look.bars?.[look.theme === 'auto' ? (m.media.includes('dark') ? 'dark' : 'light') : look.theme];
      if (c) m.content = c;
    }
  }
} catch {
  // Nothing is kept, or the browser allows no storage: then ExFin starts in its plain look.
}
/*
 * If a file that ExFin starts with doesn't arrive, the page would stay as it is for good. So it is opened once more, and
 * if that doesn't help either, it says so. Once ExFin has started, src/ui/screens.ts looks after the rest.
 */
let trying = false;
addEventListener(
  'error',
  e => {
    const says = document.querySelector('[data-opening]'),
      // The browser can tell that these failed just after ExFin has started. Without them it would stay bare for good.
      styles = e.target instanceof HTMLLinkElement && /\/assets\/index-[^/]*\.css$/.test(e.target.href);
    if (trying || !(says || styles) || !(e.target instanceof HTMLScriptElement || e.target instanceof HTMLLinkElement))
      return;
    try {
      const last = Number(sessionStorage.getItem('again'));
      if (Date.now() - last > 20000) {
        sessionStorage.setItem('again', Date.now());
        trying = true;
        // Without its styles, ExFin would show itself bare in the meantime.
        if (styles) document.documentElement.hidden = true;
        // Safari on iPhone remembers that a file failed, also over a refresh. So it is told to ask for them afresh.
        const files = [...document.querySelectorAll('script[src], link[href*="/assets/"]')].map(f => f.src || f.href),
          wait = ms => new Promise(done => setTimeout(done, ms));
        void wait(300)
          .then(() => Promise.race([Promise.allSettled(files.map(f => fetch(f, { cache: 'reload' }))), wait(5000)]))
          // Only while there is nothing yet: once ExFin has started, a refresh would lose what someone just entered.
          .then(() => {
            if (document.documentElement.hidden || document.querySelector('[data-opening]')) location.reload();
          });
        return;
      }
    } catch {
      // Without storage it can't tell a second time from the first, so it doesn't try again.
    }
    let place = says;
    if (styles) {
      // ExFin starts without its styles too, and would show itself bare. This takes its place.
      document.getElementById('root').hidden = true;
      place = document.body.appendChild(document.createElement('p'));
    }
    place.textContent =
      'ExFin could not load. Check your connection, then open it again. Your data is not affected.';
  },
  true,
);
