/**
 * Basic or everything: which parts of ExFin are shown. Hiding a part never deletes anything, and its page still
 * opens from a link.
 * @module
 */
import type { Settings, TxType } from './types';

/** Pages left out of the basic view. */
export const ADVANCED: readonly string[] = ['forecast', 'investments', 'retirement', 'fire', 'rules'];
/** Kinds of transaction left out of the basic view. */
const ADVANCED_TYPES: readonly TxType[] = ['investment'];
/** Whether everything is shown. True for people who started before there was a choice. */
export const showsAll = (s: Settings) => s.view !== 'basic';
/** Whether a page is in the menu. */
export const showsPage = (s: Settings, page: string) =>
  page === 'gst' ? !!s.gst : showsAll(s) || !ADVANCED.includes(page);
/**
 * Whether a kind of transaction is offered in the form.
 * @param now the kind the transaction has already, which is always offered
 */
export const showsType = (s: Settings, t: TxType, now?: TxType) =>
  showsAll(s) || t === now || !ADVANCED_TYPES.includes(t);
