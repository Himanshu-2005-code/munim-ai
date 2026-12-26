/*
  App state, shared by every page. Saved parts (settings, companies, supplier memory, decisions,
  past audits, purchase orders, payments) live in localStorage; the current run lives in memory.
*/
import { useSyncExternalStore } from "react";
import type { BuyerProfile, Entity, Finding, FxTable, GoodsReceipt, Invoice, PurchaseOrder, Report, TraceEvent, VendorMemory } from "../lib/schema";
import { DEMO_MEMORY, DEMO_POS, DEMO_RECEIPTS, PROFILE, SAMPLES } from "../lib/samples";
import { FALLBACK_FX } from "../lib/fx";
import { contextOf, entitiesOf, toHome } from "../lib/tax";
import { dueDateOf, type Gstr2bRow } from "../lib/finance";
import { spokenToText, type Action } from "../lib/assist-shared";
import { sameName } from "../lib/hindi";
import { parseEml, type EmlWarning } from "../lib/eml";
import { fileToDoc, learn, loadSamples, money, setNumberStyle, streamAudit, type Doc } from "./lib/client";
import type { Decision, DecisionKind } from "./components/Decide";

export type Status = "pass" | "review" | "hold";
export interface InvoiceRecord {
  id: string; // auditId:label
  auditId: string;
  label: string;
  at: string;
  invoice: Invoice;
  findings: Finding[];
  status: Status;
  reason: string;
  confidence: number;
  pdfUrl?: string; // samples have a permanent URL
  source: "sample" | "upload" | "voice";
}
export interface AuditRecord {
  id: string;
  at: string;
  report: Report;
  invoiceIds: string[];
  model: string;
  durationMs: number;
}
export interface Toast {
  id: number;
  text: string;
  tone: "ok" | "warn" | "info";
}
export interface Activity {
  id: number;
  at: string;
  text: string;
  to?: string;
}
export interface PaymentRun {
  id: string;
  at: string;
  date: string;
  ids: string[];
  /** Totals per currency, after discounts */
  totals: Record<string, number>;
  discounts: Record<string, number>;
  status: "exported" | "paid";
}
export interface VatCheck {
  valid: boolean | null;
  name?: string | null;
  source: string;
  at: string;
  note?: string;
}

/** How the app looks and behaves on this device. Not sent to the server. */
export interface Prefs {
  theme: "light" | "dark" | "system";
  textSize: "normal" | "large";
  density: "comfortable" | "compact";
  numbers: "local" | "international";
  motion: "full" | "reduced" | "off";
  intro: boolean;
  voiceLang: "en-US" | "en-GB" | "en-IN" | "hi-IN" | "es-ES" | "de-DE" | "fr-FR";
  speakReplies: boolean;
  signName: string;
  signPhone: string;
  reviewNeedsReason: boolean;
}
export const DEFAULT_PREFS: Prefs = { theme: "system", textSize: "normal", density: "comfortable", numbers: "local", motion: "full", intro: true, voiceLang: "en-US", speakReplies: true, signName: "", signPhone: "", reviewNeedsReason: true };

interface Saved {
  prefs: Prefs;
  profile: BuyerProfile;
  memory: VendorMemory[];
  decisions: Decision[];
  confirmedBanks: string[];
  invoices: InvoiceRecord[];
  audits: AuditRecord[];
  activity: Activity[];
  purchaseOrders: PurchaseOrder[];
  receipts: GoodsReceipt[];
  paid: Record<string, string>; // record id -> payment run id
  runs: PaymentRun[];
  gstr2b: { at: string; file: string; rows: Gstr2bRow[] } | null;
  vatChecks: Record<string, VatCheck>;
  fx: FxTable;
}
interface Live {
  docs: Doc[];
  events: TraceEvent[];
  phase: "idle" | "running" | "done" | "error";
  error: string;
  toasts: Toast[];
  request: { id: string; kind: DecisionKind } | null;
  blobUrls: Record<string, string>; // uploaded PDFs, this session only
  /** What the e-mail around an imported invoice said, by document id */
  emailNotes: Record<string, EmailNote>;
}
export interface EmailNote {
  from: string;
  subject: string;
  warnings: EmlWarning[];
}
export type State = Saved & Live;

const KEY = "vouch.v1";
const demoSaved = (): Omit<Saved, "prefs"> => ({
  profile: structuredClone(PROFILE),
  memory: structuredClone(DEMO_MEMORY),
  decisions: [],
  confirmedBanks: [],
  invoices: [],
  audits: [],
  activity: [],
  purchaseOrders: structuredClone(DEMO_POS),
  receipts: structuredClone(DEMO_RECEIPTS),
  paid: {},
  runs: [],
  gstr2b: null,
  vatChecks: {},
  fx: FALLBACK_FX,
});
function loadSaved(): Saved {
  const base: Saved = { prefs: { ...DEFAULT_PREFS }, ...demoSaved() };
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const saved = JSON.parse(raw) as Partial<Saved>;
      return { ...base, ...saved, prefs: { ...DEFAULT_PREFS, ...saved.prefs } };
    }
  } catch {
    /* ignore */
  }
  return base;
}

let state: State = { ...loadSaved(), docs: [], events: [], phase: "idle", error: "", toasts: [], request: null, blobUrls: {}, emailNotes: {} };
const subs = new Set<() => void>();
function persist() {
  const s = state;
  const saved: Saved = { prefs: s.prefs, profile: s.profile, memory: s.memory, decisions: s.decisions, confirmedBanks: s.confirmedBanks, invoices: s.invoices.slice(-300), audits: s.audits.slice(-40), activity: s.activity.slice(-80), purchaseOrders: s.purchaseOrders, receipts: s.receipts, paid: s.paid, runs: s.runs.slice(-50), gstr2b: s.gstr2b, vatChecks: s.vatChecks, fx: s.fx };
  try {
    localStorage.setItem(KEY, JSON.stringify(saved));
  } catch {
    /* quota or private mode */
  }
}
function set(patch: Partial<State>, save = true) {
  state = { ...state, ...patch };
  if (save) persist();
  subs.forEach((s) => s());
}
export const getState = () => state;
export function useStore<T>(pick: (s: State) => T): T {
  return useSyncExternalStore(
    (cb) => (subs.add(cb), () => subs.delete(cb)),
    () => pick(state),
    () => pick(state),
  );
}

/* ---------- small helpers ---------- */
let tid = 1;
export function toast(text: string, tone: Toast["tone"] = "ok") {
  const t = { id: tid++, text, tone };
  set({ toasts: [...state.toasts, t] }, false);
  setTimeout(() => set({ toasts: state.toasts.filter((x) => x.id !== t.id) }, false), 4200);
}
function log(text: string, to?: string) {
  set({ activity: [...state.activity, { id: Date.now() + Math.random(), at: new Date().toISOString(), text, to }] });
}
export const decisionFor = (id: string) => state.decisions.find((d) => d.key === id);
export const bankKey = (inv: Invoice) => `${inv.supplier.taxId?.toUpperCase()}|${(inv.bankAccount ?? "").replace(/[^A-Z0-9]/gi, "")}`;
export const homeCurrency = (s: State = state) => s.profile.homeCurrency ?? "USD";

/** Currency, company and amounts for one invoice record. */
export function recordInfo(r: InvoiceRecord, s: State = state) {
  const ctx = contextOf(r.invoice, s.profile);
  const total = r.invoice.totals.grandTotal ?? 0;
  const tax = r.invoice.totals.tax ?? (r.invoice.totals.cgst ?? 0) + (r.invoice.totals.sgst ?? 0) + (r.invoice.totals.igst ?? 0);
  const home = homeCurrency(s);
  return {
    currency: ctx.currency,
    entity: ctx.entity,
    region: ctx.region,
    supplierCountry: ctx.supplierCountry,
    total,
    tax,
    home,
    totalHome: toHome(total, ctx.currency, s.fx, home),
    taxHome: toHome(tax, ctx.currency, s.fx, home),
    due: dueDateOf(r.invoice, s.profile.defaultTermsDays ?? 30),
  };
}
export const fmtHome = (n: number, s: State = state) => money(n, homeCurrency(s));

/** The newest record of each invoice (re-audits replace older copies). */
export function latestRecords(list: InvoiceRecord[]) {
  const m = new Map<string, InvoiceRecord>();
  for (const r of list) m.set(`${r.invoice.supplier.taxId ?? r.invoice.supplier.name}|${r.invoice.invoiceNumber}|${r.label}`, r);
  return [...m.values()];
}

/* ---------- navigation ---------- */
export function navigate(path: string) {
  if (location.hash.slice(1) === path) return;
  const go = () => (location.hash = path);
  const d = document as Document & { startViewTransition?: (cb: () => void) => unknown };
  if (d.startViewTransition && state.prefs.motion === "full" && !matchMedia("(prefers-reduced-motion: reduce)").matches) d.startViewTransition(go);
  else go();
}

/* ---------- exchange rates ---------- */
export async function refreshFx(force = false) {
  const today = new Date().toISOString().slice(0, 10);
  if (!force && state.fx.source.includes("live") && state.fx.date >= new Date(Date.now() - 3 * 86400000).toISOString().slice(0, 10)) return;
  try {
    const r = await fetch("/api/fx");
    if (!r.ok) throw new Error(String(r.status));
    const fx = (await r.json()) as FxTable;
    if (fx?.rates?.EUR) set({ fx });
    if (force) toast(fx.source.includes("live") ? `Exchange rates updated (${fx.date})` : "Live rates unavailable; using built-in rates", fx.source.includes("live") ? "ok" : "info");
  } catch {
    if (force) toast(`Couldn't reach the rates service (${today}); using saved rates`, "info");
  }
}

/* ---------- documents ---------- */
const MAX_DOCS = 20;
const isEml = (f: File) => /\.eml$/i.test(f.name) || f.type === "message/rfc822";

/** A saved e-mail becomes its invoice attachments (or its text), with a note about the e-mail itself. */
async function emlToDocs(f: File): Promise<{ docs: Doc[]; files: File[]; note: EmailNote }> {
  const known = [...new Set(Object.values(state.emailNotes).map((n) => n.from.split("@")[1]).filter(Boolean))] as string[];
  const e = parseEml(await f.text(), known);
  const note: EmailNote = { from: e.fromAddress, subject: e.subject, warnings: e.warnings };
  const files = e.attachments
    .filter((a) => a.type === "application/pdf" || a.type.startsWith("image/"))
    .map((a) => new File([a.bytes.slice().buffer as ArrayBuffer], a.name, { type: a.type }));
  const docs: Doc[] = [];
  for (const file of files) docs.push(await fileToDoc(file));
  if (!docs.length && e.body.trim()) docs.push(await fileToDoc(new File([`${e.subject}\n\n${e.body}`], `${e.subject || f.name}.txt`, { type: "text/plain" })));
  if (!docs.length) throw new Error(`${f.name}: no invoice PDF, photo or text found in this e-mail.`);
  return { docs, files, note };
}

export async function addFiles(list: FileList | File[]) {
  const out: Doc[] = [];
  const urls: Record<string, string> = {};
  const notes: Record<string, EmailNote> = {};
  for (const f of Array.from(list).slice(0, MAX_DOCS)) {
    if (isEml(f)) {
      try {
        const { docs, files, note } = await emlToDocs(f);
        docs.forEach((d, i) => {
          out.push(d);
          notes[d.id] = note;
          if (files[i]) urls[d.id] = URL.createObjectURL(files[i]);
        });
        log(`Imported ${docs.length} invoice${docs.length === 1 ? "" : "s"} from an e-mail by ${note.from || "unknown sender"}`);
        if (note.warnings.length) toast(`E-mail from ${note.from}: ${note.warnings[0].title}`, "warn");
      } catch (err) {
        toast(err instanceof Error ? err.message : String(err), "warn");
      }
      continue;
    }
    try {
      const d = await fileToDoc(f);
      out.push(d);
      if (f.type === "application/pdf" || f.type.startsWith("image/")) urls[d.id] = URL.createObjectURL(f);
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), "warn");
    }
  }
  set({ docs: [...state.docs.filter((x) => !x.sample), ...out].slice(0, MAX_DOCS), blobUrls: { ...state.blobUrls, ...urls }, emailNotes: { ...state.emailNotes, ...notes } }, false);
  if (out.length) toast(`Added ${out.length} document${out.length === 1 ? "" : "s"}`);
}
export async function addSamples() {
  const docs = await loadSamples();
  set({ docs }, false);
  toast(`Loaded ${docs.length} sample invoices from 6 countries`);
  return docs;
}
export const removeDoc = (id: string) => set({ docs: state.docs.filter((d) => d.id !== id) }, false);
export const clearDocs = () => set({ docs: [] }, false);

/* ---------- running an audit ---------- */
let abortCtrl: AbortController | null = null;
export const stopAudit = () => abortCtrl?.abort();

export async function runAudit(list: Doc[] = state.docs) {
  if (!list.length || state.phase === "running") return;
  navigate("/audit");
  const t0 = Date.now();
  set({ phase: "running", events: [], error: "" }, false);
  abortCtrl = new AbortController();
  const events: TraceEvent[] = [];
  let warnedBusy = false;
  try {
    await streamAudit(
      { docs: list, profile: { ...state.profile, entities: entitiesOf(state.profile) }, memory: state.memory, purchaseOrders: state.purchaseOrders, receipts: state.receipts },
      (e) => {
        events.push(e);
        set({ events: [...events] }, false);
        if (!warnedBusy && e.type === "agent" && e.status === "retry" && /rate limit/i.test(e.message)) {
          warnedBusy = true;
          toast("The AI is busy right now. Vouch is retrying and will switch to the backup model if needed.", "info");
        }
      },
      abortCtrl.signal,
    );
    const fatal = events.find((e) => e.type === "fatal");
    if (fatal && fatal.type === "fatal") throw new Error(fatal.message);
    const report = events.find((e): e is Extract<TraceEvent, { type: "report" }> => e.type === "report")?.report;
    if (!report) throw new Error("The audit ended without a report.");
    const run = events.find((e): e is Extract<TraceEvent, { type: "run" }> => e.type === "run");
    const auditId = `A${Date.now().toString(36)}`;
    const extracted: Record<string, { inv: Invoice; conf: number }> = {};
    const findings: Finding[] = [];
    for (const e of events) {
      if (e.type === "extracted") extracted[e.invoice] = { inv: e.data, conf: e.confidence };
      if (e.type === "finding") findings.push(e.finding);
    }
    const at = new Date().toISOString();
    const records: InvoiceRecord[] = report.perInvoice
      .filter((p) => extracted[p.invoice])
      .map((p) => {
        const doc = list.find((d) => d.name === p.invoice);
        const sample = SAMPLES.find((s) => s.file === p.invoice);
        // The e-mail around an invoice can carry the fraud the PDF hides: proven by code, so it is a rule finding.
        const note = doc ? state.emailNotes[doc.id] : undefined;
        const mail: Finding[] = (note?.warnings ?? []).map((w) => ({ invoice: p.invoice, code: `email-${w.code}`, severity: w.code === "bank-change" || w.code === "lookalike-domain" ? "error" : "warning", title: w.title, detail: w.detail, source: "rule", ref: "E-mail check" }));
        const worse = mail.some((f) => f.severity === "error") ? "hold" : mail.length ? "review" : "pass";
        const rank = { pass: 0, review: 1, hold: 2 } as const;
        const status = rank[worse] > rank[p.status] ? worse : p.status;
        return {
          id: `${auditId}:${p.invoice}`,
          auditId,
          label: p.invoice,
          at,
          invoice: extracted[p.invoice].inv,
          findings: [...findings.filter((f) => f.invoice === p.invoice), ...mail],
          status,
          reason: status !== p.status ? `${mail[0].title}. ${p.reason}` : p.reason,
          confidence: extracted[p.invoice].conf,
          pdfUrl: sample ? `/samples/${sample.file}` : doc ? state.blobUrls[doc.id] : undefined,
          source: sample ? "sample" : doc?.id.startsWith("v") ? "voice" : "upload",
        };
      });
    const audit: AuditRecord = { id: auditId, at, report, invoiceIds: records.map((r) => r.id), model: run?.model ?? "", durationMs: Date.now() - t0 };
    set({
      phase: "done",
      invoices: [...state.invoices, ...records],
      audits: [...state.audits, audit],
      memory: learn(state.memory, Object.fromEntries(Object.entries(extracted).map(([k, v]) => [k, v.inv])), findings),
    });
    log(`Audit ${auditId}: ${records.length} invoices, verdict ${report.verdict.toUpperCase()}`, `/reports/${auditId}`);
    toast(`Audit finished: ${report.verdict.toUpperCase()}. ${report.perInvoice.filter((p) => p.status === "hold").length} on hold.`, report.verdict === "clear" ? "ok" : "warn");
  } catch (err) {
    if (abortCtrl.signal.aborted) {
      set({ phase: "idle" }, false);
      toast("Audit stopped", "info");
    } else {
      set({ phase: "error", error: err instanceof Error ? err.message : String(err) }, false);
      toast("The audit failed. See the Audit room for details.", "warn");
    }
  }
}

/* ---------- decisions, memory ---------- */
export function decide(d: Decision) {
  set({ decisions: [...state.decisions.filter((x) => x.key !== d.key), d] });
  const word = { pay: "Approved to pay", query: "Queried", hold: "Put on hold" }[d.decision];
  log(`${word}: ${d.supplier} ${d.number}${d.reason ? ` (“${d.reason}”)` : ""}`, `/inbox/${encodeURIComponent(d.key)}`);
  toast(`${word}: ${d.supplier}`);
}
export function confirmBank(inv: Invoice) {
  set({
    confirmedBanks: [...state.confirmedBanks, bankKey(inv)],
    memory: state.memory.map((m) => (m.taxId === inv.supplier.taxId?.toUpperCase() ? { ...m, bankAccount: inv.bankAccount } : m)),
  });
  log(`Verified new bank account for ${inv.supplier.name}`);
  toast(`Saved the new bank account for ${inv.supplier.name}`);
}
/** Is anything stopping this invoice from being paid? Returns the reason, or null. */
export function payBlocker(r: InvoiceRecord, s: State = state): string | null {
  const d = s.decisions.find((x) => x.key === r.id);
  if (d?.decision === "hold") return "On hold";
  if (d?.decision === "query") return "Waiting for the supplier";
  if (r.findings.some((f) => f.code === "bank-changed") && !s.confirmedBanks.includes(bankKey(r.invoice))) return "New bank account not verified";
  if (r.findings.some((f) => f.code === "duplicate")) return "Duplicate";
  if (!d) return r.status === "pass" ? "Needs approval" : "Needs a decision";
  return null;
}

/* ---------- payments ---------- */
export function createPaymentRun(ids: string[], date: string, takeDiscounts: Record<string, number>) {
  const totals: Record<string, number> = {},
    discounts: Record<string, number> = {};
  for (const id of ids) {
    const r = state.invoices.find((x) => x.id === id);
    if (!r) continue;
    const info = recordInfo(r);
    const disc = takeDiscounts[id] ?? 0;
    totals[info.currency] = (totals[info.currency] ?? 0) + info.total - disc;
    if (disc) discounts[info.currency] = (discounts[info.currency] ?? 0) + disc;
  }
  const run: PaymentRun = { id: `PR-${Date.now().toString(36).toUpperCase()}`, at: new Date().toISOString(), date, ids, totals, discounts, status: "exported" };
  set({ runs: [...state.runs, run], paid: { ...state.paid, ...Object.fromEntries(ids.map((id) => [id, run.id])) } });
  log(`Payment run ${run.id}: ${ids.length} invoice${ids.length === 1 ? "" : "s"} for ${date}`, "/payments");
  toast(`Payment run ${run.id} created`);
  return run;
}
export function markRunPaid(id: string) {
  set({ runs: state.runs.map((r) => (r.id === id ? { ...r, status: "paid" } : r)) });
  log(`Payment run ${id} marked as paid`, "/payments");
  toast(`Marked ${id} as paid`);
}
export function cancelRun(id: string) {
  const run = state.runs.find((r) => r.id === id);
  if (!run) return;
  const paid = { ...state.paid };
  for (const i of run.ids) delete paid[i];
  set({ runs: state.runs.filter((r) => r.id !== id), paid });
  toast(`Cancelled ${id}; its invoices are unpaid again`, "info");
}

/* ---------- purchase orders, tax filing ---------- */
export function setPurchaseData(pos: PurchaseOrder[] | null, receipts: GoodsReceipt[] | null) {
  set({ ...(pos ? { purchaseOrders: pos } : {}), ...(receipts ? { receipts } : {}) });
  toast(pos ? `Loaded ${pos.length} purchase orders` : `Loaded ${receipts!.length} goods receipts`);
}
export const setGstr2b = (g: Saved["gstr2b"]) => set({ gstr2b: g });
export async function checkVatNumbers(numbers: string[]) {
  const results: Record<string, VatCheck> = {};
  for (const n of numbers) {
    try {
      const r = await fetch(`/api/vat?number=${encodeURIComponent(n)}`);
      const j = (await r.json()) as { valid: boolean | null; name?: string; source: string; note?: string; problems?: string[] };
      results[n] = { valid: j.valid, name: j.name, source: j.source, at: new Date().toISOString(), note: j.note ?? j.problems?.join(" ") };
    } catch {
      results[n] = { valid: null, source: "offline", at: new Date().toISOString(), note: "Couldn't reach the checker." };
    }
  }
  set({ vatChecks: { ...state.vatChecks, ...results } });
  return results;
}

/* ---------- settings ---------- */
export const setProfile = (p: Partial<BuyerProfile>) => set({ profile: { ...state.profile, ...p } });
export function saveEntity(e: Entity) {
  const list = entitiesOf(state.profile);
  const next = list.some((x) => x.id === e.id) ? list.map((x) => (x.id === e.id ? e : x)) : [...list, e];
  setProfile({ entities: next, taxId: undefined });
}
export const removeEntity = (id: string) => setProfile({ entities: entitiesOf(state.profile).filter((e) => e.id !== id) });
/** Name used to sign supplier messages: from Settings, else the business name. */
export const useSender = () =>
  useStore((s) => [s.prefs.signName.trim() || s.profile.name || "Accounts team", s.prefs.signName.trim() && s.profile.name ? s.profile.name : "", s.prefs.signPhone.trim()].filter(Boolean).join(", "));
export const setPrefs = (p: Partial<Prefs>) => {
  set({ prefs: { ...state.prefs, ...p } });
  applyPrefs();
};
/** True when animations should play: the user's setting and the device's reduced-motion setting agree. */
export const motionOn = (s: State = state) => s.prefs.motion !== "off" && !(typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches);
/** Put look-and-feel preferences on <html> so CSS can follow them. */
export function applyPrefs() {
  const p = state.prefs;
  const dark = p.theme === "dark" || (p.theme === "system" && typeof matchMedia !== "undefined" && matchMedia("(prefers-color-scheme: dark)").matches);
  const el = document.documentElement;
  el.dataset.theme = dark ? "dark" : "light";
  el.dataset.text = p.textSize;
  el.dataset.density = p.density;
  el.dataset.motion = motionOn() ? p.motion : "off";
  el.style.colorScheme = dark ? "dark" : "light";
  setNumberStyle(p.numbers === "international" ? "international" : "local");
}
if (typeof window !== "undefined") {
  applyPrefs();
  matchMedia?.("(prefers-color-scheme: dark)").addEventListener?.("change", applyPrefs);
  matchMedia?.("(prefers-reduced-motion: reduce)").addEventListener?.("change", applyPrefs);
  setTimeout(() => void refreshFx(), 1500);
}
/** Everything saved on this device, as a backup file. */
export const exportData = () => JSON.stringify({ app: "vouch", version: 1, savedAt: new Date().toISOString(), data: JSON.parse(localStorage.getItem(KEY) ?? "{}") }, null, 2);
export function importData(text: string) {
  const parsed = JSON.parse(text) as { app?: string; data?: Partial<Saved> };
  if (parsed.app !== "vouch" || !parsed.data) throw new Error("This isn't a Vouch backup file.");
  const d = parsed.data;
  set({ ...d, prefs: { ...DEFAULT_PREFS, ...d.prefs } } as Partial<State>);
  applyPrefs();
}
export function deleteAllData() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
  set({ prefs: { ...DEFAULT_PREFS }, profile: {}, memory: [], decisions: [], confirmedBanks: [], invoices: [], audits: [], activity: [], purchaseOrders: [], receipts: [], paid: {}, runs: [], gstr2b: null, vatChecks: {}, docs: [], events: [], phase: "idle" });
  applyPrefs();
}
export const setRequest = (request: State["request"]) => set({ request }, false);
export function resetDemo() {
  set({ ...demoSaved(), fx: state.fx });
  toast("Reset to the demo group");
}
export function forgetMemory() {
  set({ memory: [] });
  toast("Vouch forgot all suppliers", "info");
}

/** Carry out actions the user confirmed in the command bar. */
export async function applyActions(actions: Action[]) {
  let docs = state.docs;
  for (const a of actions) {
    if (a.type === "loadSamples") docs = await addSamples();
    else if (a.type === "clearInvoices") {
      docs = [];
      clearDocs();
    } else if (a.type === "addInvoice") {
      const ent = entitiesOf(state.profile)[0];
      const text = spokenToText(a.invoice, { name: ent?.name ?? state.profile.name, taxId: ent?.taxId });
      const doc: Doc = { id: `v${Date.now()}`, name: `Voice — ${a.invoice.supplierName ?? "supplier"}.txt`, text, size: text.length };
      docs = [...docs, doc].slice(0, MAX_DOCS);
      set({ docs }, false);
      toast(`Added the ${a.invoice.supplierName ?? "spoken"} invoice`);
      navigate("/audit");
    } else if (a.type === "setApprovalLimit") {
      setProfile({ approvalLimit: a.value });
      toast(`Approval limit set to ${fmtHome(a.value)}`);
    } else if (a.type === "setTaxId") {
      const list = entitiesOf(state.profile);
      if (list[0]) saveEntity({ ...list[0], taxId: a.value.toUpperCase() });
      else setProfile({ taxId: a.value.toUpperCase() });
      toast(`Tax number set to ${a.value.toUpperCase()}`);
    } else if (a.type === "showOnly") navigate(a.status === "all" ? "/inbox" : `/inbox?status=${a.status}`);
    else if (a.type === "decide") {
      const q = a.supplier.toLowerCase();
      const words = q.split(/\s+/).filter((w) => w.length > 3);
      const hit = [...state.invoices].reverse().find((r) => [r.invoice.supplier.name, r.invoice.invoiceNumber, r.label].some((v) => v && (v.toLowerCase().includes(q) || words.some((w) => v.toLowerCase().includes(w)) || sameName(q, v))));
      if (hit) {
        navigate(`/inbox/${encodeURIComponent(hit.id)}`);
        setRequest({ id: hit.id, kind: a.decision });
      } else toast(`No audited invoice matches “${a.supplier}”`, "warn");
    } else if (a.type === "runAudit") {
      await runAudit(docs);
      return;
    }
  }
}
