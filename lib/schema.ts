import { z } from "zod";

/** What the Reader agent must extract from each invoice, in any country. Every field is nullable: the model must say "not found" rather than guess. */
export const PartySchema = z.object({
  name: z.string().nullable(),
  taxId: z.string().nullable().describe("Tax registration number exactly as printed: GSTIN, VAT number, ABN, EIN, GST/HST number, UEN or TRN. Null if none"),
  address: z.string().nullable(),
  state: z.string().nullable().describe("State, province or region as printed, or null"),
  country: z.string().nullable().describe("Country as a 2-letter ISO code (IN, DE, GB, US, CA, AU, SG, AE…) if it can be read from the address or tax ID, else null"),
});

export const LineSchema = z.object({
  description: z.string().nullable(),
  itemCode: z.string().nullable().describe("HSN/SAC, commodity or product code exactly as printed"),
  quantity: z.number().nullable(),
  unit: z.string().nullable(),
  unitPrice: z.number().nullable(),
  discount: z.number().nullable().describe("Discount amount for this line in the invoice currency, or null"),
  taxableValue: z.number().nullable().describe("Net amount of the line before tax"),
  taxRate: z.number().nullable().describe("Total tax rate in percent for this line (VAT, GST, HST, sales tax), e.g. 18 or 20"),
  tax: z.number().nullable().describe("Total tax amount on this line, if printed"),
  cgst: z.number().nullable().describe("India only: CGST amount on this line"),
  sgst: z.number().nullable().describe("India only: SGST/UTGST amount on this line"),
  igst: z.number().nullable().describe("India only: IGST amount on this line"),
});

export const InvoiceSchema = z.object({
  documentType: z.string().nullable().describe("Heading printed on the document, e.g. 'Tax Invoice', 'VAT Invoice', 'Invoice', 'Proforma Invoice', 'Quote'"),
  invoiceNumber: z.string().nullable(),
  invoiceDate: z.string().nullable().describe("Date in YYYY-MM-DD"),
  dueDate: z.string().nullable().describe("Payment due date in YYYY-MM-DD, if printed"),
  paymentTerms: z.string().nullable().describe("Payment terms as printed, e.g. 'Net 30', '2/10 Net 30', 'Due on receipt'"),
  currency: z.string().nullable().describe("3-letter ISO currency code (INR, EUR, GBP, USD, CAD, AUD, SGD, AED…). Infer from symbols like ₹ € £ $ only when unambiguous"),
  poNumber: z.string().nullable().describe("Purchase order (PO) number the invoice refers to, if printed"),
  supplier: PartySchema,
  buyer: PartySchema,
  placeOfSupply: z.string().nullable().describe("Place of supply or ship-to location as printed (state, province or country)"),
  reverseCharge: z.boolean().nullable().describe("True if the invoice says reverse charge / tax payable by the recipient"),
  lines: z.array(LineSchema),
  totals: z.object({
    taxableValue: z.number().nullable(),
    tax: z.number().nullable().describe("Total tax charged (all taxes added together)"),
    cgst: z.number().nullable(),
    sgst: z.number().nullable(),
    igst: z.number().nullable(),
    roundOff: z.number().nullable(),
    grandTotal: z.number().nullable(),
  }),
  taxInHomeCurrency: z.number().nullable().describe("Tax amount restated in local currency, if printed (e.g. 'VAT in AED')"),
  irn: z.string().nullable().describe("India only: Invoice Reference Number (64 hex chars) if printed"),
  bankAccount: z.string().nullable().describe("Bank account number or IBAN as printed (may be masked)"),
  bankCode: z.string().nullable().describe("IFSC, sort code, routing number, BIC or BSB as printed"),
  extractionNotes: z.string().nullable().describe("Anything unreadable or ambiguous"),
});

export type Invoice = z.infer<typeof InvoiceSchema>;
export type Line = z.infer<typeof LineSchema>;

export type Severity = "error" | "warning" | "info";

/** A single audit finding. `source` says whether code proved it (rule) or an AI agent judged it (ai). */
export interface Finding {
  invoice: string; // file / invoice label
  code: string;
  severity: Severity;
  title: string;
  detail: string;
  source: "rule" | "ai";
  ref?: string; // legal or rule reference
  expected?: string;
  found?: string;
}

export interface AuditInput {
  id: string;
  name: string;
  /** base64 file (pdf or image) or plain text */
  data?: string;
  mediaType?: string;
  text?: string;
}

/** One legal entity of the business. Invoices are checked under the tax rules of the entity they are billed to. */
export interface Entity {
  id: string;
  name: string;
  /** 2-letter ISO country code */
  country: string;
  taxId?: string;
  /** 3-letter ISO currency the entity keeps its books in */
  currency: string;
  /** State or province, where tax depends on it (US, Canada, India) */
  state?: string;
  /** The entity's own bank account (IBAN where it has one), used in payment files */
  iban?: string;
  bic?: string;
}

export interface BuyerProfile {
  /** Group or business name */
  name?: string;
  /** Currency for dashboards and the approval limit. Default USD. */
  homeCurrency?: string;
  entities?: Entity[];
  /** Legacy single tax ID; treated as one entity when `entities` is empty. */
  taxId?: string;
  /** Approval limit in the home currency */
  approvalLimit?: number;
  /** How seriously to treat a missing IRN (India e-invoice number). Default "info". */
  irn?: "info" | "warning" | "error";
  /** Flag an invoice this many times larger than the supplier's average. Default 3. */
  unusualMultiple?: number;
  /** Finding codes the business has switched off. Bank-account and tax-maths checks cannot be switched off. */
  skipChecks?: string[];
  /** Let the Investigator agent re-read flagged invoices. Default true. */
  investigate?: boolean;
  /** PO matching: allowed price difference in percent. Default 2. */
  priceTolerance?: number;
  /** PO matching: allowed quantity over the goods received, in percent. Default 0. */
  qtyTolerance?: number;
  /** Flag invoices that don't quote a purchase order. Default false. */
  requirePo?: boolean;
  /** Payment terms in days when an invoice states none. Default 30. */
  defaultTermsDays?: number;
}

export interface PurchaseOrderLine {
  description: string;
  quantity: number;
  unitPrice: number;
}
export interface PurchaseOrder {
  number: string;
  supplier: string;
  supplierTaxId?: string;
  currency: string;
  entityId?: string;
  date?: string;
  lines: PurchaseOrderLine[];
}
export interface GoodsReceipt {
  poNumber: string;
  description: string;
  quantity: number;
  date?: string;
}

/** Exchange rates: how many units of each currency make one unit of `base`. */
export interface FxTable {
  base: string;
  date: string;
  source: string;
  rates: Record<string, number>;
}

/** Checks a business may switch off in Settings. Safety checks (bank change, GSTIN, tax maths) are not in this list. */
export const OPTIONAL_CHECKS: Array<{ codes: string[]; label: string; detail: string }> = [
  { codes: ["duplicate", "same-amount"], label: "Duplicate invoices", detail: "Same number, or same supplier and amount, in one batch." },
  { codes: ["split-billing"], label: "Split billing", detail: "Several bills from one supplier that each sit just under your approval limit." },
  { codes: ["old-rate"], label: "India: old GST rates", detail: "12% or 28% on invoices dated on or after 22 Sep 2025." },
  { codes: ["no-hsn", "bad-hsn"], label: "India: HSN / SAC codes", detail: "Missing or badly formed HSN/SAC codes on each line." },
  { codes: ["us-use-tax"], label: "US: use-tax reminders", detail: "A note when no sales tax was charged on a delivery to a taxing state." },
  { codes: ["po-no-receipt"], label: "No goods receipt yet", detail: "A note when nothing has been recorded as received against the PO." },
  { codes: ["unusual-amount"], label: "Unusually large bills", detail: "Bills far above the supplier's usual amount." },
  { codes: ["vendor-renamed"], label: "Supplier name changes", detail: "The same GSTIN arriving under a different name." },
  { codes: ["new-vendor"], label: "First invoice from a supplier", detail: "A note to check new GSTINs on the GST portal." },
];

export interface VendorMemory {
  taxId: string;
  name: string;
  bankAccount?: string | null;
  invoices: number;
  totalBilled: number;
  /** Currency of totalBilled */
  currency?: string;
  lastInvoiceNumber?: string | null;
  lastSeen?: string;
}

/** Events streamed from the server to the UI, one JSON object per line. */
export type TraceEvent =
  | { type: "run"; id: string; at: number; model: string; invoices: number }
  | { type: "agent"; agent: AgentName; status: "start" | "done" | "error" | "retry" | "fallback"; invoice?: string; message: string; at: number; ms?: number; model?: string }
  | { type: "tool"; agent: AgentName; tool: string; invoice?: string; input: unknown; output: unknown; at: number; ms: number }
  | { type: "extracted"; invoice: string; data: Invoice; confidence: number; at: number }
  | { type: "finding"; finding: Finding; at: number }
  | { type: "report"; report: Report; at: number }
  | { type: "fatal"; message: string; at: number };

export type AgentName = "Orchestrator" | "Reader" | "Checker" | "Matcher" | "Investigator" | "Reporter";

export interface Report {
  verdict: "clear" | "review" | "hold";
  headline: string;
  summary: string;
  perInvoice: Array<{ invoice: string; status: "pass" | "review" | "hold"; reason: string }>;
  actions: string[];
  /** Tax you could lose on held invoices, in the home currency */
  taxAtRisk: number;
  /** Home currency for taxAtRisk */
  currency: string;
  usage: { inputTokens: number; outputTokens: number; calls: number; costUsd: number };
}
