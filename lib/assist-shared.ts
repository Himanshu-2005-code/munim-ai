/* Client-safe parts of the Clerk and Drafter: schemas, the rule-based parser, templates. No AI imports. */
import { z } from "zod";
import type { Finding, Invoice } from "./schema.js";
import { hasDevanagari, hindiNumbersToDigits, toLatin } from "./hindi.js";

export const SpokenInvoiceSchema = z.object({
  supplierName: z.string().nullable(),
  supplierTaxId: z.string().nullable(),
  invoiceNumber: z.string().nullable(),
  invoiceDate: z.string().nullable().describe("YYYY-MM-DD"),
  placeOfSupply: z.string().nullable(),
  items: z.array(z.object({ description: z.string(), quantity: z.number(), unitPrice: z.number(), taxRate: z.number().nullable(), itemCode: z.string().nullable() })),
  taxType: z.enum(["IGST", "CGST+SGST"]).nullable().describe("Only if the user says which tax was charged"),
  bankAccount: z.string().nullable(),
});
export type SpokenInvoice = z.infer<typeof SpokenInvoiceSchema>;

export const ActionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("addInvoice"), invoice: SpokenInvoiceSchema }),
  z.object({ type: z.literal("runAudit") }),
  z.object({ type: z.literal("loadSamples") }),
  z.object({ type: z.literal("clearInvoices") }),
  z.object({ type: z.literal("setApprovalLimit"), value: z.number() }),
  z.object({ type: z.literal("setTaxId"), value: z.string() }),
  z.object({ type: z.literal("decide"), supplier: z.string().describe("Supplier name or invoice number the user mentioned"), decision: z.enum(["pay", "query", "hold"]) }),
  z.object({ type: z.literal("showOnly"), status: z.enum(["hold", "review", "pass", "all"]) }),
]);
export type Action = z.infer<typeof ActionSchema>;
export const ClerkReplySchema = z.object({ actions: z.array(ActionSchema).max(5), reply: z.string().describe("One short sentence confirming what you understood, in the user's language") });
export type ClerkReply = z.infer<typeof ClerkReplySchema> & { by: string };

const NUM: Record<string, number> = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifteen: 15, eighteen: 18, twenty: 20, forty: 40, fifty: 50, hundred: 100, thousand: 1000, lakh: 100000, ek: 1, do: 2, teen: 3, char: 4, paanch: 5, das: 10, sau: 100, hazaar: 1000, hazar: 1000 };
const num = (s: string) => {
  const t = s.replace(/,/g, "").toLowerCase();
  const m = t.match(/(\d+(?:\.\d+)?)\s*(k|thousand|hazaar|hazar|lakh|lac)?/);
  if (m) return Number(m[1]) * ({ k: 1000, thousand: 1000, hazaar: 1000, hazar: 1000, lakh: 100000, lac: 100000 }[m[2] ?? ""] ?? 1);
  return NUM[t.trim()] ?? NaN;
};

const titleCase = (s: string) => s.replace(/\b[a-z]/g, (c) => c.toUpperCase());
const DECISION: Record<string, "pay" | "hold" | "query"> = { pay: "pay", pe: "pay", pement: "pay", payment: "pay", bhugtan: "pay", approve: "pay", apruv: "pay", hold: "hold", rok: "hold", roko: "hold", query: "query", kveri: "query", kvery: "query", sudhar: "query", sudharo: "query" };

/**
 * Rule-based Clerk for when no model is available: handles commands and simple spoken invoices,
 * in English, Hinglish, or Hindi in Devanagari (as Chrome's Hindi speech-to-text writes it).
 */
export function parseCommandFallback(text: string, lang: "en" | "hi" = "en"): ClerkReply {
  const hindi = lang === "hi" || hasDevanagari(text);
  const latin = hindiNumbersToDigits(toLatin(text));
  const t = latin
    .toLowerCase()
    .replace(/\brivyu\b/g, "review")
    .replace(/\b(sab|sare|saare|sabhi)\b/g, "all")
    .replace(/\bsirph\b/g, "sirf");
  const actions: Action[] = [];
  if (/\b(samples?|sainpal|saimpal|sempal|sampal|demo|namoona|namuna)\b/.test(t)) actions.push({ type: "loadSamples" });
  if (/\b(clear|remove all|hata do|hatao|saaf karo|saph karo)\b/.test(t)) actions.push({ type: "clearInvoices" });
  const lim = t.match(/(?:approval |apruval )?limit[^\d]*([\d,.]+\s*(?:k|thousand|hazaar|hajar|lakh)?)/);
  if (lim) actions.push({ type: "setApprovalLimit", value: num(lim[1]) });
  const gst = latin.toUpperCase().match(/\b(\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z])\b/);
  if (gst && /\b(my|mera|meri|our|hamara)\b/.test(t)) actions.push({ type: "setTaxId", value: gst[1] });
  const show = t.match(/\b(?:show|dikhao|only|sirf)\b.*\b(hold|review|pass|all)\b|\b(hold|review|pass|all)\b.*\b(?:show|dikhao)\b/);
  if (show) actions.push({ type: "showOnly", status: (show[1] ?? show[2]) as "hold" | "review" | "pass" | "all" });
  // English order: "hold Deccan Steel invoice"
  const dec = t.match(/\b(pay|approve|hold|query)\b\s+(?:the\s+)?([a-z][a-z ]{2,30}?)(?:\s+invoice|\s+bill|\s*$|[,.])/);
  // Hindi order: "vista ka bil hold karo", "dekkan stil ka pement kar do", "ganga se kveri karo"
  const hdec = t.match(/([a-z][a-z ]{1,30}?)\s+(?:ka|ki|ke|vala|wala|vale|wale|vali|wali|se)\s+(?:(?:bil+|invois|invoice)\s+)?(pay|pe|pement|payment|bhugtan|approve|apruv|hold|rok|roko|query|kveri|kvery|sudhar|sudharo)\b/);
  if (hdec && !show) actions.push({ type: "decide", supplier: titleCase(hdec[1].replace(/^(aur|and|phir)\s+/, "").trim()), decision: DECISION[hdec[2]] });
  else if (dec && !show && !/\baudit\b/.test(dec[2]) && !/^(karo|kar|kar do|kijiye|karna|karen)$/.test(dec[2].trim())) actions.push({ type: "decide", supplier: dec[2].trim(), decision: DECISION[dec[1]] });
  // "invoice from X, 400 boxes at 38.5, 18 percent" or "X ka bil, 300 boks, 64 rupaye, 18 pratishat"
  const from = latin.match(/(?:invoice|bill)\s+(?:from|of|by)\s+([A-Za-z][A-Za-z &.]{2,40}?)(?:,|\s+for|\s+\d)/i) ?? t.match(/([a-z][a-z &.]{2,40}?)\s+(?:ka|ki|ke)\s+(?:bil+|invois|invoice)\b/);
  const item =
    t.match(/(\d[\d,.]*)\s+([a-z][a-z -]{1,30}?)\s+(?:at|@|rate)\s*(?:rs\.?|rupees|₹)?\s*([\d,.]+)/) ??
    t.match(/(\d[\d,.]*)\s+([a-z][a-z -]{1,20}?)[,\s]+(?:[a-z]+\s+)?(?:₹\s*)?([\d,.]+)\s*(?:rupaye|rupaya|rupees|rupee|rs)\b/);
  if (from && item && !actions.some((a) => a.type === "decide")) {
    const rate = t.match(/(\d+(?:\.\d+)?)\s*(?:%|percent|pratishat|pratisat|parsent|parasent|pratishata)/);
    actions.push({
      type: "addInvoice",
      invoice: { supplierName: titleCase(from[1].trim()), supplierTaxId: gst && !/\b(my|mera)\b/.test(t) ? gst[1] : null, invoiceNumber: null, invoiceDate: null, placeOfSupply: null, items: [{ description: item[2].trim(), quantity: num(item[1]), unitPrice: num(item[3]), taxRate: rate ? Number(rate[1]) : null, itemCode: null }], taxType: /\bigst\b/.test(t) ? "IGST" : /\bcgst|sgst\b/.test(t) ? "CGST+SGST" : null, bankAccount: null },
    });
  }
  if (/\b(audit|odit|check|chek|jaanch|janch|jach)\b/.test(t) && !actions.some((a) => a.type === "decide")) actions.push({ type: "runAudit" });
  const L = hindi ? "hi" : "en";
  const reply = actions.length
    ? hindi
      ? `मैंने समझा: ${actions.map((a) => describeAction(a, L)).join("; ")}। ठीक हो तो पुष्टि करें।`
      : `I understood: ${actions.map((a) => describeAction(a)).join("; ")}.`
    : hindi
      ? "माफ़ कीजिए, कोई काम समझ नहीं आया। “सैंपल लोड करो” या “ऑडिट करो” बोलकर देखें।"
      : "Sorry, I didn't catch an action. Try “load samples” or “audit”.";
  return { actions, reply, by: "rules" };
}

const STATUS_HI: Record<string, string> = { hold: "होल्ड", review: "रिव्यू", pass: "पास" };

export function describeAction(a: Action, lang: "en" | "hi" = "en"): string {
  if (lang === "hi")
    switch (a.type) {
      case "addInvoice":
        return `${a.invoice.supplierName ?? "बिना नाम के सप्लायर"} का बिल जोड़ना (${a.invoice.items.length} आइटम)`;
      case "runAudit":
        return "ऑडिट चलाना";
      case "loadSamples":
        return "सैंपल बिल लोड करना";
      case "clearInvoices":
        return "सारे बिल हटाना";
      case "setApprovalLimit":
        return `अप्रूवल लिमिट ₹${a.value.toLocaleString("en-IN")} करना`;
      case "setTaxId":
        return `आपका GSTIN ${a.value} करना`;
      case "decide":
        return a.decision === "pay" ? `${a.supplier} का बिल पेमेंट के लिए मंज़ूर करना` : a.decision === "hold" ? `${a.supplier} का बिल होल्ड करना` : `${a.supplier} से बिल ठीक करवाना`;
      case "showOnly":
        return a.status === "all" ? "सारे बिल दिखाना" : `सिर्फ़ “${STATUS_HI[a.status]}” वाले बिल दिखाना`;
    }
  switch (a.type) {
    case "addInvoice":
      return `add an invoice from ${a.invoice.supplierName ?? "an unnamed supplier"} (${a.invoice.items.length} item${a.invoice.items.length === 1 ? "" : "s"})`;
    case "runAudit":
      return "run the audit";
    case "loadSamples":
      return "load the sample invoices";
    case "clearInvoices":
      return "remove all invoices";
    case "setApprovalLimit":
      return `set your approval limit to ₹${a.value.toLocaleString("en-IN")}`;
    case "setTaxId":
      return `set your GSTIN to ${a.value}`;
    case "decide":
      return `${a.decision} the ${a.supplier} invoice`;
    case "showOnly":
      return a.status === "all" ? "show all invoices" : `show only “${a.status}” invoices`;
  }
}

/** Turn a spoken invoice into invoice text the Reader agent can read, like any other document. */
export function spokenToText(s: SpokenInvoice, buyer: { name?: string; taxId?: string }): string {
  const intra = s.taxType ? s.taxType === "CGST+SGST" : null;
  const lines = s.items.map((it, i) => {
    const taxable = Math.round(it.quantity * it.unitPrice * 100) / 100;
    const tax = it.taxRate != null ? Math.round(taxable * it.taxRate) / 100 : null;
    const split = tax == null || intra == null ? "" : intra ? ` CGST ${(tax / 2).toFixed(2)} SGST ${(tax / 2).toFixed(2)}` : ` IGST ${tax.toFixed(2)}`;
    return `${i + 1}. ${it.description}${it.itemCode ? ` HSN ${it.itemCode}` : ""} — qty ${it.quantity} @ ${it.unitPrice} = taxable ${taxable.toFixed(2)}${it.taxRate != null ? `, GST ${it.taxRate}%` : ""}${split}`;
  });
  return [
    "TAX INVOICE (entered by voice)",
    `Supplier: ${s.supplierName ?? "not stated"}${s.supplierTaxId ? `, GSTIN ${s.supplierTaxId}` : ""}`,
    `Invoice No: ${s.invoiceNumber ?? "not stated"}   Date: ${s.invoiceDate ?? "not stated"}`,
    `Bill to: ${buyer.name ?? ""}${buyer.taxId ? `, GSTIN ${buyer.taxId}` : ""}`,
    s.placeOfSupply ? `Place of supply: ${s.placeOfSupply}` : "",
    ...lines,
    s.bankAccount ? `Bank A/c: ${s.bankAccount}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

export interface Draft {
  subject: string;
  body: string;
  by: string;
}

export function draftFallback(inv: Invoice, findings: Finding[], from: string): Draft {
  const issues = findings.filter((f) => f.severity !== "info");
  const n = inv.invoiceNumber ?? "your recent invoice";
  return {
    subject: `Corrections needed: invoice ${n}`,
    body: [
      `Dear ${inv.supplier.name ?? "Sir/Madam"},`,
      "",
      `We checked invoice ${n}${inv.invoiceDate ? ` dated ${inv.invoiceDate}` : ""} for ₹${(inv.totals.grandTotal ?? 0).toLocaleString("en-IN")} and found the following:`,
      ...issues.map((f, i) => `${i + 1}. ${f.title}. ${f.detail}`),
      "",
      "Please send a corrected tax invoice (or a credit note) so that we can process the payment and claim input tax credit.",
      "",
      "Regards,",
      from,
    ].join("\n"),
    by: "template",
  };
}

