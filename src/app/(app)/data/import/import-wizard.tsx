"use client";

import { useMemo, useState, useTransition } from "react";
import { FileUp } from "lucide-react";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CURRENCIES, type Currency } from "@/db/enums";
import { detectDelimiter, parseCsv, type Delimiter } from "@/lib/csv/csv";
import {
  DATE_ORDERS,
  DATE_ORDER_LABELS,
  guessMapping,
  mappingSchema,
  type Mapping,
} from "@/lib/import/mapping";
import { commitImportAction, previewImportAction, type PlanSummary } from "../actions";
import { ImportDone } from "./import-done";
import { MappingPreview } from "./mapping-preview";
import { Field } from "./parts";
import { ReviewStep } from "./review-step";

const MAX_BYTES = 2_000_000;

interface Props {
  categories: { id: number; name: string; kind: "income" | "expense" }[];
  methods: { id: number; name: string }[];
  mappings: { id: number; name: string; config: Mapping }[];
  baseCurrency: Currency;
}

type Draft = Omit<Mapping, "defaultExpenseCategoryId" | "defaultIncomeCategoryId"> & {
  defaultExpenseCategoryId: number | null;
  defaultIncomeCategoryId: number | null;
};

export function ImportWizard({ categories, methods, mappings, baseCurrency }: Props) {
  const [filename, setFilename] = useState("");
  const [text, setText] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [plan, setPlan] = useState<PlanSummary | null>(null);
  const [includePossible, setIncludePossible] = useState(false);
  const [saveAs, setSaveAs] = useState("");
  const [done, setDone] = useState<{ imported: number; skipped: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const expenseCats = categories.filter((c) => c.kind === "expense");
  const incomeCats = categories.filter((c) => c.kind === "income");
  const byName = (list: typeof categories, name: string) =>
    list.find((c) => c.name.toLowerCase() === name)?.id ?? list[0]?.id ?? null;

  const rows = useMemo(() => (text && draft ? parseCsv(text, draft.delimiter) : []), [text, draft]);
  const header = draft?.hasHeader ? (rows[0] ?? []) : [];
  const data = draft?.hasHeader ? rows.slice(1) : rows;
  const columnCount = Math.max(0, ...rows.slice(0, 20).map((r) => r.length));

  async function pickFile(file: File | undefined) {
    setError(null);
    setPlan(null);
    setDone(null);
    if (!file) return;
    if (file.size > MAX_BYTES) return setError("That file is bigger than 2 MB. Split it into smaller files.");
    const content = await file.text();
    const delimiter = detectDelimiter(content);
    const parsed = parseCsv(content, delimiter);
    if (parsed.length < 2) return setError("That file doesn't have any rows to import.");
    const guess = guessMapping(parsed[0], parsed.slice(1, 11));
    setFilename(file.name);
    setText(content);
    setDraft({
      delimiter,
      hasHeader: true,
      date: 0,
      dateOrder: "DMY",
      amountMode: "signed",
      amount: null,
      debit: null,
      credit: null,
      negativeMeans: "expense",
      description: null,
      category: null,
      method: null,
      tags: null,
      currencyColumn: null,
      currency: baseCurrency,
      defaultExpenseCategoryId: byName(expenseCats, "other"),
      defaultIncomeCategoryId: byName(incomeCats, "other income"),
      defaultMethodId: null,
      ...guess,
    });
  }

  const update = (patch: Partial<Draft>) => {
    setPlan(null);
    setDraft((d) => (d ? { ...d, ...patch } : d));
  };
  const parsedMapping = draft ? mappingSchema.safeParse(draft) : null;

  function check() {
    if (!parsedMapping?.success)
      return setError(parsedMapping?.error.issues[0]?.message ?? "Finish the mapping first.");
    setError(null);
    startTransition(async () => {
      const result = await previewImportAction(text, parsedMapping.data);
      if (result.ok) setPlan(result.plan);
      else setError(result.error);
    });
  }

  function commit() {
    if (!parsedMapping?.success) return;
    setError(null);
    startTransition(async () => {
      const result = await commitImportAction(text, parsedMapping.data, {
        filename,
        includePossibleDuplicates: includePossible,
        saveAs: saveAs.trim() || null,
      });
      if (result.ok) setDone({ imported: result.imported, skipped: result.skipped });
      else setError(result.error);
    });
  }

  const columnOptions = (allowNone = true) => (
    <>
      {allowNone ? <option value="">—</option> : null}
      {Array.from({ length: columnCount }, (_, i) => {
        const sample = (data[0]?.[i] ?? "").slice(0, 24);
        const name = draft?.hasHeader ? header[i] || `Column ${i + 1}` : `Column ${i + 1}`;
        return (
          <option key={i} value={i}>
            {name}
            {sample ? ` (${sample})` : ""}
          </option>
        );
      })}
    </>
  );
  const columnSelect = (key: keyof Draft, label: string, allowNone = true) => (
    <Field label={label} htmlFor={`map-${key}`}>
      <NativeSelect
        id={`map-${key}`}
        value={draft?.[key] === null || draft?.[key] === undefined ? "" : String(draft[key])}
        onChange={(e) =>
          update({ [key]: e.target.value === "" ? null : Number(e.target.value) } as Partial<Draft>)
        }
      >
        {columnOptions(allowNone)}
      </NativeSelect>
    </Field>
  );

  if (done) return <ImportDone imported={done.imported} skipped={done.skipped} />;

  return (
    <div className="grid gap-4">
      <Card>
        <CardHeader>
          <CardTitle>1. Choose a file</CardTitle>
          <CardDescription>
            A CSV export from your bank or card. It&apos;s read here and only sent to your server.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3">
          <label className="flex w-fit cursor-pointer items-center gap-2 rounded-lg border border-dashed border-border px-4 py-3 text-sm hover:bg-muted/50 has-focus-visible:ring-2 has-focus-visible:ring-ring">
            <FileUp className="size-4" aria-hidden />
            {filename || "Choose a CSV file"}
            <input
              type="file"
              accept=".csv,text/csv,text/plain"
              className="sr-only"
              onChange={(e) => void pickFile(e.target.files?.[0])}
            />
          </label>
          {draft && mappings.length ? (
            <Field label="Use a saved mapping" htmlFor="saved-mapping">
              <NativeSelect
                id="saved-mapping"
                value=""
                onChange={(e) => {
                  const m = mappings.find((x) => String(x.id) === e.target.value);
                  if (m) {
                    update(m.config);
                    setSaveAs(m.name);
                  }
                }}
                className="w-64"
              >
                <option value="">Choose…</option>
                {mappings.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          ) : null}
        </CardContent>
      </Card>

      {draft ? (
        <Card>
          <CardHeader>
            <CardTitle>2. Match the columns</CardTitle>
            <CardDescription>
              {data.length} row{data.length === 1 ? "" : "s"} found. Check the preview below looks right.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Separator" htmlFor="map-delimiter">
                <NativeSelect
                  id="map-delimiter"
                  value={draft.delimiter}
                  onChange={(e) => update({ delimiter: e.target.value as Delimiter })}
                >
                  <option value=",">Comma</option>
                  <option value=";">Semicolon</option>
                  <option value={"\t"}>Tab</option>
                  <option value="|">Pipe</option>
                </NativeSelect>
              </Field>
              <label className="flex items-center gap-2 self-end pb-1.5 text-sm">
                <input
                  type="checkbox"
                  checked={draft.hasHeader}
                  onChange={(e) => update({ hasHeader: e.target.checked })}
                  className="size-4 accent-primary"
                />
                First row is column names
              </label>
              {columnSelect("date", "Date column", false)}
              <Field label="Date format" htmlFor="map-dateOrder">
                <NativeSelect
                  id="map-dateOrder"
                  value={draft.dateOrder}
                  onChange={(e) => update({ dateOrder: e.target.value as Draft["dateOrder"] })}
                >
                  {DATE_ORDERS.map((o) => (
                    <option key={o} value={o}>
                      {DATE_ORDER_LABELS[o]}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
            </div>

            <fieldset className="grid gap-3">
              <legend className="mb-1.5 text-sm font-medium">Amounts</legend>
              <div
                role="radiogroup"
                aria-label="Amount layout"
                className="grid gap-1 rounded-lg bg-muted p-1 sm:grid-cols-2"
              >
                {(
                  [
                    ["signed", "One amount column"],
                    ["split", "Separate money out / in columns"],
                  ] as const
                ).map(([value, label]) => (
                  <label
                    key={value}
                    className="cursor-pointer rounded-md px-2 py-1 text-center text-sm text-muted-foreground has-checked:bg-background has-checked:text-foreground has-checked:shadow-sm has-focus-visible:ring-2 has-focus-visible:ring-ring"
                  >
                    <input
                      type="radio"
                      name="amountMode"
                      checked={draft.amountMode === value}
                      onChange={() => update({ amountMode: value })}
                      className="sr-only"
                    />
                    {label}
                  </label>
                ))}
              </div>
              {draft.amountMode === "signed" ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  {columnSelect("amount", "Amount column")}
                  <Field label="Amounts below zero are" htmlFor="map-negative">
                    <NativeSelect
                      id="map-negative"
                      value={draft.negativeMeans}
                      onChange={(e) => update({ negativeMeans: e.target.value as Draft["negativeMeans"] })}
                    >
                      <option value="expense">Money out (bank statements)</option>
                      <option value="income">Money in (card statements)</option>
                    </NativeSelect>
                  </Field>
                </div>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  {columnSelect("debit", "Money out column")}
                  {columnSelect("credit", "Money in column")}
                </div>
              )}
              <p className="text-xs text-muted-foreground">
                Amounts like 1,23,456.00, (450.00), 1,234.00 Dr and 500 CR are all understood.
              </p>
            </fieldset>

            <div className="grid gap-3 sm:grid-cols-2">
              {columnSelect("description", "Description column")}
              <Field label="Currency" htmlFor="map-currency">
                <NativeSelect
                  id="map-currency"
                  value={draft.currency}
                  onChange={(e) => update({ currency: e.target.value as Currency })}
                >
                  {CURRENCIES.map((c) => (
                    <option key={c} value={c}>
                      {c === "INR" ? "₹ INR" : "$ USD"}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              <Field label="Category for spending" htmlFor="map-def-exp">
                <NativeSelect
                  id="map-def-exp"
                  value={draft.defaultExpenseCategoryId ?? ""}
                  onChange={(e) => update({ defaultExpenseCategoryId: Number(e.target.value) || null })}
                >
                  {expenseCats.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              <Field label="Category for income" htmlFor="map-def-inc">
                <NativeSelect
                  id="map-def-inc"
                  value={draft.defaultIncomeCategoryId ?? ""}
                  onChange={(e) => update({ defaultIncomeCategoryId: Number(e.target.value) || null })}
                >
                  {incomeCats.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              <Field label="Payment method" htmlFor="map-def-method">
                <NativeSelect
                  id="map-def-method"
                  value={draft.defaultMethodId ?? ""}
                  onChange={(e) => update({ defaultMethodId: Number(e.target.value) || null })}
                >
                  <option value="">—</option>
                  {methods.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
            </div>

            <details className="text-sm">
              <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
                Optional columns: category, payment method, tags, currency
              </summary>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                {columnSelect("category", "Category column (matched by name)")}
                {columnSelect("method", "Payment method column")}
                {columnSelect("tags", "Tags column")}
                {columnSelect("currencyColumn", "Currency column")}
              </div>
            </details>

            <MappingPreview
              rows={data}
              mapping={parsedMapping?.success ? parsedMapping.data : null}
              problem={parsedMapping?.error?.issues[0]?.message}
            />

            <Button onClick={check} disabled={pending || !parsedMapping?.success} className="w-fit">
              Check all {data.length} rows
            </Button>
          </CardContent>
        </Card>
      ) : null}

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      {plan ? (
        <ReviewStep
          plan={plan}
          includePossible={includePossible}
          onIncludePossibleChange={setIncludePossible}
          saveAs={saveAs}
          onSaveAsChange={setSaveAs}
          pending={pending}
          onImport={commit}
        />
      ) : null}
    </div>
  );
}
