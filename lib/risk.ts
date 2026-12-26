/*
  Supplier risk score. Computed by code from what Vouch already knows about a supplier,
  so every point can be explained and checked. 0 = nothing worrying, 100 = stop and verify.
*/

export interface RiskInvoice {
  number: string | null;
  date: string | null;
  total: number | null;
  status: "pass" | "review" | "hold";
  bankAccount: string | null;
  poNumber: string | null;
  /** Finding codes on this invoice */
  codes: string[];
}
export interface RiskInput {
  taxIdValid: boolean;
  /** Result of a live register check (EU VIES), if one was made */
  registerValid?: boolean | null;
  trustedBank?: string | null;
  /** Bank accounts the user confirmed by phone */
  confirmedBanks: string[];
  invoices: RiskInvoice[];
  /** Earlier invoices remembered from before (count only) */
  pastInvoices: number;
  /** Average earlier bill, in the same currency */
  pastAverage?: number;
}
export interface RiskFactor {
  id: string;
  points: number;
  title: string;
  detail: string;
}
export interface SupplierRisk {
  score: number;
  level: "low" | "medium" | "high";
  factors: RiskFactor[];
}

const digits = (s: string | null | undefined) => (s ?? "").replace(/\W/g, "").toUpperCase();

export function supplierRisk(x: RiskInput): SupplierRisk {
  const f: RiskFactor[] = [];
  const add = (id: string, points: number, title: string, detail: string) => f.push({ id, points, title, detail });

  if (!x.taxIdValid) add("tax-id", 30, "Tax number fails its check", "The tax number on their invoices is not a valid number for its country. Tax on these invoices may not be claimable.");
  if (x.registerValid === false) add("register", 25, "Not found in the official register", "A live register check said this tax number is not active.");

  const confirmed = new Set(x.confirmedBanks.map(digits));
  const trusted = digits(x.trustedBank);
  const accounts = [...new Set(x.invoices.map((i) => digits(i.bankAccount)).filter(Boolean))];
  const unverified = accounts.filter((a) => a !== trusted && ![...confirmed].some((c) => c.endsWith(a) || a.endsWith(c)));
  if (unverified.length && (trusted || accounts.length > 1))
    add("bank-change", 30, "Bank account changed and not verified", `${unverified.length} bank account${unverified.length > 1 ? "s" : ""} not seen before (…${unverified[0].slice(-4)}). Call the supplier on a number you already have before paying.`);

  const n = x.invoices.length;
  const held = x.invoices.filter((i) => i.status === "hold").length;
  const review = x.invoices.filter((i) => i.status === "review").length;
  if (held) add("held", Math.min(25, 10 + 5 * held), `${held} invoice${held > 1 ? "s" : ""} on hold`, "Vouch found problems that put tax or money at risk.");
  if (review && n) add("review", Math.min(10, 4 * review), `${review} invoice${review > 1 ? "s" : ""} need review`, "Smaller issues the supplier should correct.");

  const nums = x.invoices.map((i) => (i.number ?? "").trim().toUpperCase()).filter(Boolean);
  const dup = nums.filter((v, i) => nums.indexOf(v) !== i);
  if (dup.length) add("duplicate", 20, "Same invoice number billed twice", `Invoice ${dup[0]} appears more than once. Paying both is a common loss.`);

  const totals = x.invoices.map((i) => i.total ?? 0).filter((t) => t > 0);
  const base = x.pastAverage && x.pastAverage > 0 ? x.pastAverage : totals.length > 2 ? totals.slice(0, -1).reduce((a, b) => a + b, 0) / (totals.length - 1) : 0;
  const biggest = Math.max(0, ...totals);
  if (base > 0 && biggest > 3 * base) add("spike", 15, "Unusually large bill", `The largest bill is ${(biggest / base).toFixed(1)}× their usual amount.`);

  const noPo = x.invoices.filter((i) => !i.poNumber).length;
  if (n >= 2 && noPo === n) add("no-po", 5, "No purchase order on any invoice", "Bills that don't point to an order are harder to check.");

  if (x.pastInvoices + n <= 1) add("new", 10, "New supplier", "Only one invoice seen so far, so there is no history to compare with.");

  const score = Math.round(100 * (1 - f.reduce((p, k) => p * (1 - k.points / 100), 1)));
  f.sort((a, b) => b.points - a.points);
  return { score, level: score >= 50 ? "high" : score >= 20 ? "medium" : "low", factors: f };
}
