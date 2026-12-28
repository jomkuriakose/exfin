/**
 * What can be found on each page, for the search in the menu. `tests/places.test.ts` notices when something is renamed.
 * @module
 */

/** What some parts need. */
export type Need = 'wide' | 'folder';
/** A part of a page: a card, a box or a button. */
export interface Place {
  /** Its name on the page, letter for letter. The search goes to whatever has this name. */
  name: string;
  /** Other words people may look for. */
  words?: string;
  /** Where it is, if that is not the page it is listed under. */
  to?: string;
  /** What has to be true for it to be there: a wide screen, or a browser that can save to a folder. */
  needs?: Need;
}
const at = (name: string, words = '', to?: string): Place => ({ name, words, to });

/** The parts of each page in the menu, by the page's name in the address. */
export const PLACES: Record<string, Place[]> = {
  home: [
    at('Net worth', 'chart total 12 months'),
    at('Top spending this month', 'tags most'),
    at('Coming up', 'next repeating due'),
    at('Recent', 'latest transactions'),
  ],
  transactions: [
    at('List', 'show as'),
    at('Calendar', 'heat map day month year', 'transactions?view=calendar'),
    at('Filters', 'type account person dates status tag untagged'),
    { ...at('Add several', 'many bulk'), needs: 'wide' },
  ],
  accounts: [at('Add account', 'bank savings cash wallet card loan investment new joint family group')],
  shared: [
    at('Split a bill', 'share friend expense'),
    at('Add group', 'new joint family couple household'),
    at('Add activity', 'trip event new'),
    at('Shared transactions', 'bills payments loans settle'),
  ],
  people: [
    at('Add person', 'friend contact company landlord shop new'),
    at('Enter an invitation', 'join link accept friend'),
    at('They owe you', 'friends debt balance lent'),
    at('You owe them', 'friends debt balance borrowed'),
  ],
  notices: [at('Reminders', 'payments budgets targets day hour remind me')],
  budgets: [
    at('Add budget', 'limit spending new joint family group'),
    at('Add target', 'saving investment goal new joint family group'),
  ],
  insights: [
    at('Biggest changes', 'compare'),
    at('How safe you are', 'emergency share of income kept'),
    at('Where you spend most', 'payee shop'),
    at('Payments that keep coming back', 'subscriptions'),
    at('Where your assets are', 'net worth'),
  ],
  recurring: [
    at('What repeating payments cost', 'per month year week cycle subscriptions'),
    at('All repeating transactions', 'edit stop subscriptions rent joint family group'),
  ],
  forecast: [at('How far ahead', 'days period'), at('What is coming', 'due next')],
  investments: [at('Add holding', 'share fund stock gold new joint family group')],
  retirement: [
    at('Your plan', 'age income spending tax return inflation'),
    at('FIRE', 'financial independence retire early how much to save each month', 'retirement/fire'),
    at('Your numbers', 'fire age pay spending savings pension', 'retirement/fire'),
    at('How it could go', 'fire futures chance', 'retirement/fire'),
    at('How to spread it: an example', 'fire allocation shares bonds gold emergency', 'retirement/fire'),
    at('How this is worked out', 'fire assumes inflation', 'retirement/fire'),
  ],
  gst: [],
  tax: [at('How it works', 'year begins april deduction income return calculation')],
  rules: [at('Add rule', 'automatic tag new')],
  tags: [at('Add tag', 'category categories joint family group new symbol emoji icon')],
  import: [
    at('Import a bank statement', 'csv ofx qif file upload'),
    at('Export', 'csv spreadsheet excel download save'),
  ],
  backup: [
    at('Google Drive', 'cloud automatic connect'),
    { ...at('Folder on this device', 'automatic dropbox onedrive icloud'), needs: 'folder' },
    at('Backup file', 'download restore share upload'),
  ],
  security: [
    at('Recovery words', '12 key seed'),
    at('App lock', 'passphrase password pin fingerprint face'),
    at('What is protected', 'encryption'),
  ],
  account: [
    at('Sign in', 'google login approval request'),
    at('Your devices', 'lost sign out phone'),
    at('Sign-in history', 'login'),
  ],
  settings: [
    at('Currency', 'exchange rate money rupee commas number format lakh crore million'),
    at('Calendar', 'week month starts payday'),
    at('Alerts', 'low balance large expense warn'),
    at('How much ExFin shows', 'basic everything simple advanced'),
    at('GST', 'tax turn on'),
    at('Appearance', 'theme look strip swipe handle transparent see-through'),
    at('Light or dark', 'theme night mode', 'look'),
    at('Colours', 'color theme book', 'look'),
    at('Design', 'style theme', 'look'),
    at('Internet and sync', 'offline online work'),
    at('Version', 'update new'),
    at('Erase everything', 'delete reset data'),
  ],
  help: [],
  privacy: [
    at('Where your data is', 'stored location'),
    at('What the server knows about you', 'privacy'),
    at('Your choices', 'delete export'),
    at('Who runs this server', 'contact operator'),
  ],
  about: [
    at('What ExFin promises'),
    at('Show ExFin to others', 'public page website tour features tell a friend link'),
    at('Source code', 'github open source program'),
    at('Logo'),
    at('Colours', 'brand'),
    at('Licence', 'license open source mit'),
  ],
};

/** A page of the menu: its name in the address, its name on screen, its icon. */
export type MenuPage = [key: string, label: string, icon: string];
/** One line of the answer: a page, or a part of the page above it. */
export interface Found {
  page: MenuPage;
  place?: Place;
}
/**
 * Looks for pages and their parts. Every word must be there, in any order. A page that fits comes with all its parts;
 * otherwise only the parts that fit are listed, below their page.
 * @param has what this device has, as some parts are only there then
 */
export function findPlaces(menu: MenuPage[], text: string, has: Need[] = ['wide', 'folder']): Found[] {
  const words = text.trim().toLowerCase().split(/\s+/),
    fits = (s: string) => words.every(w => s.toLowerCase().includes(w));
  return menu
    .map(page => {
      const all = (PLACES[page[0]] ?? []).filter(p => !p.needs || has.includes(p.needs)),
        whole = fits(page[1]),
        some = whole ? all : all.filter(p => fits(`${page[1]} ${p.name} ${p.words}`));
      // Names that begin with what was typed are what people mean most of the time.
      const first = [page[1], ...some.map(p => p.name)].some(n => n.toLowerCase().startsWith(words[0]));
      return { whole, first, list: whole || some.length ? [{ page }, ...some.map(place => ({ page, place }))] : [] };
    })
    .sort((a, b) => +b.whole - +a.whole || +b.first - +a.first)
    .flatMap(x => x.list);
}
