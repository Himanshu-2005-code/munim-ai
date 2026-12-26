/*
  Two more agents that work with the person, not instead of them.

  Clerk     turns what the user says (English, Hindi or Hinglish) into proposed actions:
            add an invoice they read out, run the audit, change a setting, decide on an invoice.
            Every proposal is shown for confirmation before anything changes.
  Drafter   writes the message to a supplier asking for a corrected invoice, quoting the exact
            findings. The user reviews and sends it themselves.

  Both have a rule-based fallback, so the feature still works when no model is available.
*/
import { generateText, Output } from "ai";
import { z } from "zod";
import { MODELS } from "./agents.js";
import type { Finding, Invoice } from "./schema.js";
import { ClerkReplySchema, draftFallback, parseCommandFallback, type ClerkReply, type Draft } from "./assist-shared.js";
export * from "./assist-shared.js";
import { QuerySchema, planQuestion, type Query } from "./ask.js";

type Model = Parameters<typeof generateText>[0]["model"];

async function withFallback<T>(fn: (m: Model) => Promise<T>, models?: { primary: Model; fallback: Model }): Promise<{ value: T; model: string } | null> {
  const chain = [models?.primary ?? MODELS.primary, models?.fallback ?? MODELS.fallback];
  for (const m of chain) {
    try {
      return { value: await fn(m), model: typeof m === "string" ? m : m.modelId };
    } catch {
      /* try the next model */
    }
  }
  return null;
}

const CLERK_SYSTEM = `You are the Clerk agent of Vouch, an Indian GST invoice auditor. The user speaks English, Hindi or Hinglish (speech-to-text, so expect errors: "eighteen percent" = 18, "do sau" = 200, "sat sau" = 700, "lakh" = 100000).
Turn what they said into actions. Never invent numbers they did not say; use null.
- Reading out an invoice → addInvoice (supplier, GSTIN if spoken, items with quantity and unit price, GST rate).
- "audit", "check karo", "jaanch" → runAudit. "samples", "demo" → loadSamples. "clear", "hata do sab" → clearInvoices.
- "approval limit 50 thousand" → setApprovalLimit. "my GSTIN is ..." → setTaxId.
- "pay Kaveri", "hold Deccan", "query Ganga" → decide.
- "show holds", "sirf hold wale dikhao" → showOnly.
Reply with one short sentence saying what you understood. If the user spoke Hindi or Hinglish (or the app is in Hindi mode), write the reply in simple Hindi in Devanagari script; otherwise in English. Supplier names in actions stay in Latin letters (e.g. "Kaveri Packaging"). The user will confirm before anything happens.`;

export async function clerk(text: string, models?: { primary: Model; fallback: Model }, lang: "en" | "hi" = "en"): Promise<ClerkReply> {
  const res = await withFallback(async (model) => {
    const r = await generateText({ model, system: CLERK_SYSTEM, prompt: (lang === "hi" ? "[App is in Hindi mode]\n" : "") + text.slice(0, 2000), output: Output.object({ schema: ClerkReplySchema }), abortSignal: AbortSignal.timeout(25_000), maxRetries: 0 });
    return r.output as z.infer<typeof ClerkReplySchema>;
  }, models);
  return res ? { ...res.value, by: res.model } : parseCommandFallback(text, lang);
}

const DraftSchema = z.object({ subject: z.string(), body: z.string() });

export async function drafter(inv: Invoice, findings: Finding[], from: string, models?: { primary: Model; fallback: Model }): Promise<Draft> {
  const issues = findings.filter((f) => f.severity !== "info" && f.code !== "bank-changed" && f.code !== "split-billing" && f.code !== "new-vendor");
  const res = await withFallback(async (model) => {
    const r = await generateText({
      model,
      system: "You are the Drafter agent of Vouch. Write a short, polite, firm email from an Indian business to its supplier asking for a corrected GST invoice. Quote each problem exactly as given, with the expected and found values. No threats, no legal advice, no made-up facts. Sign off with the sender name given.",
      prompt: JSON.stringify({ from, supplier: inv.supplier.name, invoiceNumber: inv.invoiceNumber, date: inv.invoiceDate, total: inv.totals.grandTotal, problems: issues.map((f) => ({ title: f.title, detail: f.detail, expected: f.expected, found: f.found })) }),
      output: Output.object({ schema: DraftSchema }),
      abortSignal: AbortSignal.timeout(25_000),
      maxRetries: 0,
    });
    return r.output as z.infer<typeof DraftSchema>;
  }, models);
  return res ? { ...res.value, by: res.model } : draftFallback(inv, issues, from);
}

const ANALYST_SYSTEM = `You are the Analyst agent of Vouch, an accounts-payable app. Turn the user's question about their invoices into a query plan.
You never answer with numbers yourself: code runs your plan on the user's data and computes every figure.
Pick the measure that answers the question. Use filters only when the question asks for them. Use a supplier name only if it is in the supplier list. Dates are relative to "today".`;

/** Analyst: question → query plan. Code then runs the plan, so the model can't invent an amount. */
export async function analyst(text: string, suppliers: string[], today: string, models?: { primary: Model; fallback: Model }): Promise<{ query: Query; by: string }> {
  const res = await withFallback(async (model) => {
    const r = await generateText({
      model,
      system: ANALYST_SYSTEM,
      prompt: JSON.stringify({ today, suppliers: suppliers.slice(0, 80), question: text.slice(0, 500) }),
      output: Output.object({ schema: QuerySchema }),
      abortSignal: AbortSignal.timeout(20_000),
      maxRetries: 0,
    });
    return r.output as Query;
  }, models);
  return res ? { query: res.value, by: res.model } : { query: planQuestion(text, suppliers, today), by: "rules" };
}
