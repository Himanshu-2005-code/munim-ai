import { z } from "zod";

/** What the Reader agent must extract from each invoice. Every field is nullable: the model must say "not found" rather than guess. */
export const PartySchema = z.object({
  name: z.string().nullable(),
  gstin: z.string().nullable().describe("15-character GSTIN exactly as printed, or null"),
  address: z.string().nullable(),
  state: z.string().nullable().describe("State name as printed, or null"),
});

export const LineSchema = z.object({
  description: z.string().nullable(),
  hsn: z.string().nullable().describe("HSN or SAC code exactly as printed"),
  quantity: z.number().nullable(),
  unit: z.string().nullable(),
  unitPrice: z.number().nullable(),
  discount: z.number().nullable().describe("Discount amount in rupees for this line, or null"),
  taxableValue: z.number().nullable(),
  gstRate: z.number().nullable().describe("Total GST rate in percent for this line, e.g. 18"),
  cgst: z.number().nullable(),
  sgst: z.number().nullable(),
  igst: z.number().nullable(),
});

export const InvoiceSchema = z.object({
  documentType: z.string().nullable().describe("Heading printed on the document, e.g. 'Tax Invoice', 'Bill of Supply', 'Proforma Invoice'"),
  invoiceNumber: z.string().nullable(),
  invoiceDate: z.string().nullable().describe("Date in YYYY-MM-DD"),
  supplier: PartySchema,
  buyer: PartySchema,
  placeOfSupply: z.string().nullable().describe("Place of supply as printed (state name and/or code)"),
  reverseCharge: z.boolean().nullable(),
  lines: z.array(LineSchema),
  totals: z.object({
    taxableValue: z.number().nullable(),
    cgst: z.number().nullable(),
    sgst: z.number().nullable(),
    igst: z.number().nullable(),
    roundOff: z.number().nullable(),
    grandTotal: z.number().nullable(),
  }),
  irn: z.string().nullable().describe("Invoice Reference Number (64 hex chars) if printed"),
  bankAccount: z.string().nullable().describe("Bank account number as printed (may be masked)"),
  ifsc: z.string().nullable(),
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

export interface BuyerProfile {
  name?: string;
  gstin?: string;
  approvalLimit?: number;
  /** How seriously to treat a missing IRN (e-invoice number). Default "info". */
  irn?: "info" | "warning" | "error";
  /** Flag an invoice this many times larger than the supplier's average. Default 3. */
  unusualMultiple?: number;
  /** Finding codes the business has switched off. Bank-account and tax-maths checks cannot be switched off. */
  skipChecks?: string[];
  /** Let the Investigator agent re-read flagged invoices. Default true. */
  investigate?: boolean;
}

/** Checks a business may switch off in Settings. Safety checks (bank change, GSTIN, tax maths) are not in this list. */
export const OPTIONAL_CHECKS: Array<{ codes: string[]; label: string; detail: string }> = [
  { codes: ["duplicate", "same-amount"], label: "Duplicate invoices", detail: "Same number, or same supplier and amount, in one batch." },
  { codes: ["split-billing"], label: "Split billing", detail: "Several bills from one supplier that each sit just under your approval limit." },
  { codes: ["old-rate"], label: "Old GST rates", detail: "12% or 28% on invoices dated on or after 22 Sep 2025." },
  { codes: ["no-hsn", "bad-hsn"], label: "HSN / SAC codes", detail: "Missing or badly formed HSN/SAC codes on each line." },
  { codes: ["unusual-amount"], label: "Unusually large bills", detail: "Bills far above the supplier's usual amount." },
  { codes: ["vendor-renamed"], label: "Supplier name changes", detail: "The same GSTIN arriving under a different name." },
  { codes: ["new-vendor"], label: "First invoice from a supplier", detail: "A note to check new GSTINs on the GST portal." },
];

export interface VendorMemory {
  gstin: string;
  name: string;
  bankAccount?: string | null;
  invoices: number;
  totalBilled: number;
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

export type AgentName = "Orchestrator" | "Reader" | "Checker" | "Investigator" | "Reporter";

export interface Report {
  verdict: "clear" | "review" | "hold";
  headline: string;
  summary: string;
  perInvoice: Array<{ invoice: string; status: "pass" | "review" | "hold"; reason: string }>;
  actions: string[];
  itcAtRisk: number;
  usage: { inputTokens: number; outputTokens: number; calls: number; costUsd: number };
}
