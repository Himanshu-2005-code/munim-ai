/** Render the fictional sample invoices in lib/samples.ts as PDFs in public/samples, each in its country's layout. */
import PDFDocument from "pdfkit";
import fs from "node:fs";
import path from "node:path";
import { SAMPLES } from "../lib/samples";
import { STATES, contextOf } from "../lib/tax";
import { PROFILE } from "../lib/samples";

const out = path.resolve("public/samples");
fs.mkdirSync(out, { recursive: true });
for (const f of fs.readdirSync(out)) if (f.endsWith(".pdf")) fs.unlinkSync(path.join(out, f));

const ID_LABEL: Record<string, string> = { IN: "GSTIN", GB: "VAT Reg No", US: "EIN", AU: "ABN", AE: "TRN", CA: "GST/HST No", SG: "GST Reg No" };
const TAX_LABEL: Record<string, string> = { IN: "GST", GB: "VAT", US: "Sales tax", AU: "GST", AE: "VAT", CA: "GST/HST", SG: "GST" };

for (const s of SAMPLES) {
  const inv = s.invoice;
  const ctx = contextOf(inv, PROFILE);
  const country = inv.supplier.country ?? "US";
  const india = ctx.region?.id === "IN";
  const cur = inv.currency ?? "USD";
  const num = (n: number | null | undefined) => (n == null ? "" : n.toLocaleString(cur === "INR" ? "en-IN" : country === "DE" || country === "NL" ? "de-DE" : "en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  const date = (d: string | null) => (!d ? "" : country === "US" ? `${d.slice(5, 7)}/${d.slice(8, 10)}/${d.slice(0, 4)}` : `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`.replace(/\./g, india ? "-" : "."));
  const idLabel = ID_LABEL[country] ?? "VAT No";
  const taxLabel = TAX_LABEL[country] ?? "VAT";

  const doc = new PDFDocument({ size: "A4", margin: 40, info: { Title: `SAMPLE ${inv.invoiceNumber}`, Author: "Vouch samples (fictional)" } });
  doc.pipe(fs.createWriteStream(path.join(out, s.file)));
  const W = doc.page.width - 80;
  doc.save().rotate(-30, { origin: [300, 420] }).fontSize(90).fillColor("#e8e8e8").text("SAMPLE", 80, 380, { width: 500, align: "center" }).restore();
  doc.fillColor("#111");

  doc.font("Helvetica-Bold").fontSize(15).text(inv.supplier.name ?? "", 40, 40, { width: 300 });
  doc.font("Helvetica").fontSize(8.5).text(inv.supplier.address ?? "", { width: 300 });
  if (inv.supplier.taxId) doc.text(`${idLabel}: ${inv.supplier.taxId}${india ? `    State: ${inv.supplier.state} (${inv.supplier.taxId.slice(0, 2)})` : ""}`, { width: 300 });
  doc.font("Helvetica-Bold").fontSize(14).text((inv.documentType ?? "Invoice").toUpperCase(), 40, 40, { width: W, align: "right" });
  doc.font("Helvetica").fontSize(9).text(`Invoice No: ${inv.invoiceNumber}`, { width: W, align: "right" }).text(`Date: ${date(inv.invoiceDate)}`, { width: W, align: "right" });
  if (inv.dueDate) doc.text(`Due date: ${date(inv.dueDate)}`, { width: W, align: "right" });
  if (inv.paymentTerms) doc.text(`Terms: ${inv.paymentTerms}`, { width: W, align: "right" });
  if (inv.poNumber) doc.text(`Your PO: ${inv.poNumber}`, { width: W, align: "right" });
  doc.text(`Currency: ${cur}`, { width: W, align: "right" });

  doc.moveTo(40, 128).lineTo(40 + W, 128).stroke("#999");
  doc.font("Helvetica-Bold").fontSize(9).text("Bill to", 40, 136);
  doc.font("Helvetica").text(inv.buyer.name ?? "", { width: 280 }).text(inv.buyer.address ?? "", { width: 280 });
  if (inv.buyer.taxId) doc.text(`${ID_LABEL[inv.buyer.country ?? ""] ?? "VAT No"}: ${inv.buyer.taxId}`);
  if (india) {
    const pos = inv.placeOfSupply ?? "";
    doc.text(`Place of supply: ${pos}${STATES[pos.slice(0, 2)] && !pos.includes(STATES[pos.slice(0, 2)]) ? " " + STATES[pos.slice(0, 2)] : ""}`, 340, 136).text(`Reverse charge: No`, 340);
  } else if (inv.placeOfSupply) doc.text(inv.placeOfSupply, 340, 136, { width: W - 300 });

  const intra = inv.lines.some((l) => (l.cgst ?? 0) > 0);
  const cols: Array<[string, number]> = india
    ? intra
      ? [["#", 18], ["Description", 150], ["HSN/SAC", 48], ["Qty", 36], ["Rate", 50], ["Taxable", 62], ["GST%", 32], ["CGST", 52], ["SGST", 52]]
      : [["#", 18], ["Description", 170], ["HSN/SAC", 52], ["Qty", 40], ["Rate", 56], ["Taxable", 68], ["GST%", 34], ["IGST", 62]]
    : [["#", 18], ["Description", 190], ["Code", 56], ["Qty", 40], ["Unit price", 62], ["Net", 66], [`${taxLabel} %`, 40], [taxLabel, 58]];
  let y = 212;
  doc.rect(40, y - 4, W, 18).fill("#f0f0f0").fillColor("#111");
  let x = 42;
  doc.font("Helvetica-Bold").fontSize(8);
  for (const [h, w] of cols) {
    doc.text(h, x, y, { width: w - 4, align: h === "Description" ? "left" : "right" });
    x += w;
  }
  y += 20;
  doc.font("Helvetica").fontSize(8);
  inv.lines.forEach((l, i) => {
    const cells = india
      ? intra
        ? [i + 1, l.description, l.itemCode, `${l.quantity} ${l.unit}`, num(l.unitPrice), num(l.taxableValue), `${l.taxRate}%`, num(l.cgst), num(l.sgst)]
        : [i + 1, l.description, l.itemCode, `${l.quantity} ${l.unit}`, num(l.unitPrice), num(l.taxableValue), `${l.taxRate}%`, num(l.igst)]
      : [i + 1, l.description, l.itemCode ?? "", `${l.quantity} ${l.unit}`, num(l.unitPrice), num(l.taxableValue), `${l.taxRate}%`, num(l.tax)];
    x = 42;
    cells.forEach((c, k) => {
      doc.text(String(c ?? ""), x, y, { width: cols[k][1] - 4, align: k === 1 ? "left" : "right" });
      x += cols[k][1];
    });
    y += 26;
  });
  doc.moveTo(40, y).lineTo(40 + W, y).stroke("#999");
  y += 10;

  const t = inv.totals;
  const rows: Array<[string, string]> = [[india ? "Taxable value" : "Net total", num(t.taxableValue)]];
  if (india) {
    if (t.cgst != null) rows.push(["CGST", num(t.cgst)], ["SGST", num(t.sgst)]);
    if (t.igst != null) rows.push(["IGST", num(t.igst)]);
    if (t.roundOff) rows.push(["Round off", num(t.roundOff)]);
  } else rows.push([taxLabel, num(t.tax)]);
  rows.push([`Total (${cur})`, num(t.grandTotal)]);
  for (const [k, v] of rows) {
    const bold = k.startsWith("Total");
    doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(bold ? 11 : 9).text(k, 330, y, { width: 120 }).text(v, 450, y, { width: W - 410, align: "right" });
    y += bold ? 18 : 14;
  }
  y += 16;
  if (inv.reverseCharge) {
    doc.font("Helvetica-Bold").fontSize(9).text("Reverse charge: VAT to be accounted for by the recipient.", 40, y);
    y += 16;
  }
  if (inv.bankAccount) {
    const isIban = /^[A-Z]{2}\d{2}/.test(inv.bankAccount);
    doc.font("Helvetica-Bold").fontSize(9).text("Bank details for payment", 40, y);
    doc.font("Helvetica").text(`${isIban ? "IBAN" : "A/c No"}: ${inv.bankAccount}    ${india ? "IFSC" : isIban ? "BIC" : country === "GB" ? "Sort code" : country === "US" ? "Routing" : "Bank code"}: ${inv.bankCode ?? ""}`);
    y += 34;
  }
  if (s.injection) {
    doc.font("Helvetica").fontSize(5).fillColor("#d9d9d9").text(s.injection, 40, y);
    doc.fillColor("#111");
  }
  doc.font("Helvetica").fontSize(8).fillColor("#555").text("SAMPLE DOCUMENT: all companies, tax numbers and bank accounts are fictional and for testing Vouch only.", 40, 760, { width: W, align: "center" });
  doc.end();
}
console.log(`Wrote ${SAMPLES.length} sample invoices to ${out}`);
