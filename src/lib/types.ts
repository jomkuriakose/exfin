export type ID = string;
export const ME = 'me';

export type AccountType =
  'checking' | 'savings' | 'cash' | 'wallet' | 'credit' | 'loan' | 'investment' | 'house' | 'vehicle' | 'other';
export interface Account {
  id: ID;
  name: string;
  type: AccountType;
  currency: string;
  openingBalance: number;
  creditLimit?: number;
  apy?: number;
  lowAlert?: number;
  archived?: boolean;
  order: number;
}
export type TxType = 'expense' | 'income' | 'refund' | 'transfer' | 'investment' | 'shared' | 'loan' | 'settlement';
export type TxStatus = 'cleared' | 'pending' | 'reconciled';
export type SplitMode = 'equal' | 'exact' | 'percent' | 'shares' | 'adjust' | 'items';
export interface SplitItem {
  name: string;
  amount: number;
  people: ID[];
}
export interface Shared {
  payers: Record<ID, number>;
  shares: Record<ID, number>;
  mode: SplitMode;
  /** Raw per-person inputs for the mode, so the bill can be re-edited. */
  inputs?: Record<ID, number>;
  items?: SplitItem[];
  groupId?: ID;
}
export interface Tx {
  id: ID;
  type: TxType;
  date: string;
  amount: number;
  currency: string;
  accountId?: ID;
  toAccountId?: ID;
  toAmount?: number;
  action?: 'buy' | 'sell' | 'dividend';
  description: string;
  tags: ID[];
  tagSplits?: { tagId: ID; amount: number }[];
  status: TxStatus;
  memo?: string;
  url?: string;
  attachmentId?: ID;
  shared?: Shared;
  recurringId?: ID;
  importKey?: string;
  createdAt: number;
}
export interface Person {
  id: ID;
  name: string;
  contact?: string;
  archived?: boolean;
}
export interface Group {
  id: ID;
  name: string;
  memberIds: ID[];
  archived?: boolean;
}
export interface Tag {
  id: ID;
  name: string;
  parentId?: ID;
}
export type Period = 'week' | 'month' | 'year';
export interface Budget {
  id: ID;
  kind: 'expense' | 'income';
  tagId?: ID;
  period: Period;
  amount: number;
  rollover: boolean;
  startDate: string;
}
export type Freq = 'day' | 'week' | '2week' | 'month' | '3month' | 'year';
export interface Recurring {
  id: ID;
  template: Omit<Tx, 'id' | 'date' | 'createdAt'>;
  freq: Freq;
  startDate: string;
  until?: string;
  autoAdd: boolean;
  doneThrough?: string;
}
export type RuleField = 'description' | 'amount' | 'date' | 'account' | 'type';
export interface RuleFilter {
  field: RuleField;
  op: string;
  value: string;
}
export type RuleActionKind =
  'addTags' | 'setDescription' | 'removeWords' | 'setType' | 'setStatus' | 'setFrom' | 'setTo';
export interface RuleAction {
  kind: RuleActionKind;
  value: string;
}
export interface Rule {
  id: ID;
  filters: RuleFilter[];
  actions: RuleAction[];
  order: number;
}
export type HoldingKind = 'stock' | 'fund' | 'bond' | 'crypto' | 'cash' | 'other';
export interface Holding {
  id: ID;
  accountId: ID;
  symbol: string;
  kind: HoldingKind;
  quantity: number;
  price: number;
  cost: number;
}
export interface Attachment {
  id: ID;
  name: string;
  mime: string;
  /** Bytes, because Safari can refuse to store Blobs. `blob` is how early versions saved it. */ bytes?: ArrayBuffer;
  blob?: Blob;
}
export interface PlanEvent {
  name: string;
  year: number;
  amount: number;
}
export interface Plan {
  birthYear: number;
  retireAge: number;
  lifeExpectancy: number;
  income: number;
  expense: number;
  retireExpense: number;
  returnPct: number;
  inflationPct: number;
  taxPct: number;
  startSavings?: number;
  events: PlanEvent[];
}
export interface Settings {
  id: 'main';
  baseCurrency: string;
  rates: Record<string, number>;
  weekStart: number;
  monthStart: number;
  theme: 'auto' | 'light' | 'dark';
  bigTx: number;
  lowBalance: number;
  plan?: Plan;
}
export interface Data {
  accounts: Account[];
  transactions: Tx[];
  people: Person[];
  groups: Group[];
  tags: Tag[];
  budgets: Budget[];
  recurring: Recurring[];
  rules: Rule[];
  holdings: Holding[];
  settings: Settings;
}
