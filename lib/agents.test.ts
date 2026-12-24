import { describe, expect, it } from "vitest";

import { applyCorrection, runAudit, statusOf } from "./agents";
import { fakeModel } from "./mock-model";
import { SAMPLES, PROFILE, DEMO_MEMORY, SAMPLE_TRUTH, DEMO_POS, DEMO_RECEIPTS } from "./samples";
import type { TraceEvent } from "./schema";

const docs = (ids: string[]) => ids.map((id) => ({ id, name: SAMPLES.find((s) => s.id === id)!.file, text: `SAMPLE:${id}` }));

async function run(ids: string[], model = fakeModel(), fallback = model, profile = PROFILE) {
  const events: TraceEvent[] = [];
  const report = await runAudit({ invoices: docs(ids), profile, memory: DEMO_MEMORY, purchaseOrders: DEMO_POS, receipts: DEMO_RECEIPTS, emit: (e) => events.push(e), today: "2026-12-25", sampleTruth: SAMPLE_TRUTH, models: { primary: model, fallback } });
  const findings = events.flatMap((e) => (e.type === "finding" ? [e.finding] : []));
  return { report, events, findings };
}

describe("runAudit with a mock model", () => {
  it("catches every planted problem across all fifteen samples, in six countries", async () => {
    const { report, findings } = await run(SAMPLES.map((s) => s.id));
    for (const s of SAMPLES) {
      const codes = findings.filter((f) => f.invoice === s.file && f.severity !== "info").map((f) => f.code);
      for (const e of s.expect) expect(codes, s.file).toContain(e);
      if (!s.expect.length) expect(codes, s.file).toEqual([]);
    }
    expect(report.verdict).toBe("hold");
    expect(report.perInvoice.find((p) => p.invoice === "01-kaveri-clean.pdf")?.status).toBe("pass");
    expect(report.taxAtRisk).toBeGreaterThan(0);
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

describe("business settings", () => {
  it("skips checks the business switched off, but never the bank-account check", async () => {
    const { findings } = await run(["s1", "s5", "s6"], fakeModel(), fakeModel(), { ...PROFILE, skipChecks: ["duplicate", "same-amount", "new-vendor"] });
    expect(findings.some((f) => f.code === "duplicate")).toBe(false);
    expect(findings.some((f) => f.code === "bank-changed")).toBe(true);
  });

  it("can treat a missing IRN as a reason to hold", async () => {
    const { report, findings } = await run(["s1"], fakeModel(), fakeModel(), { ...PROFILE, irn: "error" });
    expect(findings.find((f) => f.code === "no-irn")?.severity).toBe("error");
    expect(report.perInvoice[0].status).toBe("hold");
  });

  it("skips the Investigator when switched off", async () => {
    const { events } = await run(["s2"], fakeModel(), fakeModel(), { ...PROFILE, investigate: false });
    expect(events.some((e) => e.type === "agent" && e.agent === "Investigator")).toBe(false);
  });
});
