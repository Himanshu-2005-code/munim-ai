import type { Entity, Finding, Invoice } from "../schema.js";

export type RegionId = "IN" | "EU" | "GB" | "US" | "CA" | "AU" | "SG" | "AE";

/** Result of checking a tax registration number. */
export interface IdCheck {
  id: string;
  valid: boolean;
  problems: string[];
  /** 2-letter country code the number belongs to */
  country?: string;
  /** State or province, when the number encodes it (India) */
  state?: string;
  /** Extra detail, e.g. "Company" for an Indian PAN */
  entity?: string;
}

export type AddFinding = (f: Omit<Finding, "invoice" | "source">) => void;

export interface RegionContext {
  /** The entity the invoice is billed to, if known */
  entity?: Entity;
  /** Region of the supplier, if it could be worked out */
  supplierRegion?: RegionId;
  /** Country of the supplier (ISO-2), if known */
  supplierCountry?: string;
  today: string;
  /** Format an amount in the invoice currency */
  money: (n: number) => string;
}

/** A pack of tax rules for one country or bloc. */
export interface Region {
  id: RegionId;
  name: string;
  /** "GST", "VAT", "Sales tax"… */
  taxName: string;
  /** What the tax registration number is called locally */
  idLabel: string;
  currency: string;
  /** ISO-2 country codes covered */
  countries: string[];
  validateId(raw: string | null | undefined): IdCheck;
  /** Does this text look like one of this region's tax IDs? Used to guess a supplier's country. */
  looksLikeId(raw: string): boolean;
  /** Region-specific rules, run after the common checks. */
  check(inv: Invoice, ctx: RegionContext, add: AddFinding): void;
}

export const r2 = (n: number) => Math.round(n * 100) / 100;
/** Tolerance: half a currency unit, or 0.1% of the amount, whichever is bigger. */
export const close = (a: number, b: number, base = 0) => Math.abs(a - b) <= Math.max(0.5, Math.abs(base) * 0.001);
export const clean = (s: string | null | undefined) => (s ?? "").replace(/[\s.\-/]/g, "").toUpperCase();

/** Tax charged on a line: the printed total, or the Indian split added up. */
export const lineTax = (l: Invoice["lines"][number]) => (l.tax != null ? l.tax : (l.cgst ?? 0) + (l.sgst ?? 0) + (l.igst ?? 0));
export const hasLineTax = (l: Invoice["lines"][number]) => l.tax != null || l.cgst != null || l.sgst != null || l.igst != null;
