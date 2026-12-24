/*
  India: GST. Rates and rules as in force from 22 September 2025 (GST 2.0):
  main slabs 5% and 18%, a special 40% slab, nil, and special rates for precious metals and stones.
  Deterministic code only: every number in a finding is computed, never guessed by a model.
*/
import type { Invoice } from "../schema.js";
import { close, hasLineTax, lineTax, r2, type Region } from "./types.js";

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


export interface TaxMath {
  supplierState: string | null;
  placeOfSupply: string | null;
  interState: boolean | null;
  lines: Array<{ i: number; taxable: number; rate: number | null; expectedTax: number; chargedTax: number; split: "IGST" | "CGST+SGST" | "none" | "mixed" }>;
  expected: { taxable: number; cgst: number; sgst: number; igst: number; total: number };
  printed: { taxable: number | null; cgst: number | null; sgst: number | null; igst: number | null; total: number | null };
}

/** Recompute every line and the totals, with the IGST / CGST+SGST split India needs. */
export function computeIndiaTax(inv: Invoice): TaxMath {
  const supplierState = validateGstin(inv.supplier.taxId).stateCode ?? null;
  const pos = stateCodeOf(inv.placeOfSupply) ?? (inv.buyer.taxId ? (validateGstin(inv.buyer.taxId).stateCode ?? null) : null) ?? stateCodeOf(inv.buyer.state);
  const interState = supplierState && pos ? supplierState !== pos : null;
  const lines = inv.lines.map((l, i) => {
    const gross = l.quantity != null && l.unitPrice != null ? l.quantity * l.unitPrice - (l.discount ?? 0) : null;
    const taxable = r2(l.taxableValue ?? gross ?? 0);
    const rate = l.taxRate;
    const expectedTax = rate != null ? r2((taxable * rate) / 100) : 0;
    const c = l.cgst ?? 0,
      s = l.sgst ?? 0,
      g = l.igst ?? 0;
    const split = g > 0 && c + s > 0 ? "mixed" : g > 0 ? "IGST" : c + s > 0 ? "CGST+SGST" : "none";
    return { i, taxable, rate, expectedTax, chargedTax: r2(hasLineTax(l) ? lineTax(l) : 0), split: split as TaxMath["lines"][number]["split"] };
  });
  const taxable = r2(lines.reduce((a, l) => a + l.taxable, 0));
  const tax = r2(lines.reduce((a, l) => a + l.expectedTax, 0));
  const expected = interState === false ? { taxable, cgst: r2(tax / 2), sgst: r2(tax / 2), igst: 0, total: r2(taxable + tax) } : { taxable, cgst: 0, sgst: 0, igst: tax, total: r2(taxable + tax) };
  return { supplierState, placeOfSupply: pos, interState, lines, expected, printed: { taxable: inv.totals.taxableValue, cgst: inv.totals.cgst, sgst: inv.totals.sgst, igst: inv.totals.igst, total: inv.totals.grandTotal } };
}

export const india: Region = {
  id: "IN",
  name: "India",
  taxName: "GST",
  idLabel: "GSTIN",
  currency: "INR",
  countries: ["IN"],
  validateId: (raw) => {
    const g = validateGstin(raw);
    return { id: g.gstin, valid: g.valid, problems: g.problems, country: "IN", state: g.state, entity: g.entity };
  },
  looksLikeId: (raw) => /^\d{2}[A-Z]{5}\d{4}[A-Z][0-9A-Z]{3}$/.test(raw.replace(/\s/g, "").toUpperCase()),
  check(inv, ctx, add) {
    const money = ctx.money;
    // Buyer GSTIN must be on a B2B invoice.
    if (!inv.buyer.taxId) add({ code: "buyer-taxid-missing", severity: "warning", title: "Your GSTIN is not on the invoice", detail: "A B2B tax invoice must show the recipient's GSTIN, or you cannot claim the input tax credit.", ref: "Rule 46(d), CGST Rules" });
    // Invoice number format
    if (inv.invoiceNumber) {
      if (inv.invoiceNumber.length > 16) add({ code: "number-length", severity: "warning", title: "Invoice number is longer than 16 characters", detail: `“${inv.invoiceNumber}” has ${inv.invoiceNumber.length} characters; the limit is 16.`, ref: "Rule 46(b), CGST Rules" });
      if (/[^A-Za-z0-9/-]/.test(inv.invoiceNumber)) add({ code: "number-chars", severity: "warning", title: "Invoice number has characters that aren't allowed", detail: "Only letters, numbers, hyphen “-” and slash “/” are allowed.", found: inv.invoiceNumber, ref: "Rule 46(b), CGST Rules" });
    }
    // Rates and HSN
    const after2 = !inv.invoiceDate || inv.invoiceDate >= GST2_START;
    inv.lines.forEach((l, i) => {
      const n = i + 1;
      if (l.taxRate != null) {
        if (OLD_RATES.includes(l.taxRate) && after2)
          add({ code: "old-rate", severity: "warning", title: `Line ${n}: ${l.taxRate}% is an old GST rate`, detail: `Since 22 Sep 2025 the 12% and 28% slabs have been folded into 5%, 18% or 40%, apart from a few deferred items such as tobacco. Check the current rate for “${l.description ?? "this item"}”.`, found: `${l.taxRate}%`, ref: "Notifications 9/2025 to 17/2025-CT(R)" });
        else if (!VALID_RATES.includes(l.taxRate) && !OLD_RATES.includes(l.taxRate))
          add({ code: "bad-rate", severity: "error", title: `Line ${n}: ${l.taxRate}% is not a GST rate`, detail: `GST rates in force are ${VALID_RATES.join("%, ")}%.`, found: `${l.taxRate}%` });
      }
      if (!l.itemCode) add({ code: "no-hsn", severity: "warning", title: `Line ${n}: HSN/SAC code missing`, detail: "B2B invoices need at least a 4-digit HSN or SAC code (6 digits if the supplier's turnover is above ₹5 crore).", ref: "Rule 46(g), Notification 78/2020-CT" });
      else if (!/^\d{4}(\d{2})?(\d{2})?$/.test(l.itemCode.replace(/\s/g, ""))) add({ code: "bad-hsn", severity: "warning", title: `Line ${n}: HSN/SAC code looks wrong`, detail: "HSN/SAC codes are 4, 6 or 8 digits.", found: l.itemCode });
    });
    // IGST vs CGST + SGST
    const m = computeIndiaTax(inv);
    m.lines.forEach((l) => {
      const line = inv.lines[l.i];
      if (l.split === "mixed") add({ code: "mixed-tax", severity: "error", title: `Line ${l.i + 1}: both IGST and CGST/SGST charged`, detail: "A supply is either inter-state (IGST) or intra-state (CGST + SGST), never both." });
      if (m.interState === true && l.split === "CGST+SGST")
        add({ code: "wrong-tax-type", severity: "error", title: `Line ${l.i + 1}: CGST + SGST charged on an inter-state supply`, detail: `The supplier is in ${STATES[m.supplierState!]} and the place of supply is ${STATES[m.placeOfSupply!]}, so IGST applies. Tax paid under the wrong head is not available as credit and the supplier must correct it.`, ref: "Section 5, IGST Act; Section 77, CGST Act" });
      if (m.interState === false && l.split === "IGST")
        add({ code: "wrong-tax-type", severity: "error", title: `Line ${l.i + 1}: IGST charged on an intra-state supply`, detail: `Supplier and place of supply are both in ${STATES[m.supplierState!]}, so CGST + SGST apply, not IGST.`, ref: "Section 9, CGST Act; Section 77, CGST Act" });
      if (line.cgst != null && line.sgst != null && line.cgst > 0 && !close(line.cgst, line.sgst, line.cgst))
        add({ code: "cgst-sgst-unequal", severity: "error", title: `Line ${l.i + 1}: CGST and SGST are not equal`, detail: `CGST ${money(line.cgst)} and SGST ${money(line.sgst)} should be the same amount.` });
    });
    if (!m.placeOfSupply) add({ code: "no-pos", severity: "warning", title: "Place of supply not shown", detail: "Without it, nobody can confirm whether IGST or CGST + SGST is right.", ref: "Rule 46(n), CGST Rules" });
    // E-invoice
    if (!inv.irn && inv.buyer.taxId && (inv.totals.grandTotal ?? 0) > 0)
      add({ code: "no-irn", severity: "info", title: "No IRN (e-invoice number) shown", detail: "If the supplier's turnover is ₹5 crore or more, a B2B invoice without an IRN is not a valid invoice. Confirm the supplier's turnover, or ask for the e-invoice.", ref: "Rule 48(4), CGST Rules" });
    else if (inv.irn && !/^[0-9a-f]{64}$/i.test(inv.irn.replace(/\s/g, ""))) add({ code: "bad-irn", severity: "warning", title: "IRN doesn't look valid", detail: "An IRN is a 64-character hexadecimal hash.", found: inv.irn });
    // Foreign currency on a domestic Indian invoice
    if (inv.currency && inv.currency !== "INR" && ctx.supplierCountry === "IN") add({ code: "in-currency", severity: "warning", title: `Domestic invoice in ${inv.currency}`, detail: "A tax invoice between two Indian businesses should be in rupees." });
  },
};
