/** A fake model that plays every agent, for tests and offline demos. Never used in production. */
import { MockLanguageModelV4 } from "ai/test";
import { SAMPLE_TRUTH } from "./samples.js";
import type { Invoice } from "./schema.js";

const usage = { inputTokens: { total: 1200, noCache: 1200, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 300, text: 300, reasoning: 0 } };
const reply = (text: string) => ({ content: [{ type: "text" as const, text }], finishReason: { unified: "stop" as const, raw: "stop" }, usage, warnings: [] });

export function fakeModel(opts: { misreadS1?: boolean; fail?: boolean; delayMs?: number } = {}) {
  return new MockLanguageModelV4({
    doGenerate: async (call) => {
      if (opts.delayMs) await new Promise((r) => setTimeout(r, opts.delayMs));
      if (opts.fail) throw new Error("gateway unavailable");
      const sys = JSON.stringify(call.prompt.find((m) => m.role === "system"));
      const user = JSON.stringify(call.prompt.filter((m) => m.role === "user"));
      if (sys.includes("Reader agent")) {
        const id = user.match(/SAMPLE:(s\d+)/)?.[1] ?? "s1";
        const inv = structuredClone(SAMPLE_TRUTH[id]) as Invoice;
        if (opts.misreadS1 && id === "s1") inv.totals.grandTotal = (inv.totals.grandTotal ?? 0) + 900;
        return reply(JSON.stringify(inv));
      }
      if (sys.includes("Investigator agent")) {
        const misreads = opts.misreadS1 && user.includes("KPI/26-27/0418") && user.includes("grand-total") ? [{ code: "grand-total", field: "totals.grandTotal", correctValue: SAMPLE_TRUTH.s1.totals.grandTotal, evidence: "Printed total is lower" }] : [];
        const extra = user.includes("Proforma") ? [{ severity: "warning", title: "Advance payment risk", detail: "A proforma usually asks for payment before the service; ask for the tax invoice after the work is done." }] : [];
        return reply(JSON.stringify({ misreads, confirmed: [], extra }));
      }
      if (sys.includes("Reporter agent")) {
        const userMsg = call.prompt.find((m) => m.role === "user");
        const p = JSON.parse(String((userMsg ? (userMsg.content as Array<{ text: string }>) : [{ text: "{}" }])[0].text));
        const holds = p.invoices.filter((i: { status: string }) => i.status === "hold").length;
        return reply(JSON.stringify({ headline: `Hold ${holds} of ${p.invoices.length} invoices until the suppliers fix them.`, summary: `Parakh found real problems on ${holds} invoices, putting ₹${p.taxAtRisk.toLocaleString("en-IN")} of input tax credit at risk. The rest can be paid or need a quick check.`, reasons: p.invoices.map((i: { invoice: string; findings: string[] }) => ({ invoice: i.invoice, reason: i.findings.find((f) => !f.startsWith("info"))?.split(" — ")[0].replace(/^\w+: /, "") ?? "No problems found." })), actions: ["Call Kaveri Packaging on a known number before paying the new bank account.", "Ask Deccan Steel for a revised invoice with IGST.", "Reject the duplicate Kaveri invoice."] }));
      }
      return reply("ok");
    },
  });
}
