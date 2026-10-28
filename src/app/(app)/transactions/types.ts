import type { Currency, TxnKind } from "@/db/enums";

/** Reference data the transaction form and filters need, serialised from the page. */
export interface TxnOptions {
  categories: { id: number; name: string; kind: TxnKind; color: string; icon: string; archived: boolean }[];
  paymentMethods: { id: number; name: string; archived: boolean }[];
  /** Most-used first, for one-tap tag chips. */
  tags: { id: number; name: string }[];
  baseCurrency: Currency;
  /** Latest known USD→INR rate, for the live conversion preview. */
  latestRate: number | null;
  today: string;
}

/** What a new transaction starts with; updated after each save so repeat entries are quick. */
export interface EntryDefaults {
  kind: TxnKind;
  currency: Currency;
  date: string;
  categoryId: string;
  paymentMethodId: string;
}
