import { describe, expect, it } from "vitest";
import { checkBatch, checkInvoice, computeTax, gstinCheckChar, stateCodeOf, validateGstin } from "./gst";
import { SAMPLE_TRUTH, PROFILE } from "./samples";
import type { Invoice } from "./schema";

const codes = (inv: Invoice) => checkInvoice("x", inv, { buyerGstin: PROFILE.gstin, today: "2026-12-25" }).filter((f) => f.severity !== "info").map((f) => f.code);
const clone = (id: string) => structuredClone(SAMPLE_TRUTH[id]) as Invoice;

describe("GSTIN", () => {
  it("accepts a real published GSTIN and computes check characters", () => {
    expect(validateGstin("27AAPFU0939F1ZV").valid).toBe(true);
    expect(gstinCheckChar("27AAPFU0939F1Z")).toBe("V");
  });
  it("explains what is wrong with a bad one", () => {
    const r = validateGstin("27AAPFU0939F1ZX");
    expect(r.valid).toBe(false);
    expect(r.problems.join(" ")).toMatch(/should be “V”/);
    expect(validateGstin("99AAPFU0939F1ZV").problems.join(" ")).toMatch(/not a GST state code/);
    expect(validateGstin("27AAPFU0939").problems[0]).toMatch(/11 characters/);
    expect(validateGstin(null).valid).toBe(false);
  });
  it("reads state codes from place of supply text", () => {
    expect(stateCodeOf("07-Delhi")).toBe("07");
    expect(stateCodeOf("Maharashtra")).toBe("27");
    expect(stateCodeOf("New Delhi")).toBe("07");
    expect(stateCodeOf("Narnia")).toBeNull();
  });
});

describe("tax maths", () => {
  it("passes a correct intra-state invoice", () => {
    expect(codes(clone("s1"))).toEqual([]);
    const m = computeTax(clone("s1"));
    expect(m.interState).toBe(false);
    expect(m.expected.cgst).toBe(m.expected.sgst);
  });
  it("catches CGST+SGST on an inter-state supply", () => expect(codes(clone("s2"))).toContain("wrong-tax-type"));
  it("catches IGST on an intra-state supply", () => {
    const inv = clone("s1");
    inv.lines = inv.lines.map((l) => ({ ...l, igst: (l.cgst ?? 0) * 2, cgst: null, sgst: null }));
    inv.totals = { ...inv.totals, igst: (inv.totals.cgst ?? 0) * 2, cgst: null, sgst: null };
    expect(codes(inv)).toContain("wrong-tax-type");
  });
  it("catches wrong line value, line tax, totals and grand total", () => {
    const inv = clone("s1");
    inv.lines[0].taxableValue = 15000;
    expect(codes(inv)).toEqual(expect.arrayContaining(["line-value", "total-taxable"]));
    const inv2 = clone("s1");
    inv2.lines[0].cgst = 1;
    expect(codes(inv2)).toEqual(expect.arrayContaining(["line-tax", "cgst-sgst-unequal", "total-tax"]));
    expect(codes(clone("s3"))).toContain("grand-total");
  });
  it("flags old 12/28% slabs after 22 Sep 2025 but not before", () => {
    expect(codes(clone("s4"))).toContain("old-rate");
    const old = clone("s4");
    old.invoiceDate = "2025-06-01";
    expect(codes(old)).not.toContain("old-rate");
    const bad = clone("s1");
    bad.lines[0].gstRate = 15;
    expect(codes(bad)).toContain("bad-rate");
  });
  it("checks documents, numbers, dates, HSN and buyer", () => {
    expect(codes(clone("s7"))).toContain("not-tax-invoice");
    const inv = clone("s1");
    inv.invoiceNumber = "KPI#2026-27-000000418";
    inv.invoiceDate = "2027-03-01";
    inv.lines[0].hsn = "48";
    inv.buyer.gstin = "27AAPFU0939F1ZV";
    expect(codes(inv)).toEqual(expect.arrayContaining(["number-length", "number-chars", "future-date", "bad-hsn", "buyer-mismatch"]));
  });
});

describe("batch checks", () => {
  const item = (id: string, label = id) => ({ label, inv: clone(id) });
  it("finds duplicates and same-amount bills", () => {
    const f = checkBatch([item("s1", "a"), item("s5", "b")]);
    expect(f.map((x) => x.code)).toContain("duplicate");
    const twin = clone("s1");
    twin.invoiceNumber = "KPI/26-27/0419";
    expect(checkBatch([item("s1", "a"), { label: "c", inv: twin }]).map((x) => x.code)).toContain("same-amount");
  });
  it("finds split billing under the approval limit, on every invoice in the split", () => {
    const f = checkBatch([item("s8", "a"), item("s9", "b")], { approvalLimit: 50000 });
    expect(f.filter((x) => x.code === "split-billing").map((x) => x.invoice)).toEqual(["a", "b"]);
  });
  it("finds one GSTIN under two names", () => {
    const other = clone("s1");
    other.supplier.name = "Kaveri Packers";
    other.invoiceNumber = "Z1";
    expect(checkBatch([item("s1", "a"), { label: "b", inv: other }]).map((x) => x.code)).toContain("gstin-names");
  });
});
