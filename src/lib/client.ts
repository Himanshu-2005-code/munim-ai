import type { AuditInput, BuyerProfile, Finding, Invoice, Report, TraceEvent, VendorMemory } from "../../lib/schema";
import { DEMO_MEMORY, PROFILE, SAMPLES } from "../../lib/samples";
import type { Decision } from "../components/Decide";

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

/* ---------- Saved settings and vendor memory ---------- */
const KEY = "munim.v1";
export interface Saved {
  profile: BuyerProfile;
  memory: VendorMemory[];
  demoMemory: boolean;
  decisions: Decision[];
  confirmedBanks: string[];
}
export function loadSaved(): Saved {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { decisions: [], confirmedBanks: [], ...(JSON.parse(raw) as Partial<Saved>) } as Saved;
  } catch {
    /* ignore */
  }
  return { profile: { ...PROFILE }, memory: structuredClone(DEMO_MEMORY), demoMemory: true, decisions: [], confirmedBanks: [] };
}
export function save(s: Saved) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* private mode */
  }
}

/**
 * Learn from a finished audit. Parakh never learns a new bank account by itself:
 * if the bank changed, the old one is kept until the user confirms the change.
 */
export function learn(memory: VendorMemory[], extracted: Record<string, Invoice>, findings: Finding[]): VendorMemory[] {
  const next = structuredClone(memory);
  for (const [label, inv] of Object.entries(extracted)) {
    const g = inv.supplier.taxId?.toUpperCase().replace(/\s/g, "");
    if (!g || g.length !== 15 || findings.some((f) => f.invoice === label && (f.code === "supplier-taxid" || f.code === "duplicate" || f.code === "not-tax-invoice"))) continue;
    const bankChanged = findings.some((f) => f.invoice === label && f.code === "bank-changed");
    const v = next.find((m) => m.taxId === g);
    if (v) {
      v.invoices += 1;
      v.totalBilled += inv.totals.grandTotal ?? 0;
      v.lastInvoiceNumber = inv.invoiceNumber;
      v.lastSeen = inv.invoiceDate ?? v.lastSeen;
      if (!bankChanged && inv.bankAccount) v.bankAccount = inv.bankAccount;
    } else {
      next.push({ taxId: g, name: inv.supplier.name ?? g, bankAccount: inv.bankAccount, invoices: 1, totalBilled: inv.totals.grandTotal ?? 0, lastInvoiceNumber: inv.invoiceNumber, lastSeen: inv.invoiceDate ?? undefined });
    }
  }
  return next;
}

/* ---------- Streaming client ---------- */
export async function streamAudit(docs: Doc[], profile: BuyerProfile, memory: VendorMemory[], onEvent: (e: TraceEvent) => void, signal?: AbortSignal) {
  const total = docs.reduce((a, d) => a + d.size, 0);
  if (total > MAX_BYTES) throw new Error("These files are too large together (limit 3.8 MB). Audit fewer at a time.");
  const res = await fetch("/api/audit", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ invoices: docs.map(({ id, name, data, mediaType, text }) => ({ id, name, data, mediaType, text })), profile, memory }),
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

let numberLocale = "en-IN";
/** Indian grouping (₹1,09,830) or international (₹109,830), from Settings. */
export const setNumberStyle = (s: "indian" | "international") => (numberLocale = s === "indian" ? "en-IN" : "en-US");
export const inr = (n: number | null | undefined) => (n == null ? "—" : `₹${n.toLocaleString(numberLocale, { maximumFractionDigits: 2 })}`);

export function reportMarkdown(report: Report, findings: Finding[], extracted: Record<string, Invoice>) {
  const lines = [`# Parakh audit — ${report.verdict.toUpperCase()}`, "", `**${report.headline}**`, "", report.summary, "", `Input tax credit at risk: **${inr(report.taxAtRisk)}**`, "", "## Invoices", ""];
  for (const p of report.perInvoice) {
    const inv = extracted[p.invoice];
    lines.push(`### ${p.invoice} — ${p.status.toUpperCase()}`, inv ? `${inv.supplier.name ?? "?"} · ${inv.invoiceNumber ?? "?"} · ${inv.invoiceDate ?? "?"} · ${inr(inv.totals.grandTotal)}` : "", p.reason, "");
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
