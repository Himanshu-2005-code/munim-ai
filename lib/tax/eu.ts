/*
  European Union: VAT (Council Directive 2006/112/EC).
  VAT number formats for all 27 member states, check digits where the algorithm is public and stable,
  standard and reduced rates as in force in 2026, and the intra-EU reverse-charge rule for B2B supplies.
*/
import { clean, type IdCheck, type Region } from "./types.js";

interface Country {
  name: string;
  /** Pattern for the part after the 2-letter prefix */
  re: RegExp;
  rates: number[];
  check?: (digits: string) => boolean;
}

const luhnOk = (s: string) => {
  let sum = 0;
  for (let i = 0; i < s.length; i++) {
    let d = Number(s[s.length - 1 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
};
const weighted = (s: string, w: number[]) => w.reduce((a, x, i) => a + x * Number(s[i]), 0);

/** Germany: ISO 7064 MOD 11,10 */
function deCheck(s: string) {
  let product = 10;
  for (let i = 0; i < 8; i++) {
    let sum = (Number(s[i]) + product) % 10;
    if (sum === 0) sum = 10;
    product = (2 * sum) % 11;
  }
  return (11 - product) % 10 === Number(s[8]);
}
/** France: 2-digit key over the 9-digit SIREN */
function frCheck(s: string) {
  if (!/^\d{2}/.test(s)) return true; // letter keys use a different scheme; format check only
  return (12 + 3 * (Number(s.slice(2)) % 97)) % 97 === Number(s.slice(0, 2));
}
const beCheck = (s: string) => 97 - (Number(s.slice(0, 8)) % 97) === Number(s.slice(8));
const plCheck = (s: string) => weighted(s, [6, 5, 7, 2, 3, 4, 5, 6, 7]) % 11 === Number(s[9]);
function ptCheck(s: string) {
  const c = 11 - (weighted(s, [9, 8, 7, 6, 5, 4, 3, 2]) % 11);
  return (c >= 10 ? 0 : c) === Number(s[8]);
}

export const EU: Record<string, Country> = {
  AT: { name: "Austria", re: /^U\d{8}$/, rates: [20, 13, 10, 0] },
  BE: { name: "Belgium", re: /^[01]\d{9}$/, rates: [21, 12, 6, 0], check: beCheck },
  BG: { name: "Bulgaria", re: /^\d{9,10}$/, rates: [20, 9, 0] },
  HR: { name: "Croatia", re: /^\d{11}$/, rates: [25, 13, 5, 0] },
  CY: { name: "Cyprus", re: /^\d{8}[A-Z]$/, rates: [19, 9, 5, 3, 0] },
  CZ: { name: "Czechia", re: /^\d{8,10}$/, rates: [21, 12, 0] },
  DK: { name: "Denmark", re: /^\d{8}$/, rates: [25, 0] },
  EE: { name: "Estonia", re: /^\d{9}$/, rates: [24, 13, 9, 0] },
  FI: { name: "Finland", re: /^\d{8}$/, rates: [25.5, 14, 10, 0] },
  FR: { name: "France", re: /^[0-9A-HJ-NP-Z]{2}\d{9}$/, rates: [20, 10, 5.5, 2.1, 0], check: frCheck },
  DE: { name: "Germany", re: /^\d{9}$/, rates: [19, 7, 0], check: deCheck },
  EL: { name: "Greece", re: /^\d{9}$/, rates: [24, 13, 6, 0] },
  HU: { name: "Hungary", re: /^\d{8}$/, rates: [27, 18, 5, 0] },
  IE: { name: "Ireland", re: /^(\d{7}[A-W][A-I]?|\d[A-Z+*]\d{5}[A-W])$/, rates: [23, 13.5, 9, 4.8, 0] },
  IT: { name: "Italy", re: /^\d{11}$/, rates: [22, 10, 5, 4, 0], check: luhnOk },
  LV: { name: "Latvia", re: /^\d{11}$/, rates: [21, 12, 5, 0] },
  LT: { name: "Lithuania", re: /^(\d{9}|\d{12})$/, rates: [21, 9, 5, 0] },
  LU: { name: "Luxembourg", re: /^\d{8}$/, rates: [17, 14, 8, 3, 0] },
  MT: { name: "Malta", re: /^\d{8}$/, rates: [18, 7, 5, 0] },
  NL: { name: "Netherlands", re: /^\d{9}B\d{2}$/, rates: [21, 9, 0] },
  PL: { name: "Poland", re: /^\d{10}$/, rates: [23, 8, 5, 0], check: plCheck },
  PT: { name: "Portugal", re: /^\d{9}$/, rates: [23, 13, 6, 0], check: ptCheck },
  RO: { name: "Romania", re: /^\d{2,10}$/, rates: [21, 11, 0] },
  SK: { name: "Slovakia", re: /^\d{10}$/, rates: [23, 19, 5, 0] },
  SI: { name: "Slovenia", re: /^\d{8}$/, rates: [22, 9.5, 5, 0] },
  ES: { name: "Spain", re: /^[0-9A-Z]\d{7}[0-9A-Z]$/, rates: [21, 10, 4, 0] },
  SE: { name: "Sweden", re: /^\d{12}$/, rates: [25, 12, 6, 0] },
};
/** VAT prefixes differ from ISO codes only for Greece. */
const isoOf = (prefix: string) => (prefix === "EL" ? "GR" : prefix);
export const euPrefixOf = (iso: string) => (iso === "GR" ? "EL" : iso);
export const isEuCountry = (iso?: string | null) => !!iso && !!EU[euPrefixOf(iso.toUpperCase())];

export function validateEuVat(raw: string | null | undefined): IdCheck {
  const id = clean(raw);
  if (!id) return { id, valid: false, problems: ["No VAT number printed."] };
  const prefix = id.slice(0, 2);
  const c = EU[prefix];
  if (!c) return { id, valid: false, problems: [`“${prefix}” is not an EU VAT country prefix.`] };
  const body = id.slice(2);
  const problems: string[] = [];
  if (!c.re.test(body)) problems.push(`Doesn't match the ${c.name} VAT number format.`);
  else if (c.check && !c.check(body)) problems.push("The check digit is wrong: the number is mistyped or made up.");
  return { id, valid: problems.length === 0, problems, country: isoOf(prefix), entity: c.name };
}

export const eu: Region = {
  id: "EU",
  name: "European Union",
  taxName: "VAT",
  idLabel: "VAT number",
  currency: "EUR",
  countries: Object.keys(EU).map(isoOf),
  validateId: validateEuVat,
  looksLikeId: (raw) => {
    const id = clean(raw);
    return !!EU[id.slice(0, 2)] && EU[id.slice(0, 2)].re.test(id.slice(2));
  },
  check(inv, ctx, add) {
    const buyerCountry = ctx.entity?.country ?? validateEuVat(inv.buyer.taxId).country ?? inv.buyer.country ?? undefined;
    const supplierCountry = ctx.supplierCountry;
    const crossBorder = !!buyerCountry && !!supplierCountry && isEuCountry(supplierCountry) && isEuCountry(buyerCountry) && supplierCountry !== buyerCountry;
    const taxCharged = inv.lines.some((l) => (l.taxRate ?? 0) > 0) || (inv.totals.tax ?? 0) > 0;
    if (crossBorder) {
      if (taxCharged)
        add({ code: "eu-reverse-charge", severity: "error", title: "VAT charged on a cross-border EU sale", detail: `The supplier is in ${EU[euPrefixOf(supplierCountry!)].name} and you are in ${EU[euPrefixOf(buyerCountry)].name}. Between two VAT-registered businesses the supplier should charge 0% and you account for the VAT yourself (reverse charge). Foreign VAT on this invoice can't be reclaimed in your own VAT return.`, ref: "Articles 138 and 196, Directive 2006/112/EC" });
      else if (!inv.reverseCharge) add({ code: "eu-rc-wording", severity: "warning", title: "Reverse-charge wording missing", detail: "A cross-border invoice without VAT must say “reverse charge” (or “autoliquidation”, “Steuerschuldnerschaft des Leistungsempfängers”…).", ref: "Article 226(11a), Directive 2006/112/EC" });
      if (!inv.buyer.taxId) add({ code: "buyer-taxid-missing", severity: "error", title: "Your VAT number is not on the invoice", detail: "A zero-rated cross-border B2B invoice must show the customer's VAT number.", ref: "Article 226(4), Directive 2006/112/EC" });
    } else if (supplierCountry && isEuCountry(supplierCountry)) {
      const c = EU[euPrefixOf(supplierCountry)];
      inv.lines.forEach((l, i) => {
        if (l.taxRate != null && !c.rates.includes(l.taxRate))
          add({ code: "eu-rate", severity: "error", title: `Line ${i + 1}: ${l.taxRate}% is not a ${c.name} VAT rate`, detail: `${c.name} VAT rates are ${c.rates.join("%, ")}%.`, found: `${l.taxRate}%` });
      });
    } else if (supplierCountry && !isEuCountry(supplierCountry) && buyerCountry && isEuCountry(buyerCountry)) {
      add({ code: "eu-import", severity: "info", title: "Supplier is outside the EU", detail: "For services bought from abroad you usually account for VAT yourself (reverse charge). Goods are taxed as import VAT at customs." });
    }
  },
};
