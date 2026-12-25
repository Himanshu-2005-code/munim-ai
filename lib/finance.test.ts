import { describe, expect, it } from "vitest";
import { bucketOf, cashForecast, discountApr, discountOf, dueDateOf, matchGstr2b, parseGstr2b, paymentCsv, quickBooksCsv, sepaXml, spendBy, tallyXml, xeroCsv } from "./finance";
import { SAMPLE_TRUTH, ENTITIES, FALLBACK_FX } from "./samples";

const inv = (id: string) => structuredClone(SAMPLE_TRUTH[id]);

describe("payment terms", () => {
  it("works out due dates from dates or terms", () => {
    expect(dueDateOf(inv("s12"))).toBe("2026-12-27");
    const x = inv("s2");
    x.dueDate = null;
    x.paymentTerms = "Net 45";
    expect(dueDateOf(x)).toBe("2027-01-23");
    x.paymentTerms = "Due on receipt";
    expect(dueDateOf(x)).toBe("2026-12-09");
    x.paymentTerms = null;
    expect(dueDateOf(x, 14)).toBe("2026-12-23");
  });
  it("finds early-payment discounts and their yearly return", () => {
    const d = discountOf(inv("s1"))!;
    expect(d).toMatchObject({ percent: 2, days: 30, by: "2027-01-03" });
    expect(d.amount).toBeCloseTo((inv("s1").totals.grandTotal ?? 0) * 0.02, 1);
    expect(Math.round(discountApr({ ...d, days: 10 }, 30))).toBe(37);
    expect(discountOf(inv("s15"))).toMatchObject({ percent: 3, days: 30, by: "2027-01-18" });
    expect(discountOf(inv("s2"))).toBeNull();
  });
  it("buckets due dates and forecasts cash in the home currency", () => {
    expect(bucketOf("2026-12-20", "2026-12-25")).toBe("overdue");
    expect(bucketOf("2026-12-30", "2026-12-25")).toBe("this-week");
    const f = cashForecast([{ id: "a", inv: inv("s15"), currency: "EUR", amount: 86, due: "2026-12-26" }, { id: "b", inv: inv("s12"), currency: "USD", amount: 50, due: "2027-01-05" }], "2026-12-25", FALLBACK_FX, "USD", 4);
    expect(f[0].total).toBe(100);
    expect(f[1].total).toBe(50);
  });
  it("groups spend", () => expect(spendBy([{ k: "a", v: 1 }, { k: "b", v: 5 }, { k: "a", v: 2 }], (x) => x.k, (x) => x.v)).toEqual([{ key: "b", total: 5 }, { key: "a", total: 3 }]));
});

describe("India GSTR-2B", () => {
  const books = [{ id: "1", inv: inv("s1") }, { id: "2", inv: inv("s2") }, { id: "4", inv: inv("s4") }];
  const portal = {
    data: {
      docdata: {
        b2b: [
          { ctin: inv("s1").supplier.taxId, trdnm: "KAVERI", inv: [{ inum: "KPI/26-27/0418", dt: "04-12-2026", val: 21280, txval: 19720, cgst: 1774.8, sgst: 1774.8 }] },
          { ctin: inv("s2").supplier.taxId, trdnm: "DECCAN", inv: [{ inum: "DSU/1187", dt: "09-12-2026", val: 1, txval: 1, igst: 100 }] },
          { ctin: "29AAAAA0000A1Z5", trdnm: "OTHER", inv: [{ inum: "X1", dt: "01-12-2026", val: 10, txval: 10, igst: 1 }] },
        ],
      },
    },
  };
  it("reads the portal file and matches invoices", () => {
    const rows = parseGstr2b(portal);
    expect(rows[0].date).toBe("2026-12-04");
    const m = matchGstr2b(books, rows);
    expect(m.map((x) => x.status)).toEqual(["matched", "amount-differs", "missing-in-2b", "only-in-2b"]);
    expect(() => parseGstr2b({})).toThrow(/GSTR-2B/);
  });
});

describe("exports", () => {
  const items = [{ inv: inv("s15"), due: "2027-01-02" }, { inv: inv("s1"), due: "2027-01-03" }];
  it("QuickBooks, Xero and Tally files", () => {
    const qb = quickBooksCsv(items);
    expect(qb.split("\n")[0]).toContain("Bill No");
    expect(qb).toContain("12/19/2026");
    expect(xeroCsv(items)).toContain("19/12/2026");
    const t = tallyXml(items, "Halden Kitchenware India Pvt Ltd");
    expect(t).toContain("<VOUCHERNUMBER>KPI/26-27/0418</VOUCHERNUMBER>");
    expect(t).toContain("<LEDGERNAME>CGST</LEDGERNAME>");
  });
  it("payment files: CSV for any bank, SEPA XML for euro IBAN payments", () => {
    const lines = [
      { id: "1", supplier: "Berliner Kartonagen GmbH", invoiceNumber: "BK-2026-0915", currency: "EUR", amount: 1106.7, account: "DE89370400440532013000", bankCode: "COBADEFFXXX" },
      { id: "2", supplier: "Kaveri", invoiceNumber: "K1", currency: "INR", amount: 21280, account: "50200041874410", bankCode: "HDFC0001234", discount: 425.6 },
    ];
    expect(paymentCsv(lines, "2026-12-28")).toContain("20854.40");
    const s = sepaXml(lines, { ...ENTITIES[1], iban: "DE02120300000000202051" }, "2026-12-28", "VOUCH-1");
    expect(s.count).toBe(1);
    expect(s.skipped).toBe(1);
    expect(s.xml).toContain("<CtrlSum>1106.70</CtrlSum>");
    expect(s.xml).toContain("<IBAN>DE89370400440532013000</IBAN>");
  });
});
