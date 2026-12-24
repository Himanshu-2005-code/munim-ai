/*
  Exchange rates. Live rates come from the European Central Bank's daily reference rates
  (via the free Frankfurter API); if that can't be reached, approximate built-in rates are used,
  and the app always says which source and date it used.
*/
import type { FxTable } from "./schema.js";

/** Approximate rates, units per US dollar. Used only when live rates can't be fetched. */
export const FALLBACK_FX: FxTable = {
  base: "USD",
  date: "2026-12-01",
  source: "built-in approximate rates",
  rates: { USD: 1, EUR: 0.86, GBP: 0.75, INR: 88.5, CAD: 1.38, AUD: 1.52, SGD: 1.29, AED: 3.6725, JPY: 150, CHF: 0.8, CNY: 7.1, NZD: 1.7, SEK: 9.4, NOK: 10.1, DKK: 6.42, PLN: 3.65, ZAR: 17.6, BRL: 5.4, MXN: 18.4, HKD: 7.8 },
};

export const CURRENCIES = Object.keys(FALLBACK_FX.rates);

/** Fetch today's ECB rates against the US dollar. AED is pegged at 3.6725 and not in the ECB set. */
export async function fetchFx(signal?: AbortSignal): Promise<FxTable> {
  try {
    const r = await fetch("https://api.frankfurter.app/latest?from=USD", { signal: signal ?? AbortSignal.timeout(4000) });
    if (!r.ok) throw new Error(String(r.status));
    const j = (await r.json()) as { date: string; rates: Record<string, number> };
    return { base: "USD", date: j.date, source: "European Central Bank (live)", rates: { ...FALLBACK_FX.rates, ...j.rates, USD: 1, AED: 3.6725 } };
  } catch {
    return FALLBACK_FX;
  }
}
