/*
  Accounts-payable maths and file formats: due dates, early-payment discounts, cash forecast,
  spend analytics, India GSTR-2B matching, and exports for QuickBooks, Xero, Tally and banks (SEPA).
  Pure functions with no UI, so they are unit-tested.
*/
import type { Entity, FxTable, Invoice } from "./schema.js";
import { clean, r2, toHome } from "./tax/index.js";

const DAY = 86400000;
export const addDays = (iso: string, n: number) => new Date(Date.parse(iso) + n * DAY).toISOString().slice(0, 10);
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);

/** Due date: printed, else from the terms ("Net 45", "30 days", "due on receipt"), else default days after issue. */
export function dueDateOf(inv: Invoice, defaultDays = 30): string | null {
  if (inv.dueDate && /^\d{4}-\d{2}-\d{2}$/.test(inv.dueDate)) return inv.dueDate;
  if (!inv.invoiceDate) return null;
  const t = (inv.paymentTerms ?? "").toLowerCase();
  if (/receipt|immediate|cash/.test(t)) return inv.invoiceDate;
  const net = t.match(/net\s*(\d{1,3})/) ?? t.match(/(\d{1,3})\s*days?/);
  return addDays(inv.invoiceDate, net ? Number(net[1]) : defaultDays);
}

export interface Discount {
  percent: number;
  days: number;
  /** Last day to pay and still get the discount */
  by: string;
  /** Saving in the invoice currency */
  amount: number;
}
/** Early-payment discount from terms like "2/10 Net 30" or "2% 10 days". */
export function discountOf(inv: Invoice): Discount | null {
  const t = inv.paymentTerms ?? "";
  const m = t.match(/(\d+(?:\.\d+)?)\s*%?\s*\/\s*(\d{1,3})\b/) ?? t.match(/(\d+(?:\.\d+)?)\s*%\s*(?:within\s*)?(\d{1,3})\s*days?/i);
  if (!m || !inv.invoiceDate) return null;
  const percent = Number(m[1]),
    days = Number(m[2]);
  if (!(percent > 0 && percent < 20 && days > 0)) return null;
  return { percent, days, by: addDays(inv.invoiceDate, days), amount: r2(((inv.totals.grandTotal ?? 0) * percent) / 100) };
}
/** Annualised return of taking a discount: 2/10 net 30 is about 37% a year. */
export const discountApr = (d: Discount, netDays: number) => r2((d.percent / (100 - d.percent)) * (365 / Math.max(1, netDays - d.days)) * 100);

export type PayBucket = "overdue" | "this-week" | "next-week" | "later" | "no-date";
export function bucketOf(due: string | null, today: string): PayBucket {
  if (!due) return "no-date";
  const d = daysBetween(today, due);
  if (d < 0) return "overdue";
  if (d <= 7) return "this-week";
  if (d <= 14) return "next-week";
  return "later";
}

export interface Payable {
  id: string;
  inv: Invoice;
  currency: string;
  amount: number;
  due: string | null;
}
/** Weekly outflows in the home currency for the next `weeks` weeks (week 0 includes anything overdue). */
export function cashForecast(items: Payable[], today: string, fx: FxTable | undefined, home: string, weeks = 8) {
  const out = Array.from({ length: weeks }, (_, w) => ({ week: w, start: addDays(today, w * 7), total: 0, count: 0 }));
  for (const p of items) {
    const d = p.due ? Math.max(0, daysBetween(today, p.due)) : 0;
    const w = Math.floor(d / 7);
    if (w >= weeks) continue;
    out[w].total += toHome(p.amount, p.currency, fx, home);
    out[w].count += 1;
  }
  return out.map((b) => ({ ...b, total: r2(b.total) }));
}

/** Spend grouped by a key, in the home currency, biggest first. */
export function spendBy<T>(items: T[], key: (t: T) => string, amount: (t: T) => number) {
  const m = new Map<string, number>();
  for (const t of items) m.set(key(t), (m.get(key(t)) ?? 0) + amount(t));
  return [...m.entries()].map(([k, v]) => ({ key: k, total: r2(v) })).sort((a, b) => b.total - a.total);
}

/* ---------- India: GSTR-2B ---------- */
export interface Gstr2bRow {
  gstin: string;
  supplier: string;
  number: string;
  date: string;
  taxable: number;
  tax: number;
  total: number;
}
/** Read the GSTR-2B JSON downloaded from the GST portal (data.docdata.b2b[].inv[]). */
export function parseGstr2b(json: unknown): Gstr2bRow[] {
  const root = json as { data?: { docdata?: { b2b?: unknown[] } }; docdata?: { b2b?: unknown[] }; b2b?: unknown[] };
  const b2b = (root.data?.docdata?.b2b ?? root.docdata?.b2b ?? root.b2b ?? []) as Array<{ ctin?: string; trdnm?: string; inv?: Array<Record<string, unknown>> }>;
  const rows: Gstr2bRow[] = [];
  for (const s of b2b)
    for (const i of s.inv ?? []) {
      const dt = String(i.dt ?? "");
      const iso = /^\d{2}-\d{2}-\d{4}$/.test(dt) ? dt.split("-").reverse().join("-") : dt;
      const tax = Number(i.igst ?? 0) + Number(i.cgst ?? 0) + Number(i.sgst ?? 0) + Number(i.cess ?? 0);
      rows.push({ gstin: clean(s.ctin), supplier: s.trdnm ?? "", number: String(i.inum ?? ""), date: iso, taxable: Number(i.txval ?? 0), tax: r2(tax), total: Number(i.val ?? 0) });
    }
  if (!rows.length) throw new Error("No B2B invoices found. Upload the GSTR-2B JSON file downloaded from the GST portal.");
  return rows;
}
export type Gstr2bStatus = "matched" | "amount-differs" | "missing-in-2b" | "only-in-2b";
/** Match your books against GSTR-2B. Credit is only safe for "matched" invoices. */
export function matchGstr2b(books: Array<{ id: string; inv: Invoice }>, rows: Gstr2bRow[]) {
  const norm = (s: string | null | undefined) => clean(s).replace(/^0+/, "");
  const used = new Set<number>();
  const result: Array<{ id?: string; status: Gstr2bStatus; supplier: string; gstin: string; number: string; booksTax?: number; portalTax?: number }> = [];
  for (const b of books) {
    const g = clean(b.inv.supplier.taxId);
    const idx = rows.findIndex((r, i) => !used.has(i) && r.gstin === g && norm(r.number) === norm(b.inv.invoiceNumber));
    const booksTax = r2(b.inv.totals.tax ?? (b.inv.totals.cgst ?? 0) + (b.inv.totals.sgst ?? 0) + (b.inv.totals.igst ?? 0));
    if (idx < 0) {
      result.push({ id: b.id, status: "missing-in-2b", supplier: b.inv.supplier.name ?? g, gstin: g, number: b.inv.invoiceNumber ?? "", booksTax });
      continue;
    }
    used.add(idx);
    const r = rows[idx];
    result.push({ id: b.id, status: Math.abs(r.tax - booksTax) > 1 ? "amount-differs" : "matched", supplier: b.inv.supplier.name ?? r.supplier, gstin: g, number: r.number, booksTax, portalTax: r.tax });
  }
  rows.forEach((r, i) => !used.has(i) && result.push({ status: "only-in-2b", supplier: r.supplier, gstin: r.gstin, number: r.number, portalTax: r.tax }));
  return result;
}

/* ---------- Exports ---------- */
const csvCell = (v: unknown) => {
  const s = v == null ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const csv = (rows: unknown[][]) => rows.map((r) => r.map(csvCell).join(",")).join("\n");
const taxOf = (i: Invoice) => i.totals.tax ?? (i.totals.cgst ?? 0) + (i.totals.sgst ?? 0) + (i.totals.igst ?? 0);
const usDate = (iso: string | null) => (iso ? `${iso.slice(5, 7)}/${iso.slice(8, 10)}/${iso.slice(0, 4)}` : "");
const ukDate = (iso: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "");

/** QuickBooks Online "Bills" import (one row per line). */
export function quickBooksCsv(items: Array<{ inv: Invoice; due: string | null }>) {
  const rows: unknown[][] = [["Bill No", "Supplier", "Bill Date", "Due Date", "Terms", "Memo", "Account", "Line Description", "Line Amount", "Line Tax Amount", "Currency"]];
  for (const { inv, due } of items)
    for (const l of inv.lines.length ? inv.lines : [null])
      rows.push([inv.invoiceNumber, inv.supplier.name, usDate(inv.invoiceDate), usDate(due), inv.paymentTerms ?? "", inv.poNumber ? `PO ${inv.poNumber}` : "", "Cost of Goods Sold", l?.description ?? "Invoice total", l ? (l.taxableValue ?? 0) : (inv.totals.taxableValue ?? 0), l ? r2(l.tax ?? (l.cgst ?? 0) + (l.sgst ?? 0) + (l.igst ?? 0)) : taxOf(inv), inv.currency ?? ""]);
  return csv(rows);
}
/** Xero "Bills" (accounts payable) import template. */
export function xeroCsv(items: Array<{ inv: Invoice; due: string | null }>) {
  const rows: unknown[][] = [["*ContactName", "*InvoiceNumber", "Reference", "*InvoiceDate", "*DueDate", "Description", "*Quantity", "*UnitAmount", "*AccountCode", "*TaxType", "TaxAmount", "Currency"]];
  for (const { inv, due } of items)
    for (const l of inv.lines)
      rows.push([inv.supplier.name, inv.invoiceNumber, inv.poNumber ?? "", ukDate(inv.invoiceDate), ukDate(due), l.description, l.quantity ?? 1, l.unitPrice ?? l.taxableValue ?? 0, "300", (l.taxRate ?? 0) > 0 ? "INPUT" : "NONE", r2(l.tax ?? (l.cgst ?? 0) + (l.sgst ?? 0) + (l.igst ?? 0)), inv.currency ?? ""]);
  return csv(rows);
}
const xml = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** Tally Prime purchase vouchers (XML import). */
export function tallyXml(items: Array<{ inv: Invoice }>, company: string) {
  const vouchers = items
    .map(({ inv }) => {
      const d = (inv.invoiceDate ?? "").replace(/-/g, "");
      const total = inv.totals.grandTotal ?? 0;
      const taxes = [
        ["IGST", inv.totals.igst],
        ["CGST", inv.totals.cgst],
        ["SGST", inv.totals.sgst],
        [inv.totals.cgst == null && inv.totals.igst == null ? "Input Tax" : "", inv.totals.cgst == null && inv.totals.igst == null ? inv.totals.tax : null],
      ].filter(([n, v]) => n && v) as Array<[string, number]>;
      return `<TALLYMESSAGE xmlns:UDF="TallyUDF"><VOUCHER VCHTYPE="Purchase" ACTION="Create"><DATE>${d}</DATE><VOUCHERTYPENAME>Purchase</VOUCHERTYPENAME><VOUCHERNUMBER>${xml(inv.invoiceNumber)}</VOUCHERNUMBER><REFERENCE>${xml(inv.invoiceNumber)}</REFERENCE><PARTYLEDGERNAME>${xml(inv.supplier.name)}</PARTYLEDGERNAME><PARTYGSTIN>${xml(inv.supplier.taxId)}</PARTYGSTIN>
<ALLLEDGERENTRIES.LIST><LEDGERNAME>${xml(inv.supplier.name)}</LEDGERNAME><ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE><AMOUNT>${total.toFixed(2)}</AMOUNT></ALLLEDGERENTRIES.LIST>
<ALLLEDGERENTRIES.LIST><LEDGERNAME>Purchase Account</LEDGERNAME><ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE><AMOUNT>-${(inv.totals.taxableValue ?? 0).toFixed(2)}</AMOUNT></ALLLEDGERENTRIES.LIST>
${taxes.map(([n, v]) => `<ALLLEDGERENTRIES.LIST><LEDGERNAME>${n}</LEDGERNAME><ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE><AMOUNT>-${v.toFixed(2)}</AMOUNT></ALLLEDGERENTRIES.LIST>`).join("\n")}
</VOUCHER></TALLYMESSAGE>`;
    })
    .join("\n");
  return `<ENVELOPE><HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER><BODY><IMPORTDATA><REQUESTDESC><REPORTNAME>Vouchers</REPORTNAME><STATICVARIABLES><SVCURRENTCOMPANY>${xml(company)}</SVCURRENTCOMPANY></STATICVARIABLES></REQUESTDESC><REQUESTDATA>\n${vouchers}\n</REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>`;
}

export interface PaymentLine {
  id: string;
  supplier: string;
  invoiceNumber: string;
  currency: string;
  amount: number;
  account: string | null;
  bankCode: string | null;
  discount?: number;
}
/** Plain payment file any bank portal can take as a bulk upload. */
export function paymentCsv(lines: PaymentLine[], date: string) {
  return csv([["Payment date", "Beneficiary", "Account / IBAN", "Bank code", "Currency", "Amount", "Reference"], ...lines.map((l) => [date, l.supplier, l.account ?? "", l.bankCode ?? "", l.currency, (l.amount - (l.discount ?? 0)).toFixed(2), `Invoice ${l.invoiceNumber}`])]);
}
const isIban = (s: string | null) => !!s && /^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(clean(s));
/** SEPA credit transfer (ISO 20022 pain.001.001.03) for euro payments to IBANs. */
export function sepaXml(lines: PaymentLine[], debtor: Entity & { iban?: string; bic?: string }, date: string, msgId: string) {
  const eur = lines.filter((l) => l.currency === "EUR" && isIban(l.account));
  const sum = r2(eur.reduce((a, l) => a + l.amount - (l.discount ?? 0), 0));
  const tx = eur
    .map(
      (l, i) => `      <CdtTrfTxInf>
        <PmtId><EndToEndId>${xml(`${msgId}-${i + 1}`)}</EndToEndId></PmtId>
        <Amt><InstdAmt Ccy="EUR">${(l.amount - (l.discount ?? 0)).toFixed(2)}</InstdAmt></Amt>${l.bankCode ? `\n        <CdtrAgt><FinInstnId><BIC>${xml(l.bankCode)}</BIC></FinInstnId></CdtrAgt>` : ""}
        <Cdtr><Nm>${xml(l.supplier.slice(0, 70))}</Nm></Cdtr>
        <CdtrAcct><Id><IBAN>${clean(l.account)}</IBAN></Id></CdtrAcct>
        <RmtInf><Ustrd>${xml(`Invoice ${l.invoiceNumber}`.slice(0, 140))}</Ustrd></RmtInf>
      </CdtTrfTxInf>`,
    )
    .join("\n");
  return {
    count: eur.length,
    skipped: lines.length - eur.length,
    xml: `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:pain.001.001.03">
  <CstmrCdtTrfInitn>
    <GrpHdr><MsgId>${xml(msgId)}</MsgId><CreDtTm>${new Date().toISOString().slice(0, 19)}</CreDtTm><NbOfTxs>${eur.length}</NbOfTxs><CtrlSum>${sum.toFixed(2)}</CtrlSum><InitgPty><Nm>${xml(debtor.name)}</Nm></InitgPty></GrpHdr>
    <PmtInf>
      <PmtInfId>${xml(msgId)}-1</PmtInfId><PmtMtd>TRF</PmtMtd><NbOfTxs>${eur.length}</NbOfTxs><CtrlSum>${sum.toFixed(2)}</CtrlSum>
      <PmtTpInf><SvcLvl><Cd>SEPA</Cd></SvcLvl></PmtTpInf>
      <ReqdExctnDt>${date}</ReqdExctnDt>
      <Dbtr><Nm>${xml(debtor.name)}</Nm></Dbtr>
      <DbtrAcct><Id><IBAN>${clean(debtor.iban ?? "")}</IBAN></Id></DbtrAcct>
      <DbtrAgt><FinInstnId>${debtor.bic ? `<BIC>${xml(debtor.bic)}</BIC>` : "<Othr><Id>NOTPROVIDED</Id></Othr>"}</FinInstnId></DbtrAgt>
      <ChrgBr>SLEV</ChrgBr>
${tx}
    </PmtInf>
  </CstmrCdtTrfInitn>
</Document>`,
  };
}
