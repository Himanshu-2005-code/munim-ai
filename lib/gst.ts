/*
  Deterministic GST checks. No AI here: these are the "tools" the agents call,
  so every number in a finding is computed, never guessed by a model.
  Rates and rules are as in force from 22 September 2025 (GST 2.0):
  main slabs 5% and 18%, a special 40% slab, nil, and special rates for
  precious metals and stones.
*/
import type { Finding, Invoice } from "./schema.js";

export const STATES: Record<string, string> = {
  "01": "Jammu and Kashmir",
  "02": "Himachal Pradesh",
  "03": "Punjab",
  "04": "Chandigarh",
  "05": "Uttarakhand",
  "06": "Haryana",
  "07": "Delhi",
  "08": "Rajasthan",
  "09": "Uttar Pradesh",
  "10": "Bihar",
  "11": "Sikkim",
  "12": "Arunachal Pradesh",
  "13": "Nagaland",
  "14": "Manipur",
  "15": "Mizoram",
  "16": "Tripura",
  "17": "Meghalaya",
  "18": "Assam",
  "19": "West Bengal",
  "20": "Jharkhand",
  "21": "Odisha",
  "22": "Chhattisgarh",
  "23": "Madhya Pradesh",
  "24": "Gujarat",
  "26": "Dadra and Nagar Haveli and Daman and Diu",
  "27": "Maharashtra",
  "29": "Karnataka",
  "30": "Goa",
  "31": "Lakshadweep",
  "32": "Kerala",
  "33": "Tamil Nadu",
  "34": "Puducherry",
  "35": "Andaman and Nicobar Islands",
  "36": "Telangana",
  "37": "Andhra Pradesh",
  "38": "Ladakh",
  "97": "Other Territory",
};

const PAN_TYPES: Record<string, string> = {
  P: "Individual",
  C: "Company",
  H: "Hindu Undivided Family",
  F: "Firm / LLP",
  A: "Association of Persons",
  T: "Trust",
  B: "Body of Individuals",
  L: "Local Authority",
  J: "Artificial Juridical Person",
  G: "Government",
};

const B36 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/** GSTIN check character: Luhn mod 36 over the first 14 characters. */
export function gstinCheckChar(first14: string): string {
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const v = B36.indexOf(first14[i]);
    if (v < 0) return "?";
    const p = v * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(p / 36) + (p % 36);
  }
  return B36[(36 - (sum % 36)) % 36];
}

export interface GstinCheck {
  gstin: string;
  valid: boolean;
  problems: string[];
  stateCode?: string;
  state?: string;
  pan?: string;
  entity?: string;
}

export function validateGstin(raw: string | null | undefined): GstinCheck {
  const gstin = (raw ?? "").replace(/\s+/g, "").toUpperCase();
  const problems: string[] = [];
  if (!gstin) return { gstin, valid: false, problems: ["No GSTIN printed."] };
  if (gstin.length !== 15) problems.push(`Has ${gstin.length} characters; a GSTIN has 15.`);
  const stateCode = gstin.slice(0, 2);
  const pan = gstin.slice(2, 12);
  if (!STATES[stateCode]) problems.push(`“${stateCode}” is not a GST state code.`);
  if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan)) problems.push("Characters 3–12 are not a valid PAN pattern.");
  else if (!PAN_TYPES[pan[3]]) problems.push(`PAN entity letter “${pan[3]}” is not a known type.`);
  if (gstin.length === 15) {
    if (!/[1-9A-Z]/.test(gstin[12])) problems.push("Character 13 (registration number) must be 1–9 or A–Z.");
    if (gstin[13] !== "Z") problems.push("Character 14 should be “Z”.");
    const expected = gstinCheckChar(gstin.slice(0, 14));
    if (gstin[14] !== expected) problems.push(`Check character is “${gstin[14]}” but should be “${expected}”: the number is mistyped or made up.`);
  }
  return {
    gstin,
    valid: problems.length === 0,
    problems,
    stateCode,
    state: STATES[stateCode],
    pan,
    entity: PAN_TYPES[pan[3]],
  };
}

/** Find a state code from a place-of-supply string like "27-Maharashtra", "Maharashtra (27)" or "Delhi". */
export function stateCodeOf(text: string | null | undefined): string | null {
  if (!text) return null;
  const t = text.trim();
  const num = t.match(/\b(\d{2})\b/);
  if (num && STATES[num[1]]) return num[1];
  const low = t.toLowerCase();
  for (const [code, name] of Object.entries(STATES)) if (low.includes(name.toLowerCase())) return code;
  if (/new delhi|\bnct\b/.test(low)) return "07";
  if (/orissa/.test(low)) return "21";
  if (/bombay|mumbai/.test(low)) return "27";
  return null;
}

export const VALID_RATES = [0, 0.1, 0.25, 1.5, 3, 5, 18, 40];
export const OLD_RATES = [12, 28];
export const GST2_START = "2025-09-22";

const money = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const r2 = (n: number) => Math.round(n * 100) / 100;
/** Tolerance: half a rupee per line, or 0.1% of the amount, whichever is bigger. */
const close = (a: number, b: number, base = 0) => Math.abs(a - b) <= Math.max(0.5, Math.abs(base) * 0.001);

export interface TaxMath {
  supplierState: string | null;
  placeOfSupply: string | null;
  interState: boolean | null;
  lines: Array<{ i: number; taxable: number; rate: number | null; expectedTax: number; chargedTax: number; split: "IGST" | "CGST+SGST" | "none" | "mixed" }>;
  expected: { taxable: number; cgst: number; sgst: number; igst: number; total: number };
  printed: { taxable: number | null; cgst: number | null; sgst: number | null; igst: number | null; total: number | null };
}

/** Recompute every line and the totals from the printed quantities, prices and rates. */
export function computeTax(inv: Invoice): TaxMath {
  const supplierState = validateGstin(inv.supplier.gstin).stateCode ?? null;
  const pos = stateCodeOf(inv.placeOfSupply) ?? (inv.buyer.gstin ? validateGstin(inv.buyer.gstin).stateCode ?? null : null) ?? stateCodeOf(inv.buyer.state);
  const interState = supplierState && pos ? supplierState !== pos : null;
  const lines = inv.lines.map((l, i) => {
    const gross = l.quantity != null && l.unitPrice != null ? l.quantity * l.unitPrice - (l.discount ?? 0) : null;
    const taxable = r2(l.taxableValue ?? gross ?? 0);
    const rate = l.gstRate;
    const expectedTax = rate != null ? r2((taxable * rate) / 100) : 0;
    const c = l.cgst ?? 0,
      s = l.sgst ?? 0,
      g = l.igst ?? 0;
    const split = g > 0 && c + s > 0 ? "mixed" : g > 0 ? "IGST" : c + s > 0 ? "CGST+SGST" : "none";
    return { i, taxable, rate, expectedTax, chargedTax: r2(c + s + g), split: split as TaxMath["lines"][number]["split"] };
  });
  const taxable = r2(lines.reduce((a, l) => a + l.taxable, 0));
  const tax = r2(lines.reduce((a, l) => a + l.expectedTax, 0));
  const expected =
    interState === false
      ? { taxable, cgst: r2(tax / 2), sgst: r2(tax / 2), igst: 0, total: r2(taxable + tax) }
      : { taxable, cgst: 0, sgst: 0, igst: tax, total: r2(taxable + tax) };
  return {
    supplierState,
    placeOfSupply: pos,
    interState,
    lines,
    expected,
    printed: { taxable: inv.totals.taxableValue, cgst: inv.totals.cgst, sgst: inv.totals.sgst, igst: inv.totals.igst, total: inv.totals.grandTotal },
  };
}

/** Run every rule on one invoice. Returns findings with exact expected vs found values. */
export function checkInvoice(label: string, inv: Invoice, opts: { buyerGstin?: string; today?: string } = {}): Finding[] {
  const out: Finding[] = [];
  const add = (f: Omit<Finding, "invoice" | "source">) => out.push({ invoice: label, source: "rule", ...f });
  const today = opts.today ?? new Date().toISOString().slice(0, 10);

  // Document type
  if (inv.documentType && /proforma|quotation|estimate|delivery challan/i.test(inv.documentType)) {
    add({ code: "not-tax-invoice", severity: "error", title: "Not a tax invoice", detail: `The document says “${inv.documentType}”. Input tax credit can only be claimed on a tax invoice.`, ref: "Section 16(2)(a), CGST Act" });
  }

  // Supplier GSTIN
  const sup = validateGstin(inv.supplier.gstin);
  if (!sup.valid) add({ code: "supplier-gstin", severity: "error", title: inv.supplier.gstin ? "Supplier GSTIN is invalid" : "Supplier GSTIN is missing", detail: sup.problems.join(" "), found: inv.supplier.gstin ?? "—", ref: "Rule 46(a), CGST Rules" });

  // Buyer GSTIN
  if (inv.buyer.gstin) {
    const buy = validateGstin(inv.buyer.gstin);
    if (!buy.valid) add({ code: "buyer-gstin", severity: "error", title: "Buyer GSTIN is invalid", detail: buy.problems.join(" "), found: inv.buyer.gstin, ref: "Rule 46(d), CGST Rules" });
    if (opts.buyerGstin && buy.gstin !== opts.buyerGstin.toUpperCase().replace(/\s+/g, ""))
      add({ code: "buyer-mismatch", severity: "error", title: "Billed to a different GSTIN", detail: "The buyer GSTIN on the invoice is not yours, so this credit will not appear against your GSTIN in GSTR-2B.", expected: opts.buyerGstin, found: inv.buyer.gstin, ref: "Section 16(2), CGST Act" });
  } else {
    add({ code: "buyer-gstin-missing", severity: "warning", title: "Your GSTIN is not on the invoice", detail: "A B2B tax invoice must show the recipient's GSTIN, or you cannot claim the input tax credit.", ref: "Rule 46(d), CGST Rules" });
  }

  // Invoice number and date
  if (!inv.invoiceNumber) add({ code: "no-number", severity: "error", title: "Invoice number missing", detail: "Every tax invoice needs a serial number.", ref: "Rule 46(b), CGST Rules" });
  else {
    if (inv.invoiceNumber.length > 16) add({ code: "number-length", severity: "warning", title: "Invoice number is longer than 16 characters", detail: `“${inv.invoiceNumber}” has ${inv.invoiceNumber.length} characters; the limit is 16.`, ref: "Rule 46(b), CGST Rules" });
    if (/[^A-Za-z0-9/-]/.test(inv.invoiceNumber)) add({ code: "number-chars", severity: "warning", title: "Invoice number has characters that aren't allowed", detail: "Only letters, numbers, hyphen “-” and slash “/” are allowed.", found: inv.invoiceNumber, ref: "Rule 46(b), CGST Rules" });
  }
  if (!inv.invoiceDate || !/^\d{4}-\d{2}-\d{2}$/.test(inv.invoiceDate) || isNaN(Date.parse(inv.invoiceDate))) {
    add({ code: "no-date", severity: "error", title: "Invoice date missing or unreadable", detail: "A tax invoice must show its date of issue.", found: inv.invoiceDate ?? "—", ref: "Rule 46(c), CGST Rules" });
  } else if (inv.invoiceDate > today) {
    add({ code: "future-date", severity: "error", title: "Invoice is dated in the future", detail: `Dated ${inv.invoiceDate}, after today (${today}).`, found: inv.invoiceDate });
  }

  // Rates
  const after2 = !inv.invoiceDate || inv.invoiceDate >= GST2_START;
  inv.lines.forEach((l, i) => {
    const n = i + 1;
    if (l.gstRate == null) return;
    if (OLD_RATES.includes(l.gstRate) && after2)
      add({ code: "old-rate", severity: "warning", title: `Line ${n}: ${l.gstRate}% is an old GST rate`, detail: `Since 22 Sep 2025 the 12% and 28% slabs have been folded into 5%, 18% or 40%, apart from a few deferred items such as tobacco. Check the current rate for “${l.description ?? "this item"}”.`, found: `${l.gstRate}%`, ref: "Notifications 9/2025 to 17/2025-CT(R)" });
    else if (!VALID_RATES.includes(l.gstRate) && !OLD_RATES.includes(l.gstRate))
      add({ code: "bad-rate", severity: "error", title: `Line ${n}: ${l.gstRate}% is not a GST rate`, detail: `GST rates in force are ${VALID_RATES.join("%, ")}%.`, found: `${l.gstRate}%` });
    if (!l.hsn) add({ code: "no-hsn", severity: "warning", title: `Line ${n}: HSN/SAC code missing`, detail: "B2B invoices need at least a 4-digit HSN or SAC code (6 digits if the supplier's turnover is above ₹5 crore).", ref: "Rule 46(g), Notification 78/2020-CT" });
    else if (!/^\d{4}(\d{2})?(\d{2})?$/.test(l.hsn.replace(/\s/g, ""))) add({ code: "bad-hsn", severity: "warning", title: `Line ${n}: HSN/SAC code looks wrong`, detail: "HSN/SAC codes are 4, 6 or 8 digits.", found: l.hsn });
  });

  // Tax maths
  const m = computeTax(inv);
  m.lines.forEach((l) => {
    const line = inv.lines[l.i];
    if (line.quantity != null && line.unitPrice != null && line.taxableValue != null) {
      const gross = r2(line.quantity * line.unitPrice - (line.discount ?? 0));
      if (!close(gross, line.taxableValue, gross)) add({ code: "line-value", severity: "error", title: `Line ${l.i + 1}: quantity × price doesn't match`, detail: `${line.quantity} × ${money(line.unitPrice)}${line.discount ? ` − ${money(line.discount)}` : ""} = ${money(gross)}, but the invoice shows ${money(line.taxableValue)}.`, expected: money(gross), found: money(line.taxableValue) });
    }
    if (l.rate != null && !close(l.expectedTax, l.chargedTax, l.expectedTax) && l.split !== "none")
      add({ code: "line-tax", severity: "error", title: `Line ${l.i + 1}: tax amount is wrong`, detail: `${l.rate}% of ${money(l.taxable)} is ${money(l.expectedTax)}, but ${money(l.chargedTax)} is charged.`, expected: money(l.expectedTax), found: money(l.chargedTax) });
    if (l.split === "mixed") add({ code: "mixed-tax", severity: "error", title: `Line ${l.i + 1}: both IGST and CGST/SGST charged`, detail: "A supply is either inter-state (IGST) or intra-state (CGST + SGST), never both." });
    if (m.interState === true && l.split === "CGST+SGST")
      add({ code: "wrong-tax-type", severity: "error", title: `Line ${l.i + 1}: CGST + SGST charged on an inter-state supply`, detail: `The supplier is in ${STATES[m.supplierState!]} and the place of supply is ${STATES[m.placeOfSupply!]}, so IGST applies. Tax paid under the wrong head is not available as credit and the supplier must correct it.`, ref: "Section 5, IGST Act; Section 77, CGST Act" });
    if (m.interState === false && l.split === "IGST")
      add({ code: "wrong-tax-type", severity: "error", title: `Line ${l.i + 1}: IGST charged on an intra-state supply`, detail: `Supplier and place of supply are both in ${STATES[m.supplierState!]}, so CGST + SGST apply, not IGST.`, ref: "Section 9, CGST Act; Section 77, CGST Act" });
    if (line.cgst != null && line.sgst != null && line.cgst > 0 && !close(line.cgst, line.sgst, line.cgst))
      add({ code: "cgst-sgst-unequal", severity: "error", title: `Line ${l.i + 1}: CGST and SGST are not equal`, detail: `CGST ${money(line.cgst)} and SGST ${money(line.sgst)} should be the same amount.` });
  });
  if (!m.placeOfSupply) add({ code: "no-pos", severity: "warning", title: "Place of supply not shown", detail: "Without it, nobody can confirm whether IGST or CGST + SGST is right.", ref: "Rule 46(n), CGST Rules" });

  const p = m.printed;
  if (p.taxable != null && !close(p.taxable, m.expected.taxable, p.taxable))
    add({ code: "total-taxable", severity: "error", title: "Taxable total doesn't add up", detail: `The lines add up to ${money(m.expected.taxable)}, but the total shows ${money(p.taxable)}.`, expected: money(m.expected.taxable), found: money(p.taxable) });
  const printedTax = (p.cgst ?? 0) + (p.sgst ?? 0) + (p.igst ?? 0);
  const lineTax = m.lines.reduce((a, l) => a + l.chargedTax, 0);
  if (!close(printedTax, lineTax, printedTax))
    add({ code: "total-tax", severity: "error", title: "Tax total doesn't match the lines", detail: `Tax on the lines adds up to ${money(r2(lineTax))}, but the totals show ${money(r2(printedTax))}.`, expected: money(r2(lineTax)), found: money(r2(printedTax)) });
  if (p.total != null) {
    const base = (p.taxable ?? m.expected.taxable) + printedTax;
    const ro = inv.totals.roundOff ?? 0;
    if (Math.abs(ro) > 1) add({ code: "round-off", severity: "warning", title: "Round-off is more than ₹1", detail: `Round-off of ${money(ro)} is unusually large.`, found: money(ro) });
    if (!close(p.total, base + ro, p.total)) add({ code: "grand-total", severity: "error", title: "Grand total is wrong", detail: `Taxable ${money(r2(p.taxable ?? m.expected.taxable))} + tax ${money(r2(printedTax))}${ro ? ` + round-off ${money(ro)}` : ""} = ${money(r2(base + ro))}, but the invoice asks for ${money(p.total)}.`, expected: money(r2(base + ro)), found: money(p.total) });
  }

  // E-invoice
  if (!inv.irn && inv.buyer.gstin && (p.total ?? 0) > 0)
    add({ code: "no-irn", severity: "info", title: "No IRN (e-invoice number) shown", detail: "If the supplier's turnover is ₹5 crore or more, a B2B invoice without an IRN is not a valid invoice. Confirm the supplier's turnover, or ask for the e-invoice.", ref: "Rule 48(4), CGST Rules" });
  else if (inv.irn && !/^[0-9a-f]{64}$/i.test(inv.irn.replace(/\s/g, "")))
    add({ code: "bad-irn", severity: "warning", title: "IRN doesn't look valid", detail: "An IRN is a 64-character hexadecimal hash.", found: inv.irn });
  return out;
}

/** Checks that need the whole batch: duplicates, split billing, the same GSTIN under two names. */
export function checkBatch(items: Array<{ label: string; inv: Invoice }>, opts: { approvalLimit?: number } = {}): Finding[] {
  const out: Finding[] = [];
  const key = (i: Invoice) => `${(i.supplier.gstin ?? i.supplier.name ?? "").toUpperCase()}|${(i.invoiceNumber ?? "").toUpperCase()}`;
  const seen = new Map<string, string>();
  for (const { label, inv } of items) {
    if (!inv.invoiceNumber) continue;
    const k = key(inv);
    const prev = seen.get(k);
    if (prev) out.push({ invoice: label, source: "rule", code: "duplicate", severity: "error", title: "Duplicate invoice", detail: `Same supplier and invoice number “${inv.invoiceNumber}” as ${prev}. Paying both would pay twice.` });
    else seen.set(k, label);
  }
  // Same supplier, same amount, same date, different numbers: possible duplicate billing.
  for (let a = 0; a < items.length; a++)
    for (let b = a + 1; b < items.length; b++) {
      const x = items[a].inv,
        y = items[b].inv;
      if (x.supplier.gstin && x.supplier.gstin === y.supplier.gstin && x.totals.grandTotal && x.totals.grandTotal === y.totals.grandTotal && x.invoiceDate === y.invoiceDate && x.invoiceNumber !== y.invoiceNumber)
        out.push({ invoice: items[b].label, source: "rule", code: "same-amount", severity: "warning", title: "Same supplier, date and amount as another invoice", detail: `${items[a].label} and ${items[b].label} have the same total and date with different numbers. Check it isn't billed twice.` });
    }
  // One GSTIN, different supplier names.
  const names = new Map<string, Set<string>>();
  for (const { inv } of items) {
    const g = inv.supplier.gstin?.toUpperCase();
    if (!g || !inv.supplier.name) continue;
    if (!names.has(g)) names.set(g, new Set());
    names.get(g)!.add(inv.supplier.name.trim().toLowerCase());
  }
  for (const [g, set] of names)
    if (set.size > 1) {
      const label = items.find((i) => i.inv.supplier.gstin?.toUpperCase() === g)!.label;
      out.push({ invoice: label, source: "rule", code: "gstin-names", severity: "warning", title: "One GSTIN, different supplier names", detail: `GSTIN ${g} appears with ${set.size} different names: ${[...set].join(", ")}.` });
    }
  // Split billing just under an approval limit.
  if (opts.approvalLimit) {
    const lim = opts.approvalLimit;
    const bySup = new Map<string, Array<{ label: string; total: number }>>();
    for (const { label, inv } of items) {
      const t = inv.totals.grandTotal ?? 0;
      if (!inv.supplier.gstin || t < lim * 0.85 || t >= lim) continue;
      const list = bySup.get(inv.supplier.gstin) ?? [];
      list.push({ label, total: t });
      bySup.set(inv.supplier.gstin, list);
    }
    for (const list of bySup.values())
      if (list.length >= 2)
        for (const item of list)
          out.push({ invoice: item.label, source: "rule", code: "split-billing", severity: "warning", title: "Invoices just under your approval limit", detail: `${list.length} invoices from the same supplier are each just below ${money(lim)} (${list.map((l) => l.label).join(", ")}), together ${money(list.reduce((a, l) => a + l.total, 0))}. Splitting a bill can be a way to avoid approval.` });
  }
  return out;
}
