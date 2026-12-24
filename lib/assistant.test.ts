import { describe, expect, it } from "vitest";
import { MockLanguageModelV4 } from "ai/test";
import { clerk, describeAction, draftFallback, drafter, parseCommandFallback, spokenToText } from "./assistant";
import { checkInvoice } from "./gst";
import { SAMPLE_TRUTH, PROFILE } from "./samples";

const usage = { inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 10, text: 10, reasoning: 0 } };
const model = (text: string | Error) =>
  new MockLanguageModelV4({
    doGenerate: async () => {
      if (text instanceof Error) throw text;
      return { content: [{ type: "text" as const, text }], finishReason: { unified: "stop" as const, raw: "stop" }, usage, warnings: [] };
    },
  });

describe("Clerk fallback parser", () => {
  it("understands commands", () => {
    const t = (s: string) => parseCommandFallback(s).actions.map((a) => a.type);
    expect(t("load the samples and audit them")).toEqual(["loadSamples", "runAudit"]);
    expect(t("set approval limit to 50 thousand")).toEqual(["setApprovalLimit"]);
    expect(parseCommandFallback("approval limit 2 lakh").actions[0]).toEqual({ type: "setApprovalLimit", value: 200000 });
    expect(t("sirf hold wale dikhao")).toEqual(["showOnly"]);
    expect(parseCommandFallback("hold Deccan Steel invoice").actions[0]).toEqual({ type: "decide", supplier: "deccan steel", decision: "hold" });
    expect(t("jaanch karo")).toEqual(["runAudit"]);
  });
  it("reads a simple spoken invoice", () => {
    const r = parseCommandFallback("Invoice from Kaveri Packaging, 400 boxes at 38.5 rupees, 18 percent, CGST SGST");
    const a = r.actions.find((x) => x.type === "addInvoice");
    expect(a && a.type === "addInvoice" && a.invoice).toMatchObject({ supplierName: "Kaveri Packaging", taxType: "CGST+SGST", items: [{ quantity: 400, unitPrice: 38.5, gstRate: 18 }] });
    expect(r.reply).toMatch(/Kaveri/);
  });
  it("says so when it doesn't understand", () => expect(parseCommandFallback("what a nice day").actions).toEqual([]));
});

describe("Clerk agent", () => {
  it("uses the model's actions when available", async () => {
    const r = await clerk("do sau box Kaveri se, 38 rupaye, 18 percent", { primary: model(JSON.stringify({ actions: [{ type: "runAudit" }], reply: "Theek hai" })), fallback: model(new Error("x")) });
    expect(r.actions).toEqual([{ type: "runAudit" }]);
    expect(r.reply).toBe("Theek hai");
  });
  it("falls back to rules when every model fails", async () => {
    const dead = model(new Error("down"));
    const r = await clerk("load samples", { primary: dead, fallback: dead });
    expect(r.by).toBe("rules");
    expect(r.actions[0].type).toBe("loadSamples");
  });
  it("describes actions for the confirmation card", () => expect(describeAction({ type: "setApprovalLimit", value: 50000 })).toBe("set your approval limit to ₹50,000"));
});

describe("spoken invoice → document text", () => {
  it("writes text the Reader can read, with the tax split the user said", () => {
    const txt = spokenToText({ supplierName: "Kaveri", supplierGstin: null, invoiceNumber: "K1", invoiceDate: "2026-12-20", placeOfSupply: "07-Delhi", items: [{ description: "boxes", quantity: 400, unitPrice: 38.5, gstRate: 18, hsn: null }], taxType: "CGST+SGST", bankAccount: null }, PROFILE);
    expect(txt).toContain("taxable 15400.00");
    expect(txt).toContain("CGST 1386.00 SGST 1386.00");
    expect(txt).toContain(PROFILE.gstin!);
  });
});

describe("Drafter", () => {
  const inv = SAMPLE_TRUTH.s2;
  const findings = checkInvoice("02", inv, { buyerGstin: PROFILE.gstin, today: "2026-12-25" });
  it("template quotes every problem and signs off", () => {
    const d = draftFallback(inv, findings, "Himanshu");
    expect(d.subject).toContain("DSU/1187");
    expect(d.body).toContain("CGST + SGST charged on an inter-state supply");
    expect(d.body.trim().endsWith("Himanshu")).toBe(true);
  });
  it("falls back to the template when models fail", async () => {
    const dead = model(new Error("down"));
    expect((await drafter(inv, findings, "Himanshu", { primary: dead, fallback: dead })).by).toBe("template");
  });
});
