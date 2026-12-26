/**
 * Finds out which colour the strip below the installed app on Android has. The system takes it from the app's install
 * file, and Chrome replaces that file only some time after another look was chosen. The browser tells a site whether an
 * app with a certain install file is installed, so each of ExFin's files names itself (`related_applications`).
 * @module
 */
/**
 * What is known about the strip.
 * - `clear`: there is none, the page is seen behind the swipe handle.
 * - `fits`: it has the colour of the look in use.
 * - `plain`: white or black, because no colour is named while the phone may change between light and dark.
 * - `waits`: it still has an earlier colour. Chrome changes it later.
 * - `fixed`: this browser keeps the colour of the day when ExFin was added.
 * - `unknown`: nobody can tell now, for example without a connection.
 */
export type StripState = 'clear' | 'fits' | 'plain' | 'waits' | 'fixed' | 'unknown';
type Installed = { platform: string; url?: string }[];
type Browser = Navigator & {
  getInstalledRelatedApps?: () => Promise<Installed>;
  userAgentData?: { brands: { brand: string }[] };
};

/** How much room the system asks to keep free at the bottom. It does so only where the page goes on behind the strip. */
function roomBelow(): number {
  const probe = document.createElement('i');
  probe.style.position = 'fixed';
  probe.style.height = 'env(safe-area-inset-bottom)';
  document.body.append(probe);
  const room = probe.offsetHeight;
  probe.remove();
  return room;
}
/** Asks the browser about the strip, for the look in use now. */
export async function stripState(): Promise<StripState> {
  if (roomBelow() > 0) return 'clear';
  const browser = navigator as Browser,
    file = document.querySelector<HTMLLinkElement>('link[rel="manifest"]')?.href ?? '';
  try {
    // Without the file, the browser would say that nothing is installed.
    if (!(await fetch(file)).ok) return 'unknown';
    const found = (await browser.getInstalledRelatedApps?.()) ?? [];
    if (found.some(a => a.url === file)) return file.endsWith('/manifest.webmanifest') ? 'plain' : 'fits';
  } catch {
    return 'unknown';
  }
  // Brave and some others only put an icon on the Home screen. Chrome installs an app, and keeps it up to date.
  return browser.userAgentData?.brands.some(b => b.brand === 'Google Chrome') ? 'waits' : 'fixed';
}
