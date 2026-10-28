/** Fetching USD→INR reference rates from Frankfurter (ECB rates, no API key). Server only. */
import { z } from "zod";
import { parseRate, type RatePoint } from "./fx";

const FRANKFURTER = "https://api.frankfurter.dev/v1";

const singleSchema = z.object({
  base: z.literal("USD"),
  date: z.iso.date(),
  rates: z.object({ INR: z.number().positive() }),
});

const rangeSchema = z.object({
  base: z.literal("USD"),
  rates: z.record(z.iso.date(), z.object({ INR: z.number().positive() })),
});

// JSON numbers like 95.18 are converted via their shortest decimal string, not by multiplying a float.
const toMicro = (n: number) => {
  const micro = parseRate(String(n));
  if (micro === null) throw new Error(`Unexpected rate value from FX API: ${n}`);
  return micro;
};

type Fetch = typeof fetch;

async function getJson(url: string, fetchImpl: Fetch): Promise<unknown> {
  const res = await fetchImpl(url, { signal: AbortSignal.timeout(10_000), cache: "no-store" });
  if (!res.ok) throw new Error(`FX API ${res.status} for ${url}`);
  return res.json();
}

/** Rate for one date ("latest" for today). Returns the date the rate actually applies to. */
export async function fetchUsdInrRate(date: string | "latest", fetchImpl: Fetch = fetch): Promise<RatePoint> {
  const data = singleSchema.parse(await getJson(`${FRANKFURTER}/${date}?base=USD&symbols=INR`, fetchImpl));
  return { date: data.date, usdInrMicro: toMicro(data.rates.INR) };
}

/** All business-day rates in [start, end], sorted by date. */
export async function fetchUsdInrRange(
  start: string,
  end: string,
  fetchImpl: Fetch = fetch,
): Promise<RatePoint[]> {
  const data = rangeSchema.parse(
    await getJson(`${FRANKFURTER}/${start}..${end}?base=USD&symbols=INR`, fetchImpl),
  );
  return Object.entries(data.rates)
    .map(([date, r]) => ({ date, usdInrMicro: toMicro(r.INR) }))
    .sort((a, b) => a.date.localeCompare(b.date));
}
