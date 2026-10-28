/** Enum values shared by the schema and client components (no Drizzle imports, so it's cheap to bundle). */
export const CURRENCIES = ["INR", "USD"] as const;
export type Currency = (typeof CURRENCIES)[number];

export const TXN_KINDS = ["income", "expense"] as const;
export type TxnKind = (typeof TXN_KINDS)[number];
