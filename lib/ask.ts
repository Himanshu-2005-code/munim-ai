/*
  "Ask your invoices". The Analyst agent turns a question into a query plan (which
  invoices, which measure); code runs the plan on your data. So the model never writes
  a number: every figure in an answer is computed, and the matching invoices are listed.
  Client-safe: zod only, no AI imports.
*/
import { z } from "zod";

export const QuerySchema = z.object({
  measure: z.enum(["count", "sum_total", "sum_tax", "list", "largest", "by_supplier", "tax_at_risk", "due"]).describe(
    "count: how many; sum_total: total billed; sum_tax: tax charged; list: show the invoices; largest: the biggest invoice; by_supplier: totals per supplier; tax_at_risk: tax on held invoices; due: what has to be paid soon",
  ),
  status: z.array(z.enum(["pass", "review", "hold"])).nullable().describe("Only these audit results, or null for all"),
  supplier: z.string().nullable().describe("Supplier name exactly as in the supplier list, or null"),
  country: z.string().nullable().describe("2-letter supplier country code, or null"),
  currency: z.string().nullable().describe("3-letter currency code, or null"),
  dueWithinDays: z.number().nullable().describe("Only invoices due within this many days from today (0 = today), or null"),
  overdue: z.boolean().nullable().describe("True for invoices whose due date has passed and are unpaid"),
  unpaidOnly: z.boolean().nullable(),
  month: z.string().nullable().describe("Invoice month as YYYY-MM, or null"),
  finding: z.string().nullable().describe("A word that must appear in a finding title, e.g. 'bank', 'duplicate', 'rate', or null"),
});
export type Query = z.infer<typeof QuerySchema>;

export interface AskRow {
  id: string;
  supplier: string;
  country: string | null;
  number: string;
  date: string | null;
  due: string | null;
  total: number;
  tax: number;
  currency: string;
  status: "pass" | "review" | "hold";
  paid: boolean;
  findings: string[];
}
export interface AskAnswer {
  answer: string;
  ids: string[];
  how: string;
  by: string;
}

const EMPTY: Query = { measure: "list", status: null, supplier: null, country: null, currency: null, dueWithinDays: null, overdue: null, unpaidOnly: null, month: null, finding: null };
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const COUNTRY: Record<string, string> = { india: "IN", indian: "IN", germany: "DE", german: "DE", uk: "GB", britain: "GB", british: "GB", england: "GB", usa: "US", "united states": "US", america: "US", american: "US", canada: "CA", canadian: "CA", australia: "AU", australian: "AU", singapore: "SG", uae: "AE", dubai: "AE", france: "FR", french: "FR", netherlands: "NL", dutch: "NL", spain: "ES", italy: "IT", ireland: "IE" };

/** Rule-based planner, used when no model is configured. Handles the common questions. */
export function planQuestion(text: string, suppliers: string[], today = new Date().toISOString().slice(0, 10)): Query {
  const t = text.toLowerCase();
  const q: Query = { ...EMPTY };
  if (/\b(on )?hold|held|blocked\b/.test(t)) q.status = ["hold"];
  else if (/\breview|query|queried|flagged\b/.test(t)) q.status = ["review"];
  else if (/\b(clear|passed|clean|ok)\b/.test(t)) q.status = ["pass"];
  if (/tax (at risk|we could lose|i could lose)|lose.*tax|at risk/.test(t)) q.measure = "tax_at_risk";
  else if (/\b(due|pay (this|next)|owe|payable|overdue|late)\b/.test(t)) {
    q.measure = /how much|total|owe|sum/.test(t) ? "sum_total" : "due";
    q.unpaidOnly = true;
    if (/overdue|late|past due/.test(t)) q.overdue = true;
    else if (/today/.test(t)) q.dueWithinDays = 0;
    else if (/this week|7 days|next week/.test(t)) q.dueWithinDays = 7;
    else if (/this month|30 days/.test(t)) q.dueWithinDays = 30;
    else if (q.measure === "due") q.dueWithinDays = 14;
  } else if (/\b(biggest|largest|highest|most expensive)\b/.test(t)) q.measure = "largest";
  else if (/\bper supplier|by supplier|each supplier|top suppliers?|who (do we|did we|do i) (pay|spend)|spend (the )?most\b/.test(t)) q.measure = "by_supplier";
  else if (/\btax|vat|gst|hst\b/.test(t) && /how much|total|sum/.test(t)) q.measure = "sum_tax";
  else if (/how much|total|spent|spend|billed|sum/.test(t)) q.measure = "sum_total";
  else if (/how many|number of|count/.test(t)) q.measure = "count";
  const sup = suppliers.find((s) => t.includes(s.toLowerCase())) ?? suppliers.find((s) => s.toLowerCase().split(/\s+/).some((w) => w.length > 3 && new RegExp(`\\b${w.replace(/[^a-z0-9]/g, "")}\\b`).test(t)));
  if (sup) q.supplier = sup;
  for (const [w, cc] of Object.entries(COUNTRY)) if (new RegExp(`\\b${w}\\b`).test(t)) q.country = cc;
  const cur = t.match(/\b(inr|eur|gbp|usd|cad|aud|sgd|aed)\b|(rupees?|₹)|(euros?|€)|(pounds?|£)|(dollars?|\$)/);
  if (cur) q.currency = cur[1]?.toUpperCase() ?? (cur[2] ? "INR" : cur[3] ? "EUR" : cur[4] ? "GBP" : null);
  const mi = MONTHS.findIndex((m) => new RegExp(`\\b${m}[a-z]*\\b`).test(t));
  if (mi >= 0) q.month = `${today.slice(0, 4)}-${String(mi + 1).padStart(2, "0")}`;
  if (/last month/.test(t)) {
    const d = new Date(today);
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() - 1);
    q.month = d.toISOString().slice(0, 7);
  }
  const f = t.match(/\b(duplicate|bank|rate|tax number|gstin|vat number|place of supply|reverse charge|price|quantity|missing)\b/);
  if (f && !/tax at risk/.test(t)) q.finding = f[1];
  return q;
}

const days = (a: string, b: string) => Math.round((Date.parse(a) - Date.parse(b)) / 86_400_000);
const fmt = (n: number, c: string) => {
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency: c, maximumFractionDigits: 2 }).format(n);
  } catch {
    return `${c} ${n.toFixed(2)}`;
  }
};
function sumBy(rows: AskRow[], pick: (r: AskRow) => number): string {
  const by = new Map<string, number>();
  for (const r of rows) by.set(r.currency, (by.get(r.currency) ?? 0) + pick(r));
  return [...by.entries()].map(([c, v]) => fmt(v, c)).join(" + ") || fmt(0, "USD");
}

/** Run a query plan on the invoices. Every number here is computed. */
export function runQuery(q: Query, all: AskRow[], today = new Date().toISOString().slice(0, 10), by = "rules"): AskAnswer {
  const parts: string[] = [];
  let rows = all;
  if (q.status?.length) {
    rows = rows.filter((r) => q.status!.includes(r.status));
    parts.push(`audit result ${q.status.join(" or ")}`);
  }
  if (q.supplier) {
    const s = q.supplier.toLowerCase();
    rows = rows.filter((r) => r.supplier.toLowerCase().includes(s) || s.includes(r.supplier.toLowerCase()));
    parts.push(`supplier ${q.supplier}`);
  }
  if (q.country) {
    rows = rows.filter((r) => r.country === q.country);
    parts.push(`suppliers in ${q.country}`);
  }
  if (q.currency) {
    rows = rows.filter((r) => r.currency === q.currency);
    parts.push(`in ${q.currency}`);
  }
  if (q.month) {
    rows = rows.filter((r) => r.date?.startsWith(q.month!));
    parts.push(`dated ${q.month}`);
  }
  if (q.finding) {
    const w = q.finding.toLowerCase();
    rows = rows.filter((r) => r.findings.some((f) => f.toLowerCase().includes(w)));
    parts.push(`a finding about “${q.finding}”`);
  }
  if (q.unpaidOnly || q.overdue || q.dueWithinDays != null || q.measure === "due") {
    rows = rows.filter((r) => !r.paid);
    parts.push("not paid yet");
  }
  if (q.overdue) {
    rows = rows.filter((r) => r.due && r.due < today);
    parts.push("past their due date");
  }
  else if (q.dueWithinDays != null) {
    rows = rows.filter((r) => r.due && days(r.due, today) <= q.dueWithinDays! && days(r.due, today) >= 0);
    parts.push(`due in the next ${q.dueWithinDays} days`);
  }
  const how = `Counted ${rows.length} of ${all.length} invoices${parts.length ? `: ${parts.join(", ")}` : ""}.`;
  const ids = rows.map((r) => r.id);
  const none = { answer: "No invoices match that.", ids, how, by };
  if (!rows.length && q.measure !== "count") return none;
  switch (q.measure) {
    case "count":
      return { answer: `${rows.length} invoice${rows.length === 1 ? "" : "s"}.`, ids, how, by };
    case "sum_total":
      return { answer: `${sumBy(rows, (r) => r.total)} across ${rows.length} invoice${rows.length === 1 ? "" : "s"}.`, ids, how, by };
    case "sum_tax":
      return { answer: `${sumBy(rows, (r) => r.tax)} of tax on ${rows.length} invoice${rows.length === 1 ? "" : "s"}.`, ids, how, by };
    case "tax_at_risk": {
      const held = rows.filter((r) => r.status === "hold");
      if (!held.length) return { answer: "No tax is at risk: no invoice is on hold.", ids: [], how, by };
      return { answer: `${sumBy(held, (r) => r.tax)} of tax is at risk on ${held.length} invoice${held.length === 1 ? "" : "s"} on hold.`, ids: held.map((r) => r.id), how: how + " Tax at risk = tax charged on invoices on hold.", by };
    }
    case "largest": {
      const top = [...rows].sort((a, b) => b.total - a.total)[0];
      return { answer: `The largest is ${top.supplier} ${top.number}: ${fmt(top.total, top.currency)}.`, ids: [top.id], how, by };
    }
    case "by_supplier": {
      const m = new Map<string, AskRow[]>();
      for (const r of rows) m.set(r.supplier, [...(m.get(r.supplier) ?? []), r]);
      const lines = [...m.entries()].sort((a, b) => b[1].reduce((s, r) => s + r.total, 0) - a[1].reduce((s, r) => s + r.total, 0)).slice(0, 5).map(([s, rs]) => `${s}: ${sumBy(rs, (r) => r.total)}`);
      return { answer: lines.join("; ") + ".", ids, how, by };
    }
    case "due": {
      const sorted = [...rows].sort((a, b) => (a.due ?? "9").localeCompare(b.due ?? "9"));
      const first = sorted[0];
      return { answer: `${rows.length} to pay, ${sumBy(rows, (r) => r.total)} in total. First: ${first.supplier} ${first.number}, due ${first.due ?? "date unknown"}.`, ids: sorted.map((r) => r.id), how, by };
    }
    default:
      return { answer: `${rows.length} invoice${rows.length === 1 ? "" : "s"} match.`, ids, how, by };
  }
}
