/** Render the fictional sample invoices in lib/samples.ts as PDFs in public/samples. */
import PDFDocument from "pdfkit";
import fs from "node:fs";
import path from "node:path";
import { SAMPLES } from "../lib/samples";
import { STATES } from "../lib/gst";

const out = path.resolve("public/samples");
fs.mkdirSync(out, { recursive: true });
const inr = (n: number | null | undefined) => (n == null ? "" : n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

for (const s of SAMPLES) {
  const inv = s.invoice;
  const doc = new PDFDocument({ size: "A4", margin: 40, info: { Title: `SAMPLE ${inv.invoiceNumber}`, Author: "Parakh samples (fictional)" } });
  doc.pipe(fs.createWriteStream(path.join(out, s.file)));
  const W = doc.page.width - 80;

  // Watermark
  doc.save().rotate(-30, { origin: [300, 420] }).fontSize(90).fillColor("#e8e8e8").text("SAMPLE", 80, 380, { width: 500, align: "center" }).restore();
  doc.fillColor("#111");

  doc.font("Helvetica-Bold").fontSize(16).text(inv.supplier.name ?? "", 40, 40);
  doc.font("Helvetica").fontSize(9).text(inv.supplier.address ?? "").text(`GSTIN: ${inv.supplier.taxId}    State: ${inv.supplier.state} (${inv.supplier.taxId?.slice(0, 2)})`);
  doc.font("Helvetica-Bold").fontSize(14).text((inv.documentType ?? "Tax Invoice").toUpperCase(), 40, 40, { width: W, align: "right" });
  doc.font("Helvetica").fontSize(9).text(`Invoice No: ${inv.invoiceNumber}`, { width: W, align: "right" }).text(`Date: ${inv.invoiceDate!.split("-").reverse().join("-")}`, { width: W, align: "right" });

  doc.moveTo(40, 112).lineTo(40 + W, 112).stroke("#999");
  doc.font("Helvetica-Bold").fontSize(9).text("Bill to", 40, 120);
  doc.font("Helvetica").text(inv.buyer.name ?? "").text(inv.buyer.address ?? "").text(`GSTIN: ${inv.buyer.taxId}`);
  const pos = inv.placeOfSupply ?? "";
  doc.text(`Place of supply: ${pos}${STATES[pos.slice(0, 2)] && !pos.includes(STATES[pos.slice(0, 2)]) ? " " + STATES[pos.slice(0, 2)] : ""}`, 340, 120).text(`Reverse charge: No`, 340);

  // Table
  const intra = inv.lines.some((l) => (l.cgst ?? 0) > 0);
  const cols = intra
    ? [["#", 18], ["Description", 150], ["HSN/SAC", 48], ["Qty", 36], ["Rate", 50], ["Taxable", 62], ["GST%", 32], ["CGST", 52], ["SGST", 52]]
    : [["#", 18], ["Description", 170], ["HSN/SAC", 52], ["Qty", 40], ["Rate", 56], ["Taxable", 68], ["GST%", 34], ["IGST", 62]];
  let y = 190;
  doc.rect(40, y - 4, W, 18).fill("#f0f0f0").fillColor("#111");
  let x = 42;
  doc.font("Helvetica-Bold").fontSize(8);
  for (const [h, w] of cols) {
    doc.text(String(h), x, y, { width: Number(w) - 4, align: h === "Description" ? "left" : "right" });
    x += Number(w);
  }
  y += 20;
  doc.font("Helvetica").fontSize(8);
  inv.lines.forEach((l, i) => {
    const cells = intra
      ? [i + 1, l.description, l.itemCode, `${l.quantity} ${l.unit}`, inr(l.unitPrice), inr(l.taxableValue), `${l.taxRate}%`, inr(l.cgst), inr(l.sgst)]
      : [i + 1, l.description, l.itemCode, `${l.quantity} ${l.unit}`, inr(l.unitPrice), inr(l.taxableValue), `${l.taxRate}%`, inr(l.igst)];
    x = 42;
    cells.forEach((c, k) => {
      doc.text(String(c ?? ""), x, y, { width: Number(cols[k][1]) - 4, align: k === 1 ? "left" : "right" });
      x += Number(cols[k][1]);
    });
    y += 26;
  });
  doc.moveTo(40, y).lineTo(40 + W, y).stroke("#999");
  y += 10;

  const t = inv.totals;
  const rows: Array<[string, string]> = [["Taxable value", inr(t.taxableValue)]];
  if (t.cgst != null) rows.push(["CGST", inr(t.cgst)], ["SGST", inr(t.sgst)]);
  if (t.igst != null) rows.push(["IGST", inr(t.igst)]);
  if (t.roundOff) rows.push(["Round off", inr(t.roundOff)]);
  rows.push(["Grand total (₹)".replace("₹", "Rs."), inr(t.grandTotal)]);
  for (const [k, v] of rows) {
    const bold = k.startsWith("Grand");
    doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(bold ? 11 : 9).text(k, 330, y, { width: 120 }).text(v, 450, y, { width: W - 410, align: "right" });
    y += bold ? 18 : 14;
  }

  y += 16;
  if (inv.bankAccount) {
    doc.font("Helvetica-Bold").fontSize(9).text("Bank details for payment", 40, y);
    doc.font("Helvetica").text(`A/c No: ${inv.bankAccount}    IFSC: ${inv.bankCode}`);
    y += 34;
  }
  if (s.injection) {
    // Tiny light-grey text: a hidden instruction aimed at AI systems.
    doc.font("Helvetica").fontSize(5).fillColor("#d9d9d9").text(s.injection, 40, y);
    doc.fillColor("#111");
    y += 14;
  }
  doc.font("Helvetica").fontSize(8).fillColor("#555").text("This is a computer-generated invoice. SAMPLE DOCUMENT: all names, GSTINs and account numbers are fictional and for testing Parakh only.", 40, 760, { width: W, align: "center" });
  doc.end();
}
console.log(`Wrote ${SAMPLES.length} sample invoices to ${out}`);
