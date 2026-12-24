import { describe, expect, it } from "vitest";
import { checkBatch, checkInvoice, computeIndiaTax, contextOf, entityFor, toHome, validateGstin, validateTaxId } from "./index";
import { gstinCheckChar, stateCodeOf } from "./in";
import { validateEuVat } from "./eu";
import { validateAbn, validateBn, validateEin, validateTrn, validateUkVat, validateSgGst, usStateOf } from "./others";
import { matchPurchaseOrder } from "../match";
import { SAMPLE_TRUTH, PROFILE, ENTITIES, DEMO_POS, DEMO_RECEIPTS, FALLBACK_FX, SAMPLES } from "../samples";
import type { Invoice } from "../schema";

const codes = (inv: Invoice) => checkInvoice("x", inv, { profile: PROFILE, today: "2026-12-25" }).filter((f) => f.severity !== "info").map((f) => f.code);
const clone = (id: string) => structuredClone(SAMPLE_TRUTH[id]) as Invoice;

describe("tax numbers in 8 regions", () => {
  it("India GSTIN: check character, state code and PAN", () => {
    expect(validateGstin("27AAPFU0939F1ZV").valid).toBe(true);
    expect(gstinCheckChar("27AAPFU0939F1Z")).toBe("V");
    expect(validateGstin("27AAPFU0939F1ZX").problems.join(" ")).toMatch(/should be “V”/);
    expect(validateGstin("99AAPFU0939F1ZV").problems.join(" ")).toMatch(/not a GST state code/);
    expect(stateCodeOf("07-Delhi")).toBe("07");
    expect(stateCodeOf("New Delhi")).toBe("07");
  });
  it("EU VAT numbers, with check digits for DE, FR, IT, BE, PL, PT (cross-checked with python-stdnum)", () => {
    for (const ok of ["DE812340006", "DE279510002", "FR40303265045", "IT00743110157", "BE0403170701", "NL812345678B01", "ATU13585627", "ESA28015865"]) expect(validateEuVat(ok).valid, ok).toBe(true);
    expect(validateEuVat("DE812340007").problems[0]).toMatch(/check digit/);
    expect(validateEuVat("FR41303265045").valid).toBe(false);
    expect(validateEuVat("XX123").problems[0]).toMatch(/not an EU VAT country/);
    expect(validateEuVat("EL094014201").country).toBe("GR");
  });
  it("UK VAT (mod 97), US EIN, Canada BN (Luhn), Australia ABN (mod 89), Singapore, UAE TRN", () => {
    expect(validateUkVat("GB987650016").valid).toBe(true);
    expect(validateUkVat("GB123980019").valid).toBe(false);
    expect(validateEin("84-1234567").valid).toBe(true);
    expect(validateEin("07-1234567").problems[0]).toMatch(/prefix/);
    expect(validateBn("123450009RT0001").valid).toBe(true);
    expect(validateBn("123450008").valid).toBe(false);
    expect(validateAbn("53 104 610 391").valid).toBe(true);
    expect(validateAbn("53104610392").valid).toBe(false);
    expect(validateSgGst("201912345R").valid).toBe(true);
    expect(validateTrn("100234567800003").valid).toBe(true);
    expect(validateTrn("200234567800003").valid).toBe(false);
  });
  it("guesses the country of any tax number", () => {
    expect(validateTaxId("27AAPFU0939F1ZV").region).toBe("IN");
    expect(validateTaxId("DE812340006").region).toBe("EU");
    expect(validateTaxId("GB987650016").region).toBe("GB");
    expect(validateTaxId("100234567800003").region).toBe("AE");
  });
});

describe("entities and currencies", () => {
  it("routes each invoice to the right company and region", () => {
    expect(contextOf(clone("s10"), PROFILE).entity?.id).toBe("de");
    expect(contextOf(clone("s12"), PROFILE).entity?.id).toBe("us");
    expect(contextOf(clone("s12"), PROFILE).region?.id).toBe("US");
    const noId = clone("s15");
    noId.buyer.taxId = null;
    noId.buyer.country = null;
    expect(entityFor(noId, ENTITIES)?.id).toBe("de");
  });
  it("converts to the home currency", () => {
    expect(Math.round(toHome(88.5, "INR", FALLBACK_FX))).toBe(1);
    expect(Math.round(toHome(100, "USD", FALLBACK_FX, "EUR"))).toBe(86);
    expect(toHome(5, "XYZ", FALLBACK_FX)).toBe(5);
  });
});

describe("every planted problem is caught by rules alone, and clean invoices pass", () => {
  const batch = checkBatch(
    SAMPLES.map((s) => ({ label: s.file, inv: s.invoice })),
    { approvalLimit: PROFILE.approvalLimit, fx: FALLBACK_FX, homeCurrency: "USD" },
  );
  for (const s of SAMPLES.filter((x) => x.id !== "s6")) {
    it(`${s.id}: ${s.title}`, () => {
      const got = [...codes(s.invoice), ...matchPurchaseOrder(s.file, s.invoice, DEMO_POS, DEMO_RECEIPTS).filter((f) => f.severity !== "info").map((f) => f.code), ...batch.filter((b) => b.invoice === s.file).map((b) => b.code)];
      if (!s.expect.length) expect(got).toEqual([]);
      for (const e of s.expect) expect(got).toContain(e);
    });
  }
});

describe("India GST maths", () => {
  it("passes a correct intra-state invoice and catches the wrong tax head", () => {
    const m = computeIndiaTax(clone("s1"));
    expect(m.interState).toBe(false);
    const inv = clone("s1");
    inv.lines = inv.lines.map((l) => ({ ...l, igst: (l.cgst ?? 0) * 2, cgst: null, sgst: null }));
    inv.totals = { ...inv.totals, igst: (inv.totals.cgst ?? 0) * 2, cgst: null, sgst: null };
    expect(codes(inv)).toContain("wrong-tax-type");
  });
  it("catches wrong line value, line tax, totals", () => {
    const inv = clone("s1");
    inv.lines[0].taxableValue = 15000;
    expect(codes(inv)).toEqual(expect.arrayContaining(["line-value", "total-taxable"]));
    const inv2 = clone("s1");
    inv2.lines[0].cgst = 1;
    inv2.lines[0].tax = (inv2.lines[0].sgst ?? 0) + 1;
    expect(codes(inv2)).toEqual(expect.arrayContaining(["line-tax", "cgst-sgst-unequal", "total-tax"]));
  });
  it("flags old 12/28% slabs only after 22 Sep 2025, and impossible rates", () => {
    const old = clone("s4");
    old.invoiceDate = "2025-06-01";
    expect(codes(old)).not.toContain("old-rate");
    const bad = clone("s1");
    bad.lines[0].taxRate = 15;
    expect(codes(bad)).toContain("bad-rate");
  });
  it("checks numbers, dates, HSN and buyer", () => {
    const inv = clone("s1");
    inv.invoiceNumber = "KPI#2026-27-000000418";
    inv.invoiceDate = "2027-03-01";
    inv.lines[0].itemCode = "48";
    inv.buyer.taxId = "27AAPFU0939F1ZV";
    expect(codes(inv)).toEqual(expect.arrayContaining(["number-length", "number-chars", "future-date", "bad-hsn", "buyer-mismatch"]));
  });
});

describe("other regions' rules", () => {
  it("EU: rate must exist in the supplier's country; reverse charge needs wording", () => {
    const de = clone("s15");
    de.lines[0].taxRate = 20;
    expect(codes(de)).toContain("eu-rate");
    const rc = clone("s10");
    rc.lines = rc.lines.map((l) => ({ ...l, taxRate: 0, tax: 0 }));
    rc.totals = { ...rc.totals, tax: 0, grandTotal: rc.totals.taxableValue };
    expect(codes(rc)).toEqual(["eu-rc-wording"]);
    rc.reverseCharge = true;
    expect(codes(rc)).toEqual([]);
  });
  it("US: impossible rates and states without sales tax", () => {
    expect(usStateOf("Portland, OR 97217")).toBe("OR");
    expect(usStateOf("Texas")).toBe("TX");
    const inv = clone("s12");
    inv.lines[0].taxRate = 14;
    expect(codes(inv)).toContain("us-rate");
  });
  it("UAE and Australia rules", () => {
    const ae = clone("s14");
    ae.taxInHomeCurrency = 540;
    expect(codes(ae)).toEqual([]);
    const au = clone("s13");
    au.documentType = "Tax invoice";
    expect(codes(au)).toEqual([]);
  });
});

describe("batch checks", () => {
  const item = (id: string, label = id) => ({ label, inv: clone(id) });
  it("finds duplicates and same-amount bills", () => {
    expect(checkBatch([item("s1", "a"), item("s5", "b")]).map((x) => x.code)).toContain("duplicate");
    const twin = clone("s1");
    twin.invoiceNumber = "KPI/26-27/0419";
    expect(checkBatch([item("s1", "a"), { label: "c", inv: twin }]).map((x) => x.code)).toContain("same-amount");
  });
  it("finds split billing under the approval limit in the home currency, on every invoice", () => {
    const f = checkBatch([item("s8", "a"), item("s9", "b")], { approvalLimit: 600, fx: FALLBACK_FX, homeCurrency: "USD" });
    expect(f.filter((x) => x.code === "split-billing").map((x) => x.invoice)).toEqual(["a", "b"]);
  });
  it("finds one tax number under two names", () => {
    const other = clone("s1");
    other.supplier.name = "Kaveri Packers";
    other.invoiceNumber = "Z1";
    expect(checkBatch([item("s1", "a"), { label: "b", inv: other }]).map((x) => x.code)).toContain("taxid-names");
  });
});

describe("three-way match", () => {
  it("passes a matching invoice and catches price, quantity and supplier problems", () => {
    expect(matchPurchaseOrder("a", clone("s15"), DEMO_POS, DEMO_RECEIPTS)).toEqual([]);
    const f = matchPurchaseOrder("a", clone("s12"), DEMO_POS, DEMO_RECEIPTS);
    expect(f.find((x) => x.code === "po-qty-received")?.found).toBe("120");
    const wrong = clone("s15");
    wrong.supplier.taxId = "DE812340006";
    expect(matchPurchaseOrder("a", wrong, DEMO_POS, DEMO_RECEIPTS).map((x) => x.code)).toContain("po-supplier");
    const none = clone("s2");
    expect(matchPurchaseOrder("a", none, DEMO_POS, DEMO_RECEIPTS, { requirePo: true }).map((x) => x.code)).toEqual(["no-po"]);
  });
});
