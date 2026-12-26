import { describe, expect, it } from "vitest";
import { parseEml } from "./eml.js";
import { supplierRisk } from "./risk.js";
import { planQuestion, runQuery, type AskRow } from "./ask.js";

const pdf = Buffer.from("%PDF-1.4\n% test invoice\n").toString("base64");
const EML = [
  "From: \"Kaveri Packaging\" <accounts@kaveri-packaging.in>",
  "Reply-To: kaveri.accounts@gmail.com",
  "Subject: =?UTF-8?B?SW52b2ljZSBLUC0xMDQ=?=",
  "Date: Thu, 24 Dec 2026 10:00:00 +0530",
  "MIME-Version: 1.0",
  'Content-Type: multipart/mixed; boundary="XYZ"',
  "",
  "--XYZ",
  "Content-Type: text/plain; charset=utf-8",
  "Content-Transfer-Encoding: quoted-printable",
  "",
  "Hello, please note our bank details have changed. Kindly pay the attached invoice urgently =",
  "to the new account today.",
  "--XYZ",
  'Content-Type: application/octet-stream; name="KP-104.pdf"',
  "Content-Transfer-Encoding: base64",
  'Content-Disposition: attachment; filename="KP-104.pdf"',
  "",
  pdf,
  "--XYZ--",
].join("\r\n");

describe("e-mail import", () => {
  const e = parseEml(EML, ["kaveripackaging.in"]);
  it("reads headers, body and the PDF attachment", () => {
    expect(e.subject).toBe("Invoice KP-104");
    expect(e.fromAddress).toBe("accounts@kaveri-packaging.in");
    expect(e.body).toContain("urgently to the new account");
    expect(e.attachments).toHaveLength(1);
    expect(e.attachments[0].name).toBe("KP-104.pdf");
    expect(e.attachments[0].type).toBe("application/pdf");
    expect(new TextDecoder().decode(e.attachments[0].bytes)).toMatch(/^%PDF/);
  });
  it("flags reply-elsewhere, bank change, pressure and a look-alike domain", () => {
    expect(e.warnings.map((w) => w.code).sort()).toEqual(["bank-change", "lookalike-domain", "reply-elsewhere", "urgent-pay"]);
  });
  it("a plain invoice e-mail has no warnings", () => {
    const ok = parseEml("From: billing@acme.com\r\nSubject: Invoice 55\r\n\r\nPlease find invoice 55 attached. Thanks.", ["acme.com"]);
    expect(ok.warnings).toEqual([]);
  });
});

describe("supplier risk", () => {
  const inv = (o: Partial<Parameters<typeof supplierRisk>[0]["invoices"][0]> = {}) => ({ number: "A1", date: "2026-12-01", total: 1000, status: "pass" as const, bankAccount: "1111", poNumber: "PO1", codes: [], ...o });
  it("is low for a steady, clean supplier", () => {
    const r = supplierRisk({ taxIdValid: true, trustedBank: "1111", confirmedBanks: [], invoices: [inv(), inv({ number: "A2" })], pastInvoices: 5, pastAverage: 1000 });
    expect(r.level).toBe("low");
    expect(r.score).toBe(0);
  });
  it("is high for a changed bank account plus a duplicate bill", () => {
    const r = supplierRisk({ taxIdValid: true, trustedBank: "1111", confirmedBanks: [], invoices: [inv(), inv({ bankAccount: "9999", status: "hold" })], pastInvoices: 3 });
    expect(r.level).toBe("high");
    expect(r.factors.map((f) => f.id)).toEqual(expect.arrayContaining(["bank-change", "duplicate", "held"]));
  });
  it("stops counting a bank change once you confirmed it", () => {
    const r = supplierRisk({ taxIdValid: true, trustedBank: "1111", confirmedBanks: ["9999"], invoices: [inv({ bankAccount: "9999" })], pastInvoices: 3 });
    expect(r.factors.find((f) => f.id === "bank-change")).toBeUndefined();
  });
});

describe("ask your invoices", () => {
  const today = "2026-12-26";
  const rows: AskRow[] = [
    { id: "1", supplier: "Kaveri Packaging", country: "IN", number: "KP-1", date: "2026-12-01", due: "2026-12-31", total: 118000, tax: 18000, currency: "INR", status: "hold", paid: false, findings: ["Bank account changed"] },
    { id: "2", supplier: "Rhein Logistik GmbH", country: "DE", number: "R-9", date: "2026-12-10", due: "2027-01-09", total: 1190, tax: 190, currency: "EUR", status: "pass", paid: false, findings: [] },
    { id: "3", supplier: "Kaveri Packaging", country: "IN", number: "KP-2", date: "2026-11-02", due: "2026-12-02", total: 59000, tax: 9000, currency: "INR", status: "review", paid: false, findings: ["Wrong tax rate"] },
  ];
  const sup = [...new Set(rows.map((r) => r.supplier))];
  const ask = (q: string) => runQuery(planQuestion(q, sup, today), rows, today);
  it("sums a supplier's bills", () => expect(ask("How much did Kaveri bill us?").answer).toMatch(/₹1,77,000|INR\s?177,000\.00|₹177,000/));
  it("finds tax at risk on held invoices only", () => {
    const a = ask("How much tax is at risk?");
    expect(a.ids).toEqual(["1"]);
    expect(a.answer).toContain("18,000");
  });
  it("lists overdue invoices", () => expect(ask("Which invoices are overdue?").ids).toEqual(["3"]));
  it("what's due this week", () => expect(ask("What do I need to pay this week?").ids).toEqual(["1"]));
  it("counts invoices in a country", () => expect(ask("How many invoices from Germany?").answer).toBe("1 invoice."));
  it("largest invoice", () => expect(ask("What's our biggest invoice?").ids).toEqual(["1"]));
  it("finds invoices with a bank finding", () => expect(ask("show invoices with a bank problem").ids).toEqual(["1"]));
});
