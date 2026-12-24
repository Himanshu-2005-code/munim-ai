/*
  The Matcher: a three-way match of invoice ↔ purchase order ↔ goods receipt. Deterministic code, no AI.
  It catches the most common way businesses overpay: being billed for more than was ordered or delivered,
  or at a higher price than agreed.
*/
import type { Finding, GoodsReceipt, Invoice, PurchaseOrder } from "./schema.js";
import { clean, moneyFormatter, r2 } from "./tax/index.js";

export interface MatchOptions {
  /** Allowed price difference, percent. Default 2. */
  priceTolerance?: number;
  /** Allowed quantity above what was received, percent. Default 0. */
  qtyTolerance?: number;
  /** Flag invoices that quote no PO. */
  requirePo?: boolean;
}

const words = (s: string) => new Set(s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((w) => w.length > 2));
function similarity(a: string, b: string) {
  const x = words(a),
    y = words(b);
  if (!x.size || !y.size) return 0;
  let both = 0;
  for (const w of x) if (y.has(w)) both++;
  return both / Math.min(x.size, y.size);
}
const samePo = (a: string, b: string) => clean(a).replace(/^PO/, "") === clean(b).replace(/^PO/, "");

export function findPurchaseOrder(inv: Invoice, pos: PurchaseOrder[]): PurchaseOrder | undefined {
  return inv.poNumber ? pos.find((p) => samePo(p.number, inv.poNumber!)) : undefined;
}

/** Compare one invoice with its purchase order and what was received. */
export function matchPurchaseOrder(label: string, inv: Invoice, pos: PurchaseOrder[], receipts: GoodsReceipt[], opts: MatchOptions = {}): Finding[] {
  const out: Finding[] = [];
  const add = (f: Omit<Finding, "invoice" | "source">) => out.push({ invoice: label, source: "rule", ...f });
  const priceTol = (opts.priceTolerance ?? 2) / 100;
  const qtyTol = (opts.qtyTolerance ?? 0) / 100;
  if (!inv.poNumber) {
    if (opts.requirePo) add({ code: "no-po", severity: "warning", title: "No purchase order quoted", detail: "Your policy is to pay only invoices that quote a PO number. Ask the supplier which order this is for." });
    return out;
  }
  const po = findPurchaseOrder(inv, pos);
  if (!po) {
    if (pos.length) add({ code: "po-not-found", severity: "warning", title: `PO ${inv.poNumber} not found`, detail: "The invoice quotes a purchase order that isn't in your list of open orders.", found: inv.poNumber });
    return out;
  }
  const money = moneyFormatter(po.currency);
  if (po.supplierTaxId && inv.supplier.taxId && clean(po.supplierTaxId) !== clean(inv.supplier.taxId))
    add({ code: "po-supplier", severity: "error", title: "PO belongs to a different supplier", detail: `PO ${po.number} was raised with ${po.supplier}, not ${inv.supplier.name ?? inv.supplier.taxId}.`, expected: po.supplierTaxId, found: inv.supplier.taxId });
  if (inv.currency && po.currency && inv.currency !== po.currency) add({ code: "po-currency", severity: "warning", title: `Billed in ${inv.currency}, ordered in ${po.currency}`, detail: "The currency differs from the purchase order, so you may pay an exchange-rate difference." });

  const got = receipts.filter((r) => samePo(r.poNumber, po.number));
  inv.lines.forEach((l, i) => {
    const n = i + 1;
    const desc = l.description ?? "";
    let best = -1,
      score = 0;
    po.lines.forEach((pl, j) => {
      const s = similarity(desc, pl.description);
      if (s > score) {
        score = s;
        best = j;
      }
    });
    if (best < 0 || score < 0.34) {
      if (po.lines.length === inv.lines.length) best = i;
      else {
        add({ code: "po-extra-line", severity: "warning", title: `Line ${n}: not on the purchase order`, detail: `“${desc || "This line"}” doesn't match anything on PO ${po.number}.` });
        return;
      }
    }
    const pl = po.lines[best];
    if (l.unitPrice != null && l.unitPrice > pl.unitPrice * (1 + priceTol) + 0.005)
      add({ code: "po-price", severity: "error", title: `Line ${n}: price is higher than the PO`, detail: `PO ${po.number} agreed ${money(pl.unitPrice)} per unit; the invoice charges ${money(l.unitPrice)} (${Math.round(((l.unitPrice - pl.unitPrice) / pl.unitPrice) * 1000) / 10}% more). Over ${l.quantity ?? 1} units that's ${money(r2((l.unitPrice - pl.unitPrice) * (l.quantity ?? 1)))} too much.`, expected: money(pl.unitPrice), found: money(l.unitPrice) });
    if (l.quantity != null && l.quantity > pl.quantity) add({ code: "po-qty-ordered", severity: "warning", title: `Line ${n}: more billed than ordered`, detail: `Ordered ${pl.quantity}, billed ${l.quantity}.`, expected: String(pl.quantity), found: String(l.quantity) });
    const received = got.filter((r) => similarity(r.description, pl.description) >= 0.34 || r.description === pl.description).reduce((a, r) => a + r.quantity, 0);
    if (got.length && l.quantity != null && l.quantity > received * (1 + qtyTol))
      add({ code: "po-qty-received", severity: "error", title: `Line ${n}: billed for more than was delivered`, detail: `Goods receipts for PO ${po.number} show ${received} received; the invoice bills ${l.quantity}. Pay only for what arrived, or wait for the rest.`, expected: String(received), found: String(l.quantity) });
    else if (!got.length) add({ code: "po-no-receipt", severity: "info", title: `Line ${n}: no goods receipt yet`, detail: `Nothing has been recorded as received against PO ${po.number}. Confirm delivery before paying.` });
  });
  // Report "no receipt" only once.
  const firstNoReceipt = out.findIndex((f) => f.code === "po-no-receipt");
  return out.filter((f, i) => f.code !== "po-no-receipt" || i === firstNoReceipt).map((f) => (f.code === "po-no-receipt" ? { ...f, title: "No goods receipt yet" } : f));
}
