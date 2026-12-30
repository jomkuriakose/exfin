/**
 * What was chosen on the first page, until Start is pressed. Safari has loaded that page a second time by itself, though
 * very rarely, and the currency was lost. This stays in the open tab only.
 * @module
 */
import { CURRENCIES } from '../lib/money';

/** The choices on the first page. */
export interface First {
  /** The main currency. */
  cur: string;
  /** Whether to begin with common tags. */
  tags: boolean;
  /** Whether to show every page. */
  all: boolean;
}
/** What was chosen before, or what the page begins with. */
export function firstChoice(): First {
  try {
    const kept = JSON.parse(sessionStorage.getItem('first') ?? '{}') as Partial<First>;
    return {
      cur: CURRENCIES.includes(kept.cur!) ? kept.cur! : 'INR',
      tags: kept.tags !== false,
      all: kept.all === true,
    };
  } catch {
    return { cur: 'INR', tags: true, all: false }; // the browser allows no storage
  }
}
/** Keeps the choices, or forgets them once they are used. */
export function keepChoice(c: First | null) {
  try {
    if (c) sessionStorage.setItem('first', JSON.stringify(c));
    else sessionStorage.removeItem('first');
  } catch {
    // Then they are only on the page.
  }
}
