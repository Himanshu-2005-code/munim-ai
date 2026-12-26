/*
  Audit trail PDF: everything an auditor or tax inspector asks for, in one file.
  Each invoice with its checks (labelled rule or AI), and each decision with who
  decided, when and why. Decisions are chained with SHA-256, so changing or removing
  any line later changes every fingerprint after it.
*/
import type { State } from "../store";
import { latestRecords, recordInfo } from "../store";
import { decisionKey } from "../components/Decide";

const STATUS = { pass: "CLEAR", review: "REVIEW", hold: "HOLD" } as const;
const DECISION = { pay: "Approved to pay", query: "Queried with supplier", hold: "Kept on hold" } as const;

// Built-in PDF fonts have no ₹ sign, so amounts use currency codes.
function amt(n: number, c: string): string {
  const s = new Intl.NumberFormat(c === "INR" ? "en-IN" : "en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
  return `${c} ${s}`;
}
const plain = (s: string) => s.replace(/[^\x20-\x7E\u00A0-\u00FF]/g, (ch) => ({ "₹": "INR ", "€": "EUR ", "–": "-", "—": "-", "‘": "'", "’": "'", "“": '"', "”": '"', "…": "...", "×": "x", "→": "->", "≥": ">=", "≤": "<=" })[ch] ?? "?");

async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export interface ChainEntry {
  at: string;
  invoice: string;
  decision: string;
  reason: string;
  hash: string;
}
/** Fingerprint each decision with the one before it. */
export async function decisionChain(s: State): Promise<ChainEntry[]> {
  let prev = "vouch-trail-v1";
  const out: ChainEntry[] = [];
  for (const d of [...s.decisions].sort((a, b) => a.at.localeCompare(b.at))) {
    const entry = { at: d.at, invoice: `${d.supplier} ${d.number}`, decision: DECISION[d.decision], reason: d.reason ?? "" };
    prev = await sha256(prev + JSON.stringify({ ...entry, amount: d.amount, currency: d.currency, auditStatus: d.auditStatus }));
    out.push({ ...entry, hash: prev });
  }
  return out;
}

export async function auditTrailPdf(s: State): Promise<Blob> {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 48;
  let y = M;
  const need = (h: number) => {
    if (y + h > H - M) {
      doc.addPage();
      y = M;
    }
  };
  const text = (t: string, size = 10, style: "normal" | "bold" = "normal", color = 30, indent = 0) => {
    doc.setFont("helvetica", style).setFontSize(size).setTextColor(color);
    const lines = doc.splitTextToSize(plain(t), W - 2 * M - indent) as string[];
    for (const l of lines) {
      need(size * 1.35);
      doc.text(l, M + indent, y);
      y += size * 1.35;
    }
  };
  const rule = () => {
    need(10);
    doc.setDrawColor(210).line(M, y, W - M, y);
    y += 10;
  };

  const recs = latestRecords(s.invoices).sort((a, b) => (a.invoice.supplier.name ?? "").localeCompare(b.invoice.supplier.name ?? ""));
  const chain = await decisionChain(s);
  const now = new Date();
  const counts = { pass: 0, review: 0, hold: 0 };
  recs.forEach((r) => counts[r.status]++);

  text("Vouch audit trail", 20, "bold", 20);
  text(`${s.profile.name ?? "Your business"} · generated ${now.toISOString().replace("T", " ").slice(0, 16)} UTC`, 10, "normal", 90);
  y += 6;
  text(`${s.audits.length} audit run${s.audits.length === 1 ? "" : "s"} · ${recs.length} invoices · ${counts.pass} clear, ${counts.review} review, ${counts.hold} hold · ${chain.length} decisions`, 10);
  text("Rule findings were proven by code against the tax rules and purchase orders. AI findings are judgements by an AI agent and are labelled so. The verdict for each invoice is computed by code from its findings.", 9, "normal", 90);
  rule();

  text("Audit runs", 13, "bold");
  for (const a of s.audits) text(`${a.at.slice(0, 16).replace("T", " ")}  ${a.id}  ${a.invoiceIds.length} invoices  verdict ${a.report.verdict.toUpperCase()}  model ${a.model || "rules only"}  ${(a.durationMs / 1000).toFixed(1)} s`, 9, "normal", 40, 8);
  if (!s.audits.length) text("No audits yet.", 9, "normal", 90, 8);
  rule();

  text("Invoices", 13, "bold");
  for (const r of recs) {
    const i = recordInfo(r, s);
    need(40);
    y += 4;
    text(`${r.invoice.supplier.name ?? "Unknown supplier"} · ${r.invoice.invoiceNumber ?? r.label} · ${r.invoice.invoiceDate ?? "no date"}`, 11, "bold");
    text(`${STATUS[r.status]} · total ${amt(i.total, i.currency)} · tax ${amt(i.tax, i.currency)} · tax number ${r.invoice.supplier.taxId ?? "none"} · audit ${r.auditId}${s.paid[r.id] ? ` · paid in run ${s.paid[r.id]}` : ""}`, 9, "normal", 60);
    if (r.reason) text(`Reason: ${r.reason}`, 9, "normal", 60);
    for (const f of r.findings.filter((x) => x.severity !== "info")) text(`[${f.source === "rule" ? "Rule" : "AI judgement"}] ${f.severity === "error" ? "Error" : "Warning"}: ${f.title}. ${f.detail}${f.ref ? ` (${f.ref})` : ""}`, 9, "normal", 30, 10);
    const d = s.decisions.filter((x) => x.key === r.id || x.key === decisionKey(r.label, r.invoice));
    for (const x of d) text(`Decision ${x.at.slice(0, 16).replace("T", " ")}: ${DECISION[x.decision]}${x.reason ? `. Reason: ${x.reason}` : ""}`, 9, "bold", 30, 10);
  }
  if (!recs.length) text("No invoices audited yet.", 9, "normal", 90, 8);
  rule();

  text("Decision log (SHA-256 chained)", 13, "bold");
  text("Each fingerprint covers the decision and the fingerprint before it. Recomputing the chain from the decision log export gives the same values only if nothing was changed.", 9, "normal", 90);
  for (const c of chain) text(`${c.at.slice(0, 16).replace("T", " ")}  ${c.invoice}  ${c.decision}${c.reason ? ` (${c.reason})` : ""}  #${c.hash.slice(0, 16)}`, 9, "normal", 30, 8);
  if (!chain.length) text("No decisions yet.", 9, "normal", 90, 8);
  else text(`Final fingerprint: ${chain.at(-1)!.hash}`, 9, "bold", 30);

  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p).setFont("helvetica", "normal").setFontSize(8).setTextColor(130);
    doc.text(`Vouch audit trail · page ${p} of ${pages}`, M, H - 24);
  }
  return doc.output("blob");
}
