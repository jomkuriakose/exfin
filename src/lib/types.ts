/**
 * The shape of every record. Amounts are whole numbers in the currency's smallest unit; days are text (year-month-
 * day).
 * @module
 */
import type { ColourSet } from './colours';
import type { Design } from './designs';
import type { Gst } from './gst';
/** A random ID, made on the device. */
export type ID = string;
/** The person using ExFin, in lists of people. */
export const ME = 'me';

/** Kinds of account. */
export type AccountType =
  'checking' | 'savings' | 'cash' | 'wallet' | 'credit' | 'loan' | 'investment' | 'house' | 'vehicle' | 'other';
/** An account. Its balance is not stored: it follows from the opening balance and the transactions. */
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
  /** When it was added, in milliseconds. Accounts are listed in this order. */
  order: number;
}
/** Kinds of transaction. Transfers, loans and settlements never count as spending or income. */
export type TxType = 'expense' | 'income' | 'refund' | 'transfer' | 'investment' | 'shared' | 'loan' | 'settlement';
/** How far a transaction has been checked against the bank. */
export type TxStatus = 'cleared' | 'pending' | 'reconciled';
/** Ways to split a bill. */
export type SplitMode = 'equal' | 'exact' | 'percent' | 'shares' | 'adjust' | 'items';
/** One item on a bill, and who shared it. */
export interface SplitItem {
  name: string;
  amount: number;
  people: ID[];
}
/** Who paid a bill and who owes what. Both add up to the amount of the transaction. */
export interface Shared {
  payers: Record<ID, number>;
  shares: Record<ID, number>;
  mode: SplitMode;
  /** Raw per-person inputs for the mode, so the bill can be re-edited. */
  inputs?: Record<ID, number>;
  items?: SplitItem[];
  groupId?: ID;
}
/**
 * Set on what is shared with friends. s: the space it is in ('' once it is no longer shared). r: the server's
 * version it is based on. was: the shared part as it was before a change here that has not been sent yet.
 */
export interface Share {
  s: ID;
  r: number;
  was?: unknown;
}
/** A transaction. */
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
  /**
   * Set when my money went through several accounts, all in the bill's currency. Adds up to what I paid or got.
   * `accountId` is then the first of them, for older versions. An empty account is one outside ExFin.
   */
  accountSplits?: { accountId: ID; amount: number }[];
  status: TxStatus;
  memo?: string;
  url?: string;
  attachmentId?: ID;
  gst?: Gst;
  shared?: Shared;
  recurringId?: ID;
  importKey?: string;
  createdAt: number;
  share?: Share;
  /** Something a friend did needs a look: choose an account, or a reconciled amount changed. */
  check?: 'account' | 'changed';
  /** My version of the amounts, when a friend's was saved first. */
  clash?: unknown;
}
/** Someone you share bills with. */
export interface Person {
  id: ID;
  name: string;
  contact?: string;
  archived?: boolean;
  /** Their ExFin account, and the connection to it. `goesBy` is the name they chose. */
  user?: ID;
  link?: ID;
  goesBy?: string;
}
/**
 * What makes a group an activity, such as a trip, a birthday or a course: when it is, and what it may cost all of you
 * together. Saved as `trip`, its first name, so that older data and older versions of ExFin still understand it.
 */
export interface Trip {
  from?: string;
  to?: string;
  budget?: number;
  /** The currency of the budget. */
  currency?: string;
}
/** People who share bills often, such as flatmates, or for one activity. */
export interface Group {
  id: ID;
  name: string;
  memberIds: ID[];
  trip?: Trip;
  archived?: boolean;
  share?: Share;
}
/** A category. It can be inside another one. */
export interface Tag {
  id: ID;
  name: string;
  parentId?: ID;
  /** The symbol chosen for it. Empty: none. Missing: one that fits its name, see `lib/tagicons.ts`. */
  icon?: string;
}
/** The length of a budget. */
export type Period = 'week' | 'month' | 'year';
/** What a budget is about: a limit on spending, or a target for income, for what is kept or for what is invested. */
export type BudgetKind = 'expense' | 'income' | 'saving' | 'invest';
/** A limit or a target for each period. */
export interface Budget {
  id: ID;
  kind: BudgetKind;
  /** Spending and income only. Without it, all. */
  tagId?: ID;
  /** Saving and investing only: counts the money put into this account. Without it, all. */
  accountId?: ID;
  period: Period;
  amount: number;
  rollover: boolean;
  startDate: string;
}
/** What a repeat interval is counted in. */
export type FreqUnit = 'day' | 'week' | 'month' | 'year';
/** How often something repeats: a unit, or 2 to 99 of them such as `6month`. */
export type Freq = FreqUnit | `${number}${FreqUnit}`;
/** A repeating transaction. `doneThrough` is the last day that was added or skipped. */
export interface Recurring {
  id: ID;
  template: Omit<Tx, 'id' | 'date' | 'createdAt'>;
  freq: Freq;
  startDate: string;
  until?: string;
  autoAdd: boolean;
  doneThrough?: string;
}
/** What a rule can look at. */
export type RuleField = 'description' | 'amount' | 'date' | 'account' | 'type';
/** One condition of a rule. */
export interface RuleFilter {
  field: RuleField;
  op: string;
  value: string;
}
/** What a rule can do. */
export type RuleActionKind =
  'addTags' | 'setDescription' | 'removeWords' | 'setType' | 'setStatus' | 'setFrom' | 'setTo';
/** One thing a rule does. */
export interface RuleAction {
  kind: RuleActionKind;
  value: string;
}
/** If all filters match, all actions are applied. Rules run in order. */
export interface Rule {
  id: ID;
  filters: RuleFilter[];
  actions: RuleAction[];
  order: number;
}
/** Kinds of investment. */
export type HoldingKind = 'stock' | 'fund' | 'bond' | 'crypto' | 'cash' | 'other';
/** An investment in an account. Price and cost are per unit, in the account's smallest currency unit. */
export interface Holding {
  id: ID;
  accountId: ID;
  symbol: string;
  kind: HoldingKind;
  quantity: number;
  price: number;
  cost: number;
  /** When it was bought, for the yearly return. */
  bought?: string;
  /** The day the price was entered. */
  priced?: string;
}
/** The file itself is stored apart, and read only when needed. */
export interface Attachment {
  id: ID;
  name: string;
  mime: string;
}
/** Money expected once, in or out, in a year of the retirement plan. */
export interface PlanEvent {
  name: string;
  year: number;
  amount: number;
}
/** What the retirement page calculates with. Percentages are per year. */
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
  /** Not used any more. The FIRE page works it out from the years the money has to last. */
  withdrawPct?: number;
  events: PlanEvent[];
}
/** How much risk to take with savings. */
export type FireStyle = 'careful' | 'balanced' | 'growth';
/** What the FIRE page calculates with. Amounts are for a month, in today's money. Percentages are per year. */
export interface FireInput {
  birthYear: number;
  stopAge: number;
  /** The money has to last until this age. */
  untilAge: number;
  /** What arrives each month, after tax. */
  pay: number;
  spend: number;
  /** Spending after work. */
  later: number;
  raisePct: number;
  inflationPct: number;
  /** Before inflation, costs and tax. */
  returns: { shares: number; bonds: number; gold: number; cash: number };
  costPct: number;
  /** Tax on what savings earn. */
  taxPct: number;
  /** Missing: what the accounts hold. */
  savings?: number;
  /** Months of spending kept for emergencies, which don't count towards the plan. */
  fundMonths: number;
  /** A pension, rent or other income after work that keeps up with prices. */
  pension?: number;
  pensionAge?: number;
  events: PlanEvent[];
  style: FireStyle;
  /** In how many of 100 possible futures the money has to last. */
  sure: number;
}
/** The person's choices, the same on all of their devices. */
export interface Settings {
  id: 'main';
  /** What friends you share bills with see. */
  name?: string;
  baseCurrency: string;
  rates: Record<string, number>;
  /** Where the commas go in an amount: 1,00,00,000 or 10,000,000. Indian when missing. */
  grouping?: Grouping;
  weekStart: number;
  monthStart: number;
  theme: 'auto' | 'light' | 'dark';
  /** The design's own colours when missing. */
  colours?: ColourSet;
  /** ExFin's own when missing. */
  design?: Design;
  /** Basic leaves some pages out of the menu. Everything is shown when missing. */
  view?: 'basic' | 'all';
  /** Keeps GST records: a page, and fields in the form. */
  gst?: boolean;
  /** The day the tax year begins, such as 04-01. Missing: what is usual where the main currency is used. */
  taxStart?: string;
  /** The mix of investments aimed at, in percent. */
  mix?: Partial<Record<HoldingKind, number>>;
  bigTx: number;
  lowBalance: number;
  plan?: Plan;
  /** What the FIRE page calculates with. */
  fire?: FireInput;
  /** When to remind of payments and budgets. See `lib/reminders.ts` for what applies when missing. */
  remind?: Remind;
}
/** Ways to write a large number: in lakh and crore, or in thousands and millions. */
export type Grouping = 'indian' | 'thousands';
/** The person's wishes about reminders. */
export interface Remind {
  /** How many days before a payment. Below 0: never. */
  pay: number;
  budgets: boolean;
  /** The hour of the day, from 0 to 23. */
  hour: number;
}
/** How often ExFin backs up to Google Drive by itself. */
export type BackupFrequency = 'off' | 'daily' | 'weekly' | 'monthly';
/**
 * The connection to the person's Google Drive. One record for the whole account, so connecting on one device
 * connects them all. Like everything else it reaches the server encrypted. Never in a backup.
 */
export interface DriveLink {
  id: 'main';
  /** False: turned off, or refused. ExFin does not offer it again by itself. */
  on: boolean;
  /** Google's lasting key. Missing when Google has ended the access, or when it gives an hour at a time only. */
  refresh?: string;
  email?: string;
  frequency: BackupFrequency;
  /** The latest backup, whichever device made it. */
  last?: { at: number; size: number };
}
/** Everything the calculations work with. */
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
