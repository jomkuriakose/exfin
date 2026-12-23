/**
 * Opens the forms for transactions from any screen.
 * @module
 */
import { createContext, useContext } from 'react';
import type { Tx } from '../lib/types';
import type { TxPreset } from './TxForm';

/** Opens the forms. Provided by App. */
export const ActCtx = createContext<{
  /** Opens the form for a new transaction. */
  add: (p?: TxPreset) => void;
  /** Opens a transaction to change it. */
  edit: (t: Tx) => void;
  /** Opens the form for several at once. */
  bulk: () => void;
}>(null!);
/** The actions from {@link ActCtx}. */
export const useAct = () => useContext(ActCtx);
