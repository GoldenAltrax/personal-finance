import "server-only";
import type { Db } from "@/db/client";
import { env } from "@/lib/env";
import { latestRate } from "@/lib/fx-rates";
import { listCategories } from "@/lib/reference/categories";
import { listPaymentMethods } from "@/lib/reference/payment-methods";
import { listTagsWithUsage } from "@/lib/reference/tags";
import type { EntryDefaults, TxnOptions } from "./types";

/** Reference data and starting values for the add/edit transaction dialog. */
export function loadTxnOptions(db: Db, today: string): { options: TxnOptions; defaults: EntryDefaults } {
  return {
    options: {
      categories: listCategories(db).map(({ id, name, kind, color, icon, archived }) => ({
        id,
        name,
        kind,
        color,
        icon,
        archived,
      })),
      paymentMethods: listPaymentMethods(db).map(({ id, name, archived }) => ({ id, name, archived })),
      tags: listTagsWithUsage(db)
        .sort((a, b) => b.transactionCount - a.transactionCount)
        .map(({ id, name }) => ({ id, name })),
      baseCurrency: env.BASE_CURRENCY,
      latestRate: latestRate(db)?.usdInrMicro ?? null,
      today,
    },
    defaults: {
      kind: "expense",
      currency: env.BASE_CURRENCY,
      date: today,
      categoryId: "",
      paymentMethodId: "",
    },
  };
}
