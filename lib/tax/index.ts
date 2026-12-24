/*
  The Checker: deterministic invoice rules for any country. No AI here.
  1. Work out who the invoice is billed to (one of your entities) and where the supplier is.
  2. Run the checks every invoice needs anywhere: document type, tax numbers, dates, line and total maths.
  3. Run the rules of the tax region that applies (India GST, EU VAT, UK VAT, US sales tax, …).
  Every number in a finding is computed here, so a model can never invent one.
*/
import type { BuyerProfile, Entity, Finding, FxTable, Invoice } from "../schema.js";
import { india } from "./in.js";
import { eu, euPrefixOf, isEuCountry } from "./eu.js";
import { australia, canada, singapore, uae, uk, us } from "./others.js";
import { clean, close, hasLineTax, lineTax, r2, type AddFinding, type IdCheck, type Region, type RegionId } from "./types.js";

export * from "./types.js";
export { india, eu, uk, us, canada, australia, singapore, uae };
export { validateGstin, computeIndiaTax, STATES } from "./in.js";

export const REGIONS: Region[] = [india, eu, uk, us, canada, australia, singapore, uae];
export const regionById = (id: RegionId) => REGIONS.find((r) => r.id === id)!;

/** Region that covers a country (ISO-2). */
export function regionOfCountry(iso?: string | null): Region | undefined {
  if (!iso) return undefined;
  const c = iso.toUpperCase();
  if (isEuCountry(c)) return eu;
  return REGIONS.find((r) => r.countries.includes(c));
}

/** Currency → country, for guessing a supplier's region when nothing else is printed. */
const CURRENCY_COUNTRY: Record<string, string> = { INR: "IN", GBP: "GB", USD: "US", CAD: "CA", AUD: "AU", SGD: "SG", AED: "AE" };

/** Validate a tax number in whatever country it belongs to. */
export function validateTaxId(raw: string | null | undefined, hintCountry?: string | null): IdCheck & { region?: RegionId; label: string } {
  const id = clean(raw);
  const byHint = regionOfCountry(hintCountry);
  const byShape = REGIONS.find((r) => id && r.looksLikeId(raw ?? ""));
  const r = byShape ?? byHint;
  if (!r) return { id, valid: false, problems: id ? ["Couldn't tell which country this tax number is from."] : ["No tax number printed."], label: "Tax ID" };
  return { ...r.validateId(raw), region: r.id, label: r.idLabel };
}

export function moneyFormatter(currency: string | null | undefined) {
  const cur = currency && /^[A-Z]{3}$/.test(currency) ? currency : "USD";
  let f: Intl.NumberFormat;
  try {
    f = new Intl.NumberFormat(cur === "INR" ? "en-IN" : "en-US", { style: "currency", currency: cur, minimumFractionDigits: 2, maximumFractionDigits: 2 });
  } catch {
    f = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  return (n: number) => f.format(n);
}

/** The business's entities: either listed, or one made from the legacy single tax ID. */
export function entitiesOf(profile: BuyerProfile): Entity[] {
  if (profile.entities?.length) return profile.entities;
  if (profile.taxId) {
    const v = validateTaxId(profile.taxId);
    const r = v.region ? regionById(v.region) : undefined;
    return [{ id: "main", name: profile.name ?? "Your business", country: v.country ?? "IN", taxId: profile.taxId, currency: r?.currency ?? "USD" }];
  }
  return [];
}

/** Which of your entities the invoice is billed to: by tax number first, then by name, country and currency. */
export function entityFor(inv: Invoice, entities: Entity[]): Entity | undefined {
  const t = clean(inv.buyer.taxId);
  if (t) {
    const hit = entities.find((e) => e.taxId && clean(e.taxId) === t);
    if (hit) return hit;
  }
  if (entities.length === 1) return entities[0];
  const name = (inv.buyer.name ?? "").toLowerCase();
  const addr = `${inv.buyer.address ?? ""} ${inv.placeOfSupply ?? ""}`.toLowerCase();
  const country = inv.buyer.country?.toUpperCase();
  let best: Entity | undefined,
    bestScore = 0;
  for (const e of entities) {
    const words = e.name.toLowerCase().split(/[\s.,]+/).filter((w) => w.length > 2 && !/^(private|limited|gmbh|inc|pty|pvt|ltd|llc|corp|fze|the)$/.test(w));
    const hits = words.filter((w) => name.includes(w)).length;
    if (!hits) continue;
    let score = hits * 10;
    if (country === e.country) score += 30;
    else if (country) score -= 30;
    if (name.includes(e.name.toLowerCase().split(" ").slice(-1)[0].replace(".", ""))) score += 5;
    if (inv.currency === e.currency) score += 3;
    if (supplierCountryOf(inv) === e.country) score += 2;
    if (addr && COUNTRY_WORDS[e.country]?.some((w) => addr.includes(w))) score += 8;
    if (score > bestScore) {
      best = e;
      bestScore = score;
    }
  }
  return best;
}
const COUNTRY_WORDS: Record<string, string[]> = { IN: ["india", "delhi"], DE: ["germany", "deutschland", "berlin"], GB: ["united kingdom", "london", " uk"], US: ["usa", "united states"], AU: ["australia", "nsw"], AE: ["uae", "dubai", "emirates"], CA: ["canada"], SG: ["singapore"] };

/** Where the supplier is: printed country, then tax-number shape, then currency. */
export function supplierCountryOf(inv: Invoice): string | undefined {
  if (inv.supplier.country && /^[A-Za-z]{2}$/.test(inv.supplier.country)) return inv.supplier.country.toUpperCase();
  const id = inv.supplier.taxId;
  if (id) {
    const v = validateTaxId(id);
    if (v.country) return v.country;
  }
  if (inv.currency === "EUR") return undefined;
  return inv.currency ? CURRENCY_COUNTRY[inv.currency] : undefined;
}

export interface CheckOptions {
  profile?: BuyerProfile;
  today?: string;
}

export interface InvoiceContext {
  entity?: Entity;
  region?: Region;
  supplierCountry?: string;
  supplierRegion?: Region;
  currency: string;
}

/** Work out the entity, regions and currency for one invoice. */
export function contextOf(inv: Invoice, profile: BuyerProfile = {}): InvoiceContext {
  const entities = entitiesOf(profile);
  const entity = entityFor(inv, entities);
  const supplierCountry = supplierCountryOf(inv);
  const supplierRegion = regionOfCountry(supplierCountry);
  const region = (entity ? regionOfCountry(entity.country) : undefined) ?? supplierRegion ?? regionOfCountry(inv.buyer.country);
  const currency = inv.currency ?? supplierRegion?.currency ?? region?.currency ?? entity?.currency ?? "USD";
  return { entity, region, supplierCountry, supplierRegion, currency };
}

/** Run every rule on one invoice. Returns findings with exact expected vs found values. */
export function checkInvoice(label: string, inv: Invoice, opts: CheckOptions = {}): Finding[] {
  const out: Finding[] = [];
  const add: AddFinding = (f) => out.push({ invoice: label, source: "rule", ...f });
  const today = opts.today ?? new Date().toISOString().slice(0, 10);
  const profile = opts.profile ?? {};
  const ctx = contextOf(inv, profile);
  const money = moneyFormatter(ctx.currency);
  const entities = entitiesOf(profile);
  const taxCharged = (inv.totals.tax ?? 0) > 0 || (inv.totals.cgst ?? 0) + (inv.totals.sgst ?? 0) + (inv.totals.igst ?? 0) > 0 || inv.lines.some((l) => (l.taxRate ?? 0) > 0 && lineTax(l) > 0);

  // Document type
  if (inv.documentType && /pro\s?-?forma|quotation|\bquote\b|estimate|delivery (challan|note)|purchase order/i.test(inv.documentType))
    add({ code: "not-tax-invoice", severity: "error", title: "Not a tax invoice", detail: `The document says “${inv.documentType}”. Tax can only be reclaimed, and a bill should only be paid, on the final invoice.`, ref: ctx.region?.id === "IN" ? "Section 16(2)(a), CGST Act" : undefined });

  // Supplier tax number
  const supRegion = ctx.supplierRegion ?? ctx.region;
  if (supRegion) {
    const label = supRegion.idLabel;
    if (inv.supplier.taxId) {
      const v = (REGIONS.find((r) => r.looksLikeId(inv.supplier.taxId!)) ?? supRegion).validateId(inv.supplier.taxId);
      if (!v.valid) add({ code: "supplier-taxid", severity: "error", title: `Supplier ${label} is invalid`, detail: v.problems.join(" "), found: inv.supplier.taxId, ref: supRegion.id === "IN" ? "Rule 46(a), CGST Rules" : undefined });
    } else if (taxCharged && supRegion.id !== "US") {
      add({ code: "supplier-taxid", severity: "error", title: `${supRegion.taxName} charged without a ${label}`, detail: `The supplier charged ${supRegion.taxName} but printed no ${label}. Only a registered business may charge it, and you can't reclaim it without the number.` });
    } else if (supRegion.id === "IN") {
      add({ code: "supplier-taxid", severity: "error", title: "Supplier GSTIN is missing", detail: "No GSTIN printed.", ref: "Rule 46(a), CGST Rules" });
    }
  }

  // Buyer tax number and entity
  if (inv.buyer.taxId) {
    const v = validateTaxId(inv.buyer.taxId, ctx.entity?.country);
    if (!v.valid && v.region) add({ code: "buyer-taxid", severity: "error", title: `Buyer ${v.label} is invalid`, detail: v.problems.join(" "), found: inv.buyer.taxId });
    const yours = entities.filter((e) => e.taxId);
    if (yours.length && !yours.some((e) => clean(e.taxId) === clean(inv.buyer.taxId)))
      add({ code: "buyer-mismatch", severity: "error", title: `Billed to a different ${v.label}`, detail: `${inv.buyer.taxId} is not the tax number of any of your entities${yours.length === 1 ? ` (yours is ${yours[0].taxId})` : ""}. You can't reclaim tax on an invoice made out to someone else.`, expected: yours.length === 1 ? yours[0].taxId : yours.map((e) => e.taxId).join(" / "), found: inv.buyer.taxId, ref: ctx.region?.id === "IN" ? "Section 16(2), CGST Act" : undefined });
  } else if (entities.length > 1 && !ctx.entity) {
    add({ code: "unknown-entity", severity: "warning", title: "Can't tell which of your companies this is for", detail: "The buyer name and tax number don't match any of your entities." });
  }

  // Number and dates
  if (!inv.invoiceNumber) add({ code: "no-number", severity: "error", title: "Invoice number missing", detail: "Every tax invoice needs a unique serial number.", ref: ctx.region?.id === "IN" ? "Rule 46(b), CGST Rules" : undefined });
  const dateOk = !!inv.invoiceDate && /^\d{4}-\d{2}-\d{2}$/.test(inv.invoiceDate) && !isNaN(Date.parse(inv.invoiceDate));
  if (!dateOk) add({ code: "no-date", severity: "error", title: "Invoice date missing or unreadable", detail: "An invoice must show its date of issue.", found: inv.invoiceDate ?? "—" });
  else if (inv.invoiceDate! > today) add({ code: "future-date", severity: "error", title: "Invoice is dated in the future", detail: `Dated ${inv.invoiceDate}, after today (${today}).`, found: inv.invoiceDate! });
  if (dateOk && inv.dueDate && /^\d{4}-\d{2}-\d{2}$/.test(inv.dueDate) && inv.dueDate < inv.invoiceDate!)
    add({ code: "due-before-issue", severity: "warning", title: "Due date is before the invoice date", detail: `Due ${inv.dueDate}, issued ${inv.invoiceDate}.` });

  // Line maths
  inv.lines.forEach((line, i) => {
    const n = i + 1;
    const gross = line.quantity != null && line.unitPrice != null ? r2(line.quantity * line.unitPrice - (line.discount ?? 0)) : null;
    if (gross != null && line.taxableValue != null && !close(gross, line.taxableValue, gross))
      add({ code: "line-value", severity: "error", title: `Line ${n}: quantity × price doesn't match`, detail: `${line.quantity} × ${money(line.unitPrice!)}${line.discount ? ` − ${money(line.discount)}` : ""} = ${money(gross)}, but the invoice shows ${money(line.taxableValue)}.`, expected: money(gross), found: money(line.taxableValue) });
    const taxable = r2(line.taxableValue ?? gross ?? 0);
    if (line.taxRate != null && hasLineTax(line)) {
      const expected = r2((taxable * line.taxRate) / 100);
      const charged = r2(lineTax(line));
      if (!close(expected, charged, expected) && charged > 0)
        add({ code: "line-tax", severity: "error", title: `Line ${n}: tax amount is wrong`, detail: `${line.taxRate}% of ${money(taxable)} is ${money(expected)}, but ${money(charged)} is charged.`, expected: money(expected), found: money(charged) });
    }
  });

  // Totals
  const lineTaxable = r2(inv.lines.reduce((a, l) => a + (l.taxableValue ?? (l.quantity != null && l.unitPrice != null ? l.quantity * l.unitPrice - (l.discount ?? 0) : 0)), 0));
  const t = inv.totals;
  if (t.taxableValue != null && inv.lines.length && !close(t.taxableValue, lineTaxable, t.taxableValue))
    add({ code: "total-taxable", severity: "error", title: "Net total doesn't add up", detail: `The lines add up to ${money(lineTaxable)}, but the total shows ${money(t.taxableValue)}.`, expected: money(lineTaxable), found: money(t.taxableValue) });
  const printedTax = t.tax ?? (t.cgst ?? 0) + (t.sgst ?? 0) + (t.igst ?? 0);
  const sumLineTax = r2(inv.lines.reduce((a, l) => a + (hasLineTax(l) ? lineTax(l) : 0), 0));
  if (inv.lines.some(hasLineTax) && !close(printedTax, sumLineTax, printedTax))
    add({ code: "total-tax", severity: "error", title: "Tax total doesn't match the lines", detail: `Tax on the lines adds up to ${money(sumLineTax)}, but the totals show ${money(r2(printedTax))}.`, expected: money(sumLineTax), found: money(r2(printedTax)) });
  if (t.grandTotal != null) {
    const base = (t.taxableValue ?? lineTaxable) + printedTax;
    const ro = t.roundOff ?? 0;
    if (Math.abs(ro) > 1) add({ code: "round-off", severity: "warning", title: "Round-off is more than 1 unit", detail: `Round-off of ${money(ro)} is unusually large.`, found: money(ro) });
    if (!close(t.grandTotal, base + ro, t.grandTotal))
      add({ code: "grand-total", severity: "error", title: "Grand total is wrong", detail: `Net ${money(r2(t.taxableValue ?? lineTaxable))} + tax ${money(r2(printedTax))}${ro ? ` + round-off ${money(ro)}` : ""} = ${money(r2(base + ro))}, but the invoice asks for ${money(t.grandTotal)}.`, expected: money(r2(base + ro)), found: money(t.grandTotal) });
  }

  // Region rules
  if (ctx.region) ctx.region.check(inv, { entity: ctx.entity, supplierRegion: ctx.supplierRegion?.id, supplierCountry: ctx.supplierCountry, today, money }, add);
  return out;
}

/** Convert an amount into the home currency. Unknown currencies pass through unchanged. */
export function toHome(amount: number, currency: string | null | undefined, fx?: FxTable, home = fx?.base ?? "USD"): number {
  if (!currency || currency === home || !fx) return amount;
  const from = currency === fx.base ? 1 : fx.rates[currency];
  const to = home === fx.base ? 1 : fx.rates[home];
  if (!from || !to) return amount;
  return (amount / from) * to;
}

/** Checks that need the whole batch: duplicates, split billing, one tax number under two names. */
export function checkBatch(items: Array<{ label: string; inv: Invoice }>, opts: { approvalLimit?: number; fx?: FxTable; homeCurrency?: string } = {}): Finding[] {
  const out: Finding[] = [];
  const sup = (i: Invoice) => clean(i.supplier.taxId) || (i.supplier.name ?? "").toUpperCase().trim();
  const seen = new Map<string, string>();
  for (const { label, inv } of items) {
    if (!inv.invoiceNumber) continue;
    const k = `${sup(inv)}|${inv.invoiceNumber.toUpperCase()}`;
    const prev = seen.get(k);
    if (prev) out.push({ invoice: label, source: "rule", code: "duplicate", severity: "error", title: "Duplicate invoice", detail: `Same supplier and invoice number “${inv.invoiceNumber}” as ${prev}. Paying both would pay twice.` });
    else seen.set(k, label);
  }
  for (let a = 0; a < items.length; a++)
    for (let b = a + 1; b < items.length; b++) {
      const x = items[a].inv,
        y = items[b].inv;
      if (sup(x) && sup(x) === sup(y) && x.totals.grandTotal && x.totals.grandTotal === y.totals.grandTotal && x.invoiceDate === y.invoiceDate && x.invoiceNumber !== y.invoiceNumber)
        out.push({ invoice: items[b].label, source: "rule", code: "same-amount", severity: "warning", title: "Same supplier, date and amount as another invoice", detail: `${items[a].label} and ${items[b].label} have the same total and date with different numbers. Check it isn't billed twice.` });
    }
  const names = new Map<string, Set<string>>();
  for (const { inv } of items) {
    const g = clean(inv.supplier.taxId);
    if (!g || !inv.supplier.name) continue;
    if (!names.has(g)) names.set(g, new Set());
    names.get(g)!.add(inv.supplier.name.trim().toLowerCase());
  }
  for (const [g, set] of names)
    if (set.size > 1) {
      const label = items.find((i) => clean(i.inv.supplier.taxId) === g)!.label;
      out.push({ invoice: label, source: "rule", code: "taxid-names", severity: "warning", title: "One tax number, different supplier names", detail: `${g} appears with ${set.size} different names: ${[...set].join(", ")}.` });
    }
  if (opts.approvalLimit) {
    const lim = opts.approvalLimit;
    const home = opts.homeCurrency ?? opts.fx?.base ?? "USD";
    const money = moneyFormatter(home);
    const bySup = new Map<string, Array<{ label: string; total: number }>>();
    for (const { label, inv } of items) {
      const t = toHome(inv.totals.grandTotal ?? 0, inv.currency, opts.fx, home);
      if (!sup(inv) || t < lim * 0.85 || t >= lim) continue;
      const list = bySup.get(sup(inv)) ?? [];
      list.push({ label, total: t });
      bySup.set(sup(inv), list);
    }
    for (const list of bySup.values())
      if (list.length >= 2)
        for (const item of list)
          out.push({ invoice: item.label, source: "rule", code: "split-billing", severity: "warning", title: "Invoices just under your approval limit", detail: `${list.length} invoices from the same supplier are each just below ${money(lim)} (${list.map((l) => l.label).join(", ")}), together ${money(r2(list.reduce((a, l) => a + l.total, 0)))}. Splitting a bill can be a way to avoid approval.` });
  }
  return out;
}

/** Generic recomputation for the Investigator's tool: every line, the totals, and India's split when relevant. */
export function computeTax(inv: Invoice) {
  const lines = inv.lines.map((l, i) => {
    const taxable = r2(l.taxableValue ?? (l.quantity != null && l.unitPrice != null ? l.quantity * l.unitPrice - (l.discount ?? 0) : 0));
    return { line: i + 1, taxable, rate: l.taxRate, expectedTax: l.taxRate != null ? r2((taxable * l.taxRate) / 100) : null, chargedTax: hasLineTax(l) ? r2(lineTax(l)) : null };
  });
  const taxable = r2(lines.reduce((a, l) => a + l.taxable, 0));
  const tax = r2(lines.reduce((a, l) => a + (l.expectedTax ?? 0), 0));
  return { lines, expected: { taxable, tax, total: r2(taxable + tax) }, printed: inv.totals };
}

export { euPrefixOf };
