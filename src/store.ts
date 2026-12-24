/*
  App state, shared by every page. Saved parts (profile, vendor memory, decisions, past audits)
  live in localStorage; the current run (documents, live trace) lives in memory.
*/
import { useSyncExternalStore } from "react";
import type { BuyerProfile, Finding, Invoice, Report, TraceEvent, VendorMemory } from "../lib/schema";
import { DEMO_MEMORY, PROFILE, SAMPLES } from "../lib/samples";
import { spokenToText, type Action } from "../lib/assist-shared";
import { fileToDoc, learn, loadSamples, streamAudit, inr, type Doc } from "./lib/client";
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

interface Saved {
  profile: BuyerProfile;
  memory: VendorMemory[];
  decisions: Decision[];
  confirmedBanks: string[];
  invoices: InvoiceRecord[];
  audits: AuditRecord[];
  activity: Activity[];
}
interface Live {
  docs: Doc[];
  events: TraceEvent[];
  phase: "idle" | "running" | "done" | "error";
  error: string;
  toasts: Toast[];
  request: { id: string; kind: DecisionKind } | null;
  blobUrls: Record<string, string>; // uploaded PDFs, this session only
}
export type State = Saved & Live;

const KEY = "munim.v2";
function loadSaved(): Saved {
  const base: Saved = { profile: { ...PROFILE }, memory: structuredClone(DEMO_MEMORY), decisions: [], confirmedBanks: [], invoices: [], audits: [], activity: [] };
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...base, ...(JSON.parse(raw) as Partial<Saved>) };
  } catch {
    /* ignore */
  }
  return base;
}

let state: State = { ...loadSaved(), docs: [], events: [], phase: "idle", error: "", toasts: [], request: null, blobUrls: {} };
const subs = new Set<() => void>();
function persist() {
  const { profile, memory, decisions, confirmedBanks, invoices, audits, activity } = state;
  try {
    localStorage.setItem(KEY, JSON.stringify({ profile, memory, decisions, confirmedBanks, invoices: invoices.slice(-200), audits: audits.slice(-30), activity: activity.slice(-60) }));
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
export const bankKey = (inv: Invoice) => `${inv.supplier.gstin?.toUpperCase()}|${(inv.bankAccount ?? "").replace(/\D/g, "")}`;

/* ---------- navigation ---------- */
export function navigate(path: string) {
  if (location.hash.slice(1) === path) return;
  const go = () => (location.hash = path);
  const d = document as Document & { startViewTransition?: (cb: () => void) => unknown };
  if (d.startViewTransition && !matchMedia("(prefers-reduced-motion: reduce)").matches) d.startViewTransition(go);
  else go();
}

/* ---------- documents ---------- */
export async function addFiles(list: FileList | File[]) {
  const out: Doc[] = [];
  const urls: Record<string, string> = {};
  for (const f of Array.from(list).slice(0, 10)) {
    try {
      const d = await fileToDoc(f);
      out.push(d);
      if (f.type === "application/pdf" || f.type.startsWith("image/")) urls[d.id] = URL.createObjectURL(f);
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), "warn");
    }
  }
  set({ docs: [...state.docs.filter((x) => !x.sample), ...out].slice(0, 10), blobUrls: { ...state.blobUrls, ...urls } }, false);
  if (out.length) toast(`Added ${out.length} document${out.length === 1 ? "" : "s"}`);
}
export async function addSamples() {
  const docs = await loadSamples();
  set({ docs }, false);
  toast("Loaded 9 sample invoices");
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
  try {
    await streamAudit(list, state.profile, state.memory, (e) => {
      events.push(e);
      set({ events: [...events] }, false);
    }, abortCtrl.signal);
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
        return {
          id: `${auditId}:${p.invoice}`,
          auditId,
          label: p.invoice,
          at,
          invoice: extracted[p.invoice].inv,
          findings: findings.filter((f) => f.invoice === p.invoice),
          status: p.status,
          reason: p.reason,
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

/* ---------- decisions, memory, settings ---------- */
export function decide(d: Decision) {
  set({ decisions: [...state.decisions.filter((x) => x.key !== d.key), d] });
  const word = { pay: "Approved to pay", query: "Queried", hold: "Put on hold" }[d.decision];
  log(`${word}: ${d.supplier} ${d.number}${d.reason ? ` (“${d.reason}”)` : ""}`, `/inbox/${encodeURIComponent(d.key)}`);
  toast(`${word}: ${d.supplier}`);
}
export function confirmBank(inv: Invoice) {
  set({
    confirmedBanks: [...state.confirmedBanks, bankKey(inv)],
    memory: state.memory.map((m) => (m.gstin === inv.supplier.gstin?.toUpperCase() ? { ...m, bankAccount: inv.bankAccount } : m)),
  });
  log(`Verified new bank account for ${inv.supplier.name}`);
  toast(`Saved the new bank account for ${inv.supplier.name}`);
}
export const setProfile = (p: Partial<BuyerProfile>) => set({ profile: { ...state.profile, ...p } });
export const setRequest = (request: State["request"]) => set({ request }, false);
export function resetDemo() {
  set({ profile: { ...PROFILE }, memory: structuredClone(DEMO_MEMORY), decisions: [], confirmedBanks: [], invoices: [], audits: [], activity: [] });
  toast("Reset to the demo business");
}
export function forgetMemory() {
  set({ memory: [] });
  toast("Munim forgot all suppliers", "info");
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
      const text = spokenToText(a.invoice, state.profile);
      const doc: Doc = { id: `v${Date.now()}`, name: `Voice — ${a.invoice.supplierName ?? "supplier"}.txt`, text, size: text.length };
      docs = [...docs, doc].slice(0, 10);
      set({ docs }, false);
      toast(`Added the ${a.invoice.supplierName ?? "spoken"} invoice`);
      navigate("/audit");
    } else if (a.type === "setApprovalLimit") {
      setProfile({ approvalLimit: a.value });
      toast(`Approval limit set to ${inr(a.value)}`);
    } else if (a.type === "setGstin") {
      setProfile({ gstin: a.value.toUpperCase() });
      toast(`Your GSTIN set to ${a.value.toUpperCase()}`);
    } else if (a.type === "showOnly") navigate(a.status === "all" ? "/inbox" : `/inbox?status=${a.status}`);
    else if (a.type === "decide") {
      const q = a.supplier.toLowerCase();
      const words = q.split(/\s+/).filter((w) => w.length > 3);
      const hit = [...state.invoices].reverse().find((r) => [r.invoice.supplier.name, r.invoice.invoiceNumber, r.label].some((v) => v && (v.toLowerCase().includes(q) || words.some((w) => v.toLowerCase().includes(w)))));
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
