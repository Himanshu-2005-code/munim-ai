/* Glue between the app state and the code-only features: supplier risk, Ask, audit trail. */
import { supplierRisk, type SupplierRisk } from "../../lib/risk";
import type { AskRow } from "../../lib/ask";
import { validateTaxId } from "../../lib/tax";
import { latestRecords, recordInfo, type State } from "../store";

export function riskFor(taxId: string, s: State): SupplierRisk {
  const id = taxId.toUpperCase();
  const m = s.memory.find((x) => x.taxId.toUpperCase() === id);
  const recs = latestRecords(s.invoices).filter((r) => r.invoice.supplier.taxId?.toUpperCase() === id);
  const confirmed = s.confirmedBanks.filter((k) => k.startsWith(`${id}|`)).map((k) => k.split("|")[1] ?? "");
  const vat = s.vatChecks[id] ?? s.vatChecks[taxId];
  const past = Math.max(0, (m?.invoices ?? 0) - recs.length);
  return supplierRisk({
    taxIdValid: validateTaxId(taxId).valid,
    registerValid: vat ? vat.valid : null,
    trustedBank: m?.bankAccount ?? null,
    confirmedBanks: confirmed,
    pastInvoices: past,
    pastAverage: m && m.invoices > 0 && past > 0 ? m.totalBilled / m.invoices : undefined,
    invoices: recs.map((r) => ({
      number: r.invoice.invoiceNumber,
      date: r.invoice.invoiceDate,
      total: r.invoice.totals.grandTotal,
      status: r.status,
      bankAccount: r.invoice.bankAccount,
      poNumber: r.invoice.poNumber,
      codes: r.findings.map((f) => f.code),
    })),
  });
}

export function askRows(s: State): AskRow[] {
  return latestRecords(s.invoices).map((r) => {
    const i = recordInfo(r, s);
    return {
      id: r.id,
      supplier: r.invoice.supplier.name ?? "Unknown supplier",
      country: i.supplierCountry ?? r.invoice.supplier.country ?? null,
      number: r.invoice.invoiceNumber ?? r.label,
      date: r.invoice.invoiceDate,
      due: i.due,
      total: i.total,
      tax: i.tax,
      currency: i.currency,
      status: r.status,
      paid: !!s.paid[r.id],
      findings: r.findings.map((f) => f.title),
    };
  });
}
