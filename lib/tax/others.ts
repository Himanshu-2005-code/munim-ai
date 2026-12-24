/*
  Tax packs for the UK, US, Canada, Australia, Singapore and the UAE.
  Each pack validates the local tax registration number, knows the rates in force in 2026,
  and adds the local rules that most often make an invoice unusable for a tax claim.
*/
import { isEuCountry } from "./eu.js";
import { clean, type IdCheck, type Region } from "./types.js";

/* ---------- United Kingdom: VAT ---------- */
export function validateUkVat(raw: string | null | undefined): IdCheck {
  const id = clean(raw);
  if (!id) return { id, valid: false, problems: ["No VAT number printed."] };
  const m = id.match(/^(GB|XI)?(\d{9}|\d{12}|GD\d{3}|HA\d{3})$/);
  if (!m) return { id, valid: false, problems: ["A UK VAT number is GB followed by 9 digits."] };
  const body = m[2];
  if (/^\d/.test(body)) {
    const d = body.slice(0, 9);
    const total = [8, 7, 6, 5, 4, 3, 2].reduce((a, w, i) => a + w * Number(d[i]), 0) + Number(d.slice(7, 9));
    if (total % 97 !== 0 && (total + 55) % 97 !== 0) return { id, valid: false, problems: ["The check digits are wrong: the number is mistyped or made up."], country: "GB" };
  }
  return { id, valid: true, problems: [], country: "GB", entity: m[1] === "XI" ? "Northern Ireland" : "Great Britain" };
}
export const uk: Region = {
  id: "GB",
  name: "United Kingdom",
  taxName: "VAT",
  idLabel: "VAT number",
  currency: "GBP",
  countries: ["GB"],
  validateId: validateUkVat,
  looksLikeId: (raw) => /^(GB|XI)\d{9}$/.test(clean(raw)),
  check(inv, ctx, add) {
    inv.lines.forEach((l, i) => {
      if (l.taxRate != null && ![20, 5, 0].includes(l.taxRate)) add({ code: "gb-rate", severity: "error", title: `Line ${i + 1}: ${l.taxRate}% is not a UK VAT rate`, detail: "UK VAT rates are 20%, 5% and 0%.", found: `${l.taxRate}%` });
    });
    const taxed = (inv.totals.tax ?? 0) > 0 || inv.lines.some((l) => (l.taxRate ?? 0) > 0);
    if (ctx.supplierCountry === "GB" && ctx.entity && ctx.entity.country !== "GB" && taxed)
      add({ code: "gb-export-vat", severity: "warning", title: "UK VAT charged to a business abroad", detail: `You are in ${ctx.entity.country}. Goods exported from the UK are zero-rated, and most business services to customers abroad are outside the scope of UK VAT. UK VAT can only be reclaimed through HMRC's overseas refund scheme.`, ref: "VAT Notice 703 and 741A" });
    if (ctx.entity?.country === "GB" && ctx.supplierCountry && isEuCountry(ctx.supplierCountry) && taxed)
      add({ code: "gb-foreign-vat", severity: "warning", title: "EU VAT charged to your UK business", detail: "B2B services from the EU to a UK business are usually reverse-charged: you account for UK VAT yourself. Foreign VAT is not reclaimable on your UK return." });
  },
};

/* ---------- United States: sales tax ---------- */
export const US_STATES: Record<string, { name: string; rate: number }> = {
  AL: { name: "Alabama", rate: 4 }, AK: { name: "Alaska", rate: 0 }, AZ: { name: "Arizona", rate: 5.6 }, AR: { name: "Arkansas", rate: 6.5 }, CA: { name: "California", rate: 7.25 },
  CO: { name: "Colorado", rate: 2.9 }, CT: { name: "Connecticut", rate: 6.35 }, DE: { name: "Delaware", rate: 0 }, DC: { name: "District of Columbia", rate: 6 }, FL: { name: "Florida", rate: 6 },
  GA: { name: "Georgia", rate: 4 }, HI: { name: "Hawaii", rate: 4 }, ID: { name: "Idaho", rate: 6 }, IL: { name: "Illinois", rate: 6.25 }, IN: { name: "Indiana", rate: 7 },
  IA: { name: "Iowa", rate: 6 }, KS: { name: "Kansas", rate: 6.5 }, KY: { name: "Kentucky", rate: 6 }, LA: { name: "Louisiana", rate: 5 }, ME: { name: "Maine", rate: 5.5 },
  MD: { name: "Maryland", rate: 6 }, MA: { name: "Massachusetts", rate: 6.25 }, MI: { name: "Michigan", rate: 6 }, MN: { name: "Minnesota", rate: 6.875 }, MS: { name: "Mississippi", rate: 7 },
  MO: { name: "Missouri", rate: 4.225 }, MT: { name: "Montana", rate: 0 }, NE: { name: "Nebraska", rate: 5.5 }, NV: { name: "Nevada", rate: 6.85 }, NH: { name: "New Hampshire", rate: 0 },
  NJ: { name: "New Jersey", rate: 6.625 }, NM: { name: "New Mexico", rate: 4.875 }, NY: { name: "New York", rate: 4 }, NC: { name: "North Carolina", rate: 4.75 }, ND: { name: "North Dakota", rate: 5 },
  OH: { name: "Ohio", rate: 5.75 }, OK: { name: "Oklahoma", rate: 4.5 }, OR: { name: "Oregon", rate: 0 }, PA: { name: "Pennsylvania", rate: 6 }, RI: { name: "Rhode Island", rate: 7 },
  SC: { name: "South Carolina", rate: 6 }, SD: { name: "South Dakota", rate: 4.2 }, TN: { name: "Tennessee", rate: 7 }, TX: { name: "Texas", rate: 6.25 }, UT: { name: "Utah", rate: 6.1 },
  VT: { name: "Vermont", rate: 6 }, VA: { name: "Virginia", rate: 5.3 }, WA: { name: "Washington", rate: 6.5 }, WV: { name: "West Virginia", rate: 6 }, WI: { name: "Wisconsin", rate: 5 }, WY: { name: "Wyoming", rate: 4 },
};
/** Highest combined state + local rate anywhere in the US is about 11.5%. */
export const US_MAX_RATE = 11.5;
export function usStateOf(text: string | null | undefined): string | null {
  if (!text) return null;
  const t = text.trim();
  const code = t.toUpperCase().match(/(?:^|[\s,])([A-Z]{2})(?:\s+\d{5}(?:-\d{4})?)?\s*$/) ?? t.toUpperCase().match(/^([A-Z]{2})$/);
  if (code && US_STATES[code[1]]) return code[1];
  const low = t.toLowerCase();
  for (const [c, s] of Object.entries(US_STATES)) if (low.includes(s.name.toLowerCase())) return c;
  return null;
}
const EIN_PREFIXES = new Set("01 02 03 04 05 06 10 11 12 13 14 15 16 20 21 22 23 24 25 26 27 30 31 32 33 34 35 36 37 38 39 40 41 42 43 44 45 46 47 48 50 51 52 53 54 55 56 57 58 59 60 61 62 63 64 65 66 67 68 71 72 73 74 75 76 77 80 81 82 83 84 85 86 87 88 90 91 92 93 94 95 98 99".split(" "));
export function validateEin(raw: string | null | undefined): IdCheck {
  const id = (raw ?? "").replace(/\s/g, "");
  if (!id) return { id, valid: false, problems: ["No EIN printed."] };
  const d = id.replace(/-/g, "");
  if (!/^\d{9}$/.test(d)) return { id, valid: false, problems: ["An EIN is 9 digits, written XX-XXXXXXX."] };
  if (!EIN_PREFIXES.has(d.slice(0, 2))) return { id, valid: false, problems: [`“${d.slice(0, 2)}” is not a prefix the IRS issues.`], country: "US" };
  return { id: `${d.slice(0, 2)}-${d.slice(2)}`, valid: true, problems: [], country: "US" };
}
export const us: Region = {
  id: "US",
  name: "United States",
  taxName: "Sales tax",
  idLabel: "EIN",
  currency: "USD",
  countries: ["US"],
  validateId: validateEin,
  looksLikeId: (raw) => /^\d{2}-\d{7}$/.test(raw.trim()),
  check(inv, ctx, add) {
    const state = usStateOf(inv.placeOfSupply) ?? usStateOf(inv.buyer.state) ?? usStateOf(inv.buyer.address) ?? ctx.entity?.state ?? null;
    const charged = (inv.totals.tax ?? 0) > 0 || inv.lines.some((l) => (l.taxRate ?? 0) > 0);
    inv.lines.forEach((l, i) => {
      if (l.taxRate != null && l.taxRate > US_MAX_RATE) add({ code: "us-rate", severity: "error", title: `Line ${i + 1}: ${l.taxRate}% is higher than any US sales tax`, detail: `No US state and local rate combined is above about ${US_MAX_RATE}%.`, found: `${l.taxRate}%` });
    });
    if (state && charged) {
      const s = US_STATES[state];
      if (s.rate === 0 && state !== "AK") add({ code: "us-no-sales-tax", severity: "error", title: `Sales tax charged on a delivery to ${s.name}`, detail: `${s.name} has no state sales tax, so this charge looks wrong. Ask the supplier to remove it.` });
      const low = inv.lines.find((l) => l.taxRate != null && l.taxRate > 0 && l.taxRate < s.rate);
      if (low && s.rate > 0) add({ code: "us-rate-low", severity: "warning", title: `Rate is below the ${s.name} state rate`, detail: `${low.taxRate}% is less than ${s.name}'s state rate of ${s.rate}%. You may owe the difference as use tax.`, found: `${low.taxRate}%`, expected: `≥ ${s.rate}%` });
    }
    if (state && !charged && US_STATES[state].rate > 0 && ctx.supplierCountry && ctx.supplierCountry !== "US") return;
    if (state && !charged && US_STATES[state].rate > 0) add({ code: "us-use-tax", severity: "info", title: "No sales tax charged", detail: `If what you bought is taxable in ${US_STATES[state].name}, you may owe use tax on it yourself.` });
  },
};

/* ---------- Canada: GST / HST ---------- */
export const CA_PROVINCES: Record<string, { name: string; rates: number[] }> = {
  AB: { name: "Alberta", rates: [5] }, BC: { name: "British Columbia", rates: [5, 12] }, MB: { name: "Manitoba", rates: [5, 12] }, NB: { name: "New Brunswick", rates: [15] },
  NL: { name: "Newfoundland and Labrador", rates: [15] }, NS: { name: "Nova Scotia", rates: [14] }, NT: { name: "Northwest Territories", rates: [5] }, NU: { name: "Nunavut", rates: [5] },
  ON: { name: "Ontario", rates: [13] }, PE: { name: "Prince Edward Island", rates: [15] }, QC: { name: "Quebec", rates: [5, 14.975] }, SK: { name: "Saskatchewan", rates: [5, 11] }, YT: { name: "Yukon", rates: [5] },
};
export function caProvinceOf(text: string | null | undefined): string | null {
  if (!text) return null;
  const up = text.toUpperCase();
  const code = up.match(/\b(AB|BC|MB|NB|NL|NS|NT|NU|ON|PE|QC|SK|YT)\b/);
  if (code) return code[1];
  for (const [c, p] of Object.entries(CA_PROVINCES)) if (up.includes(p.name.toUpperCase())) return c;
  return null;
}
export function validateBn(raw: string | null | undefined): IdCheck {
  const id = clean(raw);
  if (!id) return { id, valid: false, problems: ["No GST/HST number printed."] };
  const m = id.match(/^(\d{9})(RT\d{4})?$/);
  if (!m) return { id, valid: false, problems: ["A GST/HST number is a 9-digit business number followed by RT and 4 digits."] };
  let sum = 0;
  for (let i = 0; i < 9; i++) {
    let d = Number(m[1][8 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  if (sum % 10 !== 0) return { id, valid: false, problems: ["The check digit is wrong: the number is mistyped or made up."], country: "CA" };
  return { id, valid: true, problems: m[2] ? [] : [], country: "CA" };
}
export const canada: Region = {
  id: "CA",
  name: "Canada",
  taxName: "GST/HST",
  idLabel: "GST/HST number",
  currency: "CAD",
  countries: ["CA"],
  validateId: validateBn,
  looksLikeId: (raw) => /^\d{9}RT\d{4}$/.test(clean(raw)),
  check(inv, ctx, add) {
    const prov = caProvinceOf(inv.placeOfSupply) ?? caProvinceOf(inv.buyer.state) ?? caProvinceOf(inv.buyer.address) ?? (ctx.entity?.state ? caProvinceOf(ctx.entity.state) : null);
    if (!prov) return;
    const p = CA_PROVINCES[prov];
    inv.lines.forEach((l, i) => {
      if (l.taxRate != null && l.taxRate > 0 && !p.rates.includes(l.taxRate))
        add({ code: "ca-rate", severity: "error", title: `Line ${i + 1}: ${l.taxRate}% is not the rate for ${p.name}`, detail: `Supplies to ${p.name} carry ${p.rates.join("% or ")}% (GST/HST${p.rates.length > 1 ? " plus provincial tax" : ""}).`, found: `${l.taxRate}%`, expected: `${p.rates[p.rates.length - 1]}%` });
    });
  },
};

/* ---------- Australia: GST ---------- */
export function validateAbn(raw: string | null | undefined): IdCheck {
  const id = clean(raw);
  if (!id) return { id, valid: false, problems: ["No ABN printed."] };
  if (!/^\d{11}$/.test(id)) return { id, valid: false, problems: ["An ABN is 11 digits."] };
  const w = [10, 1, 3, 5, 7, 9, 11, 13, 15, 17, 19];
  const sum = w.reduce((a, x, i) => a + x * (Number(id[i]) - (i === 0 ? 1 : 0)), 0);
  if (sum % 89 !== 0) return { id, valid: false, problems: ["The ABN checksum is wrong: the number is mistyped or made up."], country: "AU" };
  return { id, valid: true, problems: [], country: "AU" };
}
export const australia: Region = {
  id: "AU",
  name: "Australia",
  taxName: "GST",
  idLabel: "ABN",
  currency: "AUD",
  countries: ["AU"],
  validateId: validateAbn,
  looksLikeId: (raw) => /^\d{2}\s?\d{3}\s?\d{3}\s?\d{3}$/.test(raw.trim()),
  check(inv, _ctx, add) {
    const total = inv.totals.grandTotal ?? 0;
    const taxed = (inv.totals.tax ?? 0) > 0 || inv.lines.some((l) => (l.taxRate ?? 0) > 0);
    inv.lines.forEach((l, i) => {
      if (l.taxRate != null && ![10, 0].includes(l.taxRate)) add({ code: "au-rate", severity: "error", title: `Line ${i + 1}: ${l.taxRate}% is not Australian GST`, detail: "Australian GST is 10%; GST-free items are 0%.", found: `${l.taxRate}%` });
    });
    if (taxed && total > 82.5 && !/tax invoice/i.test(inv.documentType ?? ""))
      add({ code: "au-not-tax-invoice", severity: "warning", title: "Not labelled a tax invoice", detail: "To claim GST credits on purchases over A$82.50, the document must be intended as a tax invoice (normally titled “Tax invoice”).", ref: "A New Tax System (GST) Act 1999, s 29-70" });
    if (taxed && total >= 1000 && !inv.buyer.taxId && !inv.buyer.name)
      add({ code: "au-buyer-id", severity: "warning", title: "Your name or ABN is missing", detail: "Tax invoices of A$1,000 or more must show the buyer's identity or ABN.", ref: "GST Regulations 29-70.01" });
    else if (taxed && total >= 1000 && !inv.buyer.taxId)
      add({ code: "au-buyer-id", severity: "info", title: "Your ABN isn't shown", detail: "Tax invoices of A$1,000 or more must show the buyer's identity or ABN. Your name is shown, which is enough." });
  },
};

/* ---------- Singapore: GST (format check; IRAS publishes no single check-digit rule for all UEN types) ---------- */
export function validateSgGst(raw: string | null | undefined): IdCheck {
  const id = clean(raw);
  if (!id) return { id, valid: false, problems: ["No GST registration number printed."] };
  const ok = /^\d{8}[A-Z]$/.test(id) || /^(19|20)\d{2}\d{5}[A-Z]$/.test(id) || /^[TSR]\d{2}[A-Z]{2}\d{4}[A-Z]$/.test(id) || /^M[0-9A-Z]\d{7}[0-9A-Z]$/.test(id);
  return ok ? { id, valid: true, problems: [], country: "SG" } : { id, valid: false, problems: ["Doesn't match a Singapore UEN or GST registration number format."] };
}
export const singapore: Region = {
  id: "SG",
  name: "Singapore",
  taxName: "GST",
  idLabel: "GST reg. no.",
  currency: "SGD",
  countries: ["SG"],
  validateId: validateSgGst,
  looksLikeId: (raw) => /^M[0-9A-Z]\d{7}[0-9A-Z]$/.test(clean(raw)),
  check(inv, _ctx, add) {
    const year = Number((inv.invoiceDate ?? "2026").slice(0, 4));
    const rate = year >= 2024 ? 9 : year === 2023 ? 8 : 7;
    inv.lines.forEach((l, i) => {
      if (l.taxRate != null && l.taxRate !== 0 && l.taxRate !== rate) add({ code: "sg-rate", severity: "error", title: `Line ${i + 1}: GST should be ${rate}%`, detail: `Singapore GST was ${rate}% on the invoice date; ${l.taxRate}% is wrong.`, found: `${l.taxRate}%`, expected: `${rate}%` });
    });
    if ((inv.totals.tax ?? 0) > 0 && !/tax invoice/i.test(inv.documentType ?? "")) add({ code: "sg-not-tax-invoice", severity: "warning", title: "Not labelled a tax invoice", detail: "You can only claim input tax on a document titled “Tax invoice”.", ref: "GST (General) Regulations, reg 11" });
  },
};

/* ---------- United Arab Emirates: VAT ---------- */
export function validateTrn(raw: string | null | undefined): IdCheck {
  const id = clean(raw);
  if (!id) return { id, valid: false, problems: ["No TRN printed."] };
  if (!/^\d{15}$/.test(id)) return { id, valid: false, problems: ["A UAE TRN is 15 digits."] };
  if (!id.startsWith("100")) return { id, valid: false, problems: ["VAT TRNs start with 100."], country: "AE" };
  return { id, valid: true, problems: [], country: "AE" };
}
export const uae: Region = {
  id: "AE",
  name: "United Arab Emirates",
  taxName: "VAT",
  idLabel: "TRN",
  currency: "AED",
  countries: ["AE"],
  validateId: validateTrn,
  looksLikeId: (raw) => /^100\d{12}$/.test(clean(raw)),
  check(inv, _ctx, add) {
    inv.lines.forEach((l, i) => {
      if (l.taxRate != null && ![5, 0].includes(l.taxRate)) add({ code: "ae-rate", severity: "error", title: `Line ${i + 1}: ${l.taxRate}% is not UAE VAT`, detail: "UAE VAT is 5%; exports and some supplies are 0%.", found: `${l.taxRate}%` });
    });
    const taxed = (inv.totals.tax ?? 0) > 0;
    if (taxed && !/tax invoice/i.test(inv.documentType ?? "")) add({ code: "ae-not-tax-invoice", severity: "warning", title: "Not titled “Tax Invoice”", detail: "A UAE tax invoice must say “Tax Invoice” clearly.", ref: "Article 59, Executive Regulation of Federal Decree-Law 8/2017" });
    if (taxed && inv.currency && inv.currency !== "AED" && inv.taxInHomeCurrency == null)
      add({ code: "ae-aed-amount", severity: "warning", title: "VAT not shown in dirhams", detail: `The invoice is in ${inv.currency}. The VAT amount must also be shown in AED, with the exchange rate used.`, ref: "Article 59(1)(k) and 69, Executive Regulation" });
  },
};
