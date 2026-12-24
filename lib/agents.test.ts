import { describe, expect, it } from "vitest";
import { MockLanguageModelV4 } from "ai/test";
import { applyCorrection, runAudit, statusOf } from "./agents";
import { SAMPLES, PROFILE, DEMO_MEMORY, SAMPLE_TRUTH } from "./samples";
import type { Invoice, TraceEvent } from "./schema";

const usage = { inputTokens: { total: 100, noCache: 100, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 50, text: 50, reasoning: 0 } };
const reply = (text: string) => ({ content: [{ type: "text" as const, text }], finishReason: { unified: "stop" as const, raw: "stop" }, usage, warnings: [] });

/** A fake model that plays every agent: it looks at the system prompt to know its role. */
function fakeModel(opts: { misreadS1?: boolean; fail?: boolean } = {}) {
  return new MockLanguageModelV4({
    doGenerate: async (call) => {
      if (opts.fail) throw new Error("gateway unavailable");
      const sys = JSON.stringify(call.prompt.find((m) => m.role === "system"));
      const user = JSON.stringify(call.prompt.filter((m) => m.role === "user"));
      if (sys.includes("Reader agent")) {
        const id = user.match(/SAMPLE:(s\d)/)?.[1] ?? "s1";
        const inv = structuredClone(SAMPLE_TRUTH[id]) as Invoice;
        if (opts.misreadS1 && id === "s1") inv.totals.grandTotal = (inv.totals.grandTotal ?? 0) + 900;
        return reply(JSON.stringify(inv));
      }
      if (sys.includes("Investigator agent")) {
        const misreads = opts.misreadS1 && user.includes("KPI/26-27/0418") && user.includes("grand-total") ? [{ code: "grand-total", field: "totals.grandTotal", correctValue: SAMPLE_TRUTH.s1.totals.grandTotal, evidence: "Printed total is lower" }] : [];
        return reply(JSON.stringify({ misreads, confirmed: [], extra: [] }));
      }
      if (sys.includes("Reporter agent")) return reply(JSON.stringify({ headline: "Some invoices need attention.", summary: "Checked.", reasons: [], actions: ["Fix it"] }));
      return reply("ok");
    },
  });
}

const docs = (ids: string[]) => ids.map((id) => ({ id, name: SAMPLES.find((s) => s.id === id)!.file, text: `SAMPLE:${id}` }));

async function run(ids: string[], model = fakeModel(), fallback = model) {
  const events: TraceEvent[] = [];
  const report = await runAudit({ invoices: docs(ids), profile: PROFILE, memory: DEMO_MEMORY, emit: (e) => events.push(e), today: "2026-12-25", sampleTruth: SAMPLE_TRUTH, models: { primary: model, fallback } });
  const findings = events.flatMap((e) => (e.type === "finding" ? [e.finding] : []));
  return { report, events, findings };
}

describe("runAudit with a mock model", () => {
  it("catches every planted problem across all nine samples", async () => {
    const { report, findings } = await run(SAMPLES.map((s) => s.id));
    for (const s of SAMPLES) {
      const codes = findings.filter((f) => f.invoice === s.file && f.severity !== "info").map((f) => f.code);
      for (const e of s.expect) expect(codes, s.file).toContain(e);
      if (!s.expect.length) expect(codes, s.file).toEqual([]);
    }
    expect(report.verdict).toBe("hold");
    expect(report.perInvoice.find((p) => p.invoice === "01-kaveri-clean.pdf")?.status).toBe("pass");
    expect(report.itcAtRisk).toBeGreaterThan(0);
  });

  it("streams a trace with every agent", async () => {
    const { events } = await run(["s1", "s2"]);
    const agents = new Set(events.flatMap((e) => (e.type === "agent" ? [e.agent] : [])));
    for (const a of ["Orchestrator", "Reader", "Checker", "Investigator", "Reporter"]) expect(agents).toContain(a);
    expect(events.at(-1)?.type).toBe("report");
  });

  it("self-corrects a misread: the Investigator fixes it and the Checker re-runs", async () => {
    const { report, events, findings } = await run(["s1"], fakeModel({ misreadS1: true }));
    expect(events.some((e) => e.type === "agent" && e.agent === "Orchestrator" && e.message.includes("misread"))).toBe(true);
    expect(findings.some((f) => f.code === "grand-total")).toBe(false);
    expect(report.perInvoice[0].status).toBe("pass");
  });

  it("falls back to the backup model when the main one fails", async () => {
    const { events, report } = await run(["s2"], fakeModel({ fail: true }), fakeModel());
    expect(events.some((e) => e.type === "agent" && e.status === "fallback")).toBe(true);
    expect(report.perInvoice[0].status).toBe("hold");
  });

  it("still finishes when every model is down (sample data + template memo)", async () => {
    const dead = fakeModel({ fail: true });
    const { report, events } = await run(["s3"], dead, dead);
    expect(events.some((e) => e.type === "agent" && e.agent === "Reader" && e.status === "fallback")).toBe(true);
    expect(report.verdict).toBe("hold");
    expect(report.headline).toMatch(/held/);
  });
});

describe("helpers", () => {
  it("applies a correction only when the path and type are valid", () => {
    const inv = SAMPLE_TRUTH.s1;
    expect(applyCorrection(inv, "totals.grandTotal", "12345").totals.grandTotal).toBe(12345);
    expect(applyCorrection(inv, "lines.0.taxableValue", 10).lines[0].taxableValue).toBe(10);
    expect(applyCorrection(inv, "nope.field", 1)).toBe(inv);
    expect(applyCorrection(inv, "totals.grandTotal", "abc")).toBe(inv);
  });
  it("computes status from severities", () => {
    expect(statusOf([])).toBe("pass");
    expect(statusOf([{ invoice: "a", code: "x", severity: "warning", title: "", detail: "", source: "rule" }])).toBe("review");
    expect(statusOf([{ invoice: "a", code: "x", severity: "error", title: "", detail: "", source: "rule" }])).toBe("hold");
  });
});
