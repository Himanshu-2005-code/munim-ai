import type { AuditInput, BuyerProfile, Finding, GoodsReceipt, Invoice, PurchaseOrder, Report, TraceEvent, VendorMemory } from "../../lib/schema";
import { SAMPLES } from "../../lib/samples";
import { clean, validateTaxId } from "../../lib/tax";

export const MAX_BYTES = 3_800_000; // Vercel request bodies are capped at 4.5 MB

export interface Doc extends AuditInput {
  size: number;
  sample?: boolean;
}

function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Photos are shrunk to 1600 px JPEG so a phone picture fits the request limit. */
async function shrinkImage(file: File): Promise<{ data: string; size: number }> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * scale);
  c.height = Math.round(bmp.height * scale);
  c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
  const url = c.toDataURL("image/jpeg", 0.85);
  const data = url.slice(url.indexOf(",") + 1);
  return { data, size: Math.round((data.length * 3) / 4) };
}

let n = 0;
export async function fileToDoc(file: File): Promise<Doc> {
  const id = `u${Date.now()}-${n++}`;
  if (file.type === "application/pdf") {
    if (file.size > MAX_BYTES) throw new Error(`${file.name} is larger than 3.8 MB.`);
    return { id, name: file.name, mediaType: "application/pdf", data: toBase64(await file.arrayBuffer()), size: file.size };
  }
  if (file.type.startsWith("image/")) {
    const { data, size } = await shrinkImage(file);
    return { id, name: file.name, mediaType: "image/jpeg", data, size };
  }
  if (file.type.startsWith("text/") || /\.(txt|csv)$/i.test(file.name)) {
    const text = (await file.text()).slice(0, 20000);
    return { id, name: file.name, text, size: text.length };
  }
  throw new Error(`${file.name}: only PDF, photos (JPG/PNG/WebP) or text are supported.`);
}

export async function loadSamples(ids = SAMPLES.map((s) => s.id)): Promise<Doc[]> {
  return Promise.all(
    SAMPLES.filter((s) => ids.includes(s.id)).map(async (s) => {
      const buf = await (await fetch(`/samples/${s.file}`)).arrayBuffer();
      return { id: s.id, name: s.file, mediaType: "application/pdf", data: toBase64(buf), size: buf.byteLength, sample: true };
    }),
  );
}

/**
 * Learn from a finished audit. Vouch never learns a new bank account by itself:
 * if the bank changed, the old one is kept until the user confirms the change.
 */
export function learn(memory: VendorMemory[], extracted: Record<string, Invoice>, findings: Finding[]): VendorMemory[] {
  const next = structuredClone(memory);
  for (const [label, inv] of Object.entries(extracted)) {
    const g = clean(inv.supplier.taxId);
    if (!g || !validateTaxId(g, inv.supplier.country).valid || findings.some((f) => f.invoice === label && (f.code === "supplier-taxid" || f.code === "duplicate" || f.code === "not-tax-invoice"))) continue;
    const bankChanged = findings.some((f) => f.invoice === label && f.code === "bank-changed");
    const v = next.find((m) => m.taxId === g);
    if (v) {
      v.invoices += 1;
      v.totalBilled += inv.totals.grandTotal ?? 0;
      v.lastInvoiceNumber = inv.invoiceNumber;
      v.lastSeen = inv.invoiceDate ?? v.lastSeen;
      if (!bankChanged && inv.bankAccount) v.bankAccount = inv.bankAccount;
    } else {
      next.push({ taxId: g, name: inv.supplier.name ?? g, bankAccount: inv.bankAccount, invoices: 1, totalBilled: inv.totals.grandTotal ?? 0, currency: inv.currency ?? undefined, lastInvoiceNumber: inv.invoiceNumber, lastSeen: inv.invoiceDate ?? undefined });
    }
  }
  return next;
}

/* ---------- Streaming client ---------- */
export interface AuditRequest {
  docs: Doc[];
  profile: BuyerProfile;
  memory: VendorMemory[];
  purchaseOrders: PurchaseOrder[];
  receipts: GoodsReceipt[];
}
export async function streamAudit({ docs, profile, memory, purchaseOrders, receipts }: AuditRequest, onEvent: (e: TraceEvent) => void, signal?: AbortSignal) {
  const total = docs.reduce((a, d) => a + d.size, 0);
  if (total > MAX_BYTES) throw new Error("These files are too large together (limit 3.8 MB). Audit fewer at a time.");
  const res = await fetch("/api/audit", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ invoices: docs.map(({ id, name, data, mediaType, text }) => ({ id, name, data, mediaType, text })), profile, memory, purchaseOrders, receipts, today: localToday() }),
    signal,
  });
  if (!res.ok || !res.body) {
    let msg = `The server answered ${res.status}.`;
    try {
      msg = ((await res.json()) as { error?: string }).error ?? msg;
    } catch {
      /* not json */
    }
    throw new Error(msg);
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (line) onEvent(JSON.parse(line) as TraceEvent);
    }
  }
  if (buf.trim()) onEvent(JSON.parse(buf) as TraceEvent);
}

/** Today's date where the user is, as YYYY-MM-DD. */
export const localToday = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

let localStyle = true;
/** "local": each currency in its own style (₹1,09,830); "international": one style for all (₹109,830). */
export const setNumberStyle = (s: "local" | "international") => (localStyle = s === "local");
const fmtCache = new Map<string, Intl.NumberFormat>();
/** Format an amount in any currency. */
export function money(n: number | null | undefined, currency = "USD", opts: { compact?: boolean } = {}) {
  if (n == null || Number.isNaN(n)) return "—";
  const cur = /^[A-Z]{3}$/.test(currency) ? currency : "USD";
  const locale = localStyle && cur === "INR" ? "en-IN" : "en-US";
  const key = `${locale}|${cur}|${opts.compact ? 1 : 0}`;
  let f = fmtCache.get(key);
  if (!f) {
    try {
      f = new Intl.NumberFormat(locale, { style: "currency", currency: cur, maximumFractionDigits: opts.compact ? 1 : 2, minimumFractionDigits: 0, notation: opts.compact ? "compact" : "standard" });
    } catch {
      f = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
    }
    fmtCache.set(key, f);
  }
  return f.format(n);
}

/** Emoji flag for a 2-letter country code. */
export const flag = (cc?: string | null) => (cc && /^[A-Za-z]{2}$/.test(cc) ? String.fromCodePoint(...[...cc.toUpperCase()].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65)) : "🏳️");
export const COUNTRY_NAMES: Record<string, string> = { IN: "India", DE: "Germany", GB: "United Kingdom", US: "United States", CA: "Canada", AU: "Australia", SG: "Singapore", AE: "UAE", NL: "Netherlands", FR: "France", IT: "Italy", ES: "Spain", BE: "Belgium", AT: "Austria", IE: "Ireland", PL: "Poland", PT: "Portugal", SE: "Sweden", DK: "Denmark", FI: "Finland", GR: "Greece", CZ: "Czechia", HU: "Hungary", RO: "Romania", LU: "Luxembourg" };

/** Minimal CSV reader (quoted fields, commas, newlines). First row is the header. */
export function parseCsv(text: string): Array<Record<string, string>> {
  const rows: string[][] = [];
  let row: string[] = [],
    cell = "",
    q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      if (row.some((x) => x.trim())) rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim())) rows.push(row);
  const head = (rows.shift() ?? []).map((h) => h.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_"));
  return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? "").trim()])));
}

export function reportMarkdown(report: Report, findings: Finding[], extracted: Record<string, Invoice>) {
  const lines = [`# Vouch audit — ${report.verdict.toUpperCase()}`, "", `**${report.headline}**`, "", report.summary, "", `Tax at risk: **${money(report.taxAtRisk, report.currency ?? "USD")}**`, "", "## Invoices", ""];
  for (const p of report.perInvoice) {
    const inv = extracted[p.invoice];
    lines.push(`### ${p.invoice} — ${p.status.toUpperCase()}`, inv ? `${inv.supplier.name ?? "?"} · ${inv.invoiceNumber ?? "?"} · ${inv.invoiceDate ?? "?"} · ${money(inv.totals.grandTotal, inv.currency ?? "USD")}` : "", p.reason, "");
    for (const f of findings.filter((x) => x.invoice === p.invoice)) lines.push(`- **${f.severity}** (${f.source === "rule" ? "verified by rule" : "AI judgement"}): ${f.title}. ${f.detail}${f.ref ? ` _(${f.ref})_` : ""}`);
    lines.push("");
  }
  lines.push("## Next steps", "", ...report.actions.map((a) => `1. ${a}`), "", `_${report.usage.calls} model calls, ${report.usage.inputTokens + report.usage.outputTokens} tokens, about $${report.usage.costUsd.toFixed(4)}._`);
  return lines.join("\n");
}

/** Save text as a file. The link is attached to the page so mobile browsers start the download too. */
export function saveFile(name: string, text: string, type: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 2000);
}
