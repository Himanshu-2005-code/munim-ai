import { useEffect, useRef, useState } from "react";
import { FilePdf, UploadSimple, Play, Stop, DownloadSimple, Printer, Trash, GearSix, Brain, Lightning, ArrowsClockwise } from "@phosphor-icons/react";
import type { Finding, Invoice, Report, TraceEvent } from "../lib/schema";
import { SAMPLES, DEMO_MEMORY, PROFILE } from "../lib/samples";
import { fileToDoc, learn, loadSamples, loadSaved, reportMarkdown, save, streamAudit, inr, type Doc, type Saved } from "./lib/client";
import { Trace } from "./components/Trace";
import { ReportView } from "./components/Results";
import { AGENTS, AgentIcon } from "./components/AgentIcon";
import type { AgentName } from "../lib/schema";
import { HowItWorks } from "./components/HowItWorks";
import { CommandBar } from "./components/CommandBar";
import { decisionsCsv, type Decision, type DecisionKind } from "./components/Decide";
import { spokenToText, type Action } from "../lib/assist-shared";

type Phase = "idle" | "running" | "done" | "error";

export default function App() {
  const [saved, setSaved] = useState<Saved>(loadSaved);
  const [docs, setDocs] = useState<Doc[]>([]);
  const [phase, setPhase] = useState<Phase>("idle");
  const [events, setEvents] = useState<TraceEvent[]>([]);
  const [error, setError] = useState("");
  const [showSettings, setShowSettings] = useState(false);
  const [drag, setDrag] = useState(false);
  const [filter, setFilter] = useState<"all" | "pass" | "review" | "hold">("all");
  const [request, setRequest] = useState<{ invoice: string; kind: DecisionKind } | null>(null);
  const [notice, setNotice] = useState("");
  const abort = useRef<AbortController | null>(null);
  const resultRef = useRef<HTMLDivElement>(null);

  useEffect(() => save(saved), [saved]);

  const extracted: Record<string, Invoice> = {};
  const confidence: Record<string, number> = {};
  const findings: Finding[] = [];
  let report: Report | null = null;
  let model = "";
  for (const e of events) {
    if (e.type === "extracted") {
      extracted[e.invoice] = e.data;
      confidence[e.invoice] = e.confidence;
    } else if (e.type === "finding") findings.push(e.finding);
    else if (e.type === "report") report = e.report;
    else if (e.type === "run") model = e.model;
  }
  const startedAt = events.find((e) => e.type === "run")?.at ?? null;
  const active = new Set<AgentName>();
  const doneAgents = new Set<AgentName>();
  for (const e of events) if (e.type === "agent") (e.status === "start" || e.status === "retry" || e.status === "fallback" ? active : doneAgents).add(e.agent);

  async function addFiles(list: FileList | File[]) {
    setError("");
    const out: Doc[] = [];
    for (const f of Array.from(list).slice(0, 10)) {
      try {
        out.push(await fileToDoc(f));
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
    }
    setDocs((d) => [...d.filter((x) => !x.sample), ...out].slice(0, 10));
  }

  async function loadSampleDocs() {
    setError("");
    const d = await loadSamples();
    setDocs(d);
    return d;
  }

  /** Carry out actions the user confirmed from the command bar, in order. */
  async function applyActions(actions: Action[]) {
    let current = docs;
    const done: string[] = [];
    for (const a of actions) {
      if (a.type === "loadSamples") {
        current = await loadSampleDocs();
        done.push("Loaded 9 sample invoices");
      } else if (a.type === "clearInvoices") {
        current = [];
        setDocs([]);
        done.push("Cleared the invoices");
      } else if (a.type === "addInvoice") {
        const doc: Doc = { id: `v${Date.now()}`, name: `Voice — ${a.invoice.supplierName ?? "supplier"}.txt`, text: spokenToText(a.invoice, saved.profile), size: 0 };
        doc.size = doc.text!.length;
        current = [...current.filter((d) => !d.sample || current.length < 10), doc].slice(0, 10);
        setDocs(current);
        done.push(`Added the ${a.invoice.supplierName ?? "spoken"} invoice`);
      } else if (a.type === "setApprovalLimit") {
        setSaved((s) => ({ ...s, profile: { ...s.profile, approvalLimit: a.value } }));
        done.push(`Approval limit set to ${inr(a.value)}`);
      } else if (a.type === "setGstin") {
        setSaved((s) => ({ ...s, profile: { ...s.profile, gstin: a.value.toUpperCase() } }));
        done.push(`Your GSTIN set to ${a.value.toUpperCase()}`);
      } else if (a.type === "showOnly") {
        setFilter(a.status);
        done.push(a.status === "all" ? "Showing all invoices" : `Showing only ${a.status}`);
      } else if (a.type === "decide") {
        const q = a.supplier.toLowerCase();
        const hit = report?.perInvoice.find((p) => {
          const inv = extracted[p.invoice];
          return [inv?.supplier.name, inv?.invoiceNumber, p.invoice].some((v) => v?.toLowerCase().includes(q) || (v && q.split(" ").some((w) => w.length > 3 && v.toLowerCase().includes(w))));
        });
        if (hit) {
          setFilter("all");
          setRequest({ invoice: hit.invoice, kind: a.decision });
          done.push(`Opened the ${a.decision} confirmation for ${extracted[hit.invoice]?.supplier.name ?? hit.invoice}`);
          requestAnimationFrame(() => resultRef.current?.scrollIntoView({ behavior: "smooth" }));
        } else done.push(`Couldn't find an audited invoice matching “${a.supplier}”`);
      } else if (a.type === "runAudit") {
        done.push("Started the audit");
        setNotice(done.join(" · "));
        await run(current);
        return;
      }
    }
    setNotice(done.join(" · "));
  }

  async function run(list: Doc[] = docs) {
    if (!list.length) return;
    setPhase("running");
    setEvents([]);
    setError("");
    const ctrl = new AbortController();
    abort.current = ctrl;
    const collected: TraceEvent[] = [];
    try {
      await streamAudit(
        list,
        saved.profile,
        saved.memory,
        (e) => {
          collected.push(e);
          setEvents((prev) => [...prev, e]);
        },
        ctrl.signal,
      );
      const fatal = collected.find((e) => e.type === "fatal");
      if (fatal && fatal.type === "fatal") throw new Error(fatal.message);
      const ex: Record<string, Invoice> = {};
      const fs: Finding[] = [];
      for (const e of collected) {
        if (e.type === "extracted") ex[e.invoice] = e.data;
        if (e.type === "finding") fs.push(e.finding);
      }
      setSaved((s) => ({ ...s, memory: learn(s.memory, ex, fs), demoMemory: false }));
      setPhase("done");
      requestAnimationFrame(() => resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
    } catch (err) {
      if (ctrl.signal.aborted) setPhase("idle");
      else {
        setError(err instanceof Error ? err.message : String(err));
        setPhase("error");
      }
    }
  }

  function download() {
    if (!report) return;
    const blob = new Blob([reportMarkdown(report, findings, extracted)], { type: "text/markdown" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `munim-audit-${new Date().toISOString().slice(0, 10)}.md`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  const totalKb = Math.round(docs.reduce((a, d) => a + d.size, 0) / 1024);
  const decisions: Record<string, Decision> = Object.fromEntries(saved.decisions.map((d) => [d.key, d]));
  const recordDecision = (d: Decision) => setSaved((s) => ({ ...s, decisions: [...s.decisions.filter((x) => x.key !== d.key), d] }));
  const bankKey = (inv: Invoice) => `${inv.supplier.gstin?.toUpperCase()}|${(inv.bankAccount ?? "").replace(/\D/g, "")}`;
  const confirmBank = (inv: Invoice) =>
    setSaved((s) => ({
      ...s,
      confirmedBanks: [...s.confirmedBanks, bankKey(inv)],
      memory: s.memory.map((m) => (m.gstin === inv.supplier.gstin?.toUpperCase() ? { ...m, bankAccount: inv.bankAccount } : m)),
    }));

  return (
    <>
      <header className="masthead">
        <div className="brand">
          <span className="seal" aria-hidden="true">
            मु
          </span>
          <span>
            <b>Munim AI</b>
            <small>GST invoice audit by a team of agents</small>
          </span>
        </div>
        <button className="ghost" onClick={() => setShowSettings((s) => !s)} aria-expanded={showSettings}>
          <GearSix size={18} weight="duotone" aria-hidden="true" /> <span className="long">Your business &amp; memory</span><span className="sr-only">Settings</span>
        </button>
      </header>

      <main>
        {showSettings && <Settings saved={saved} setSaved={setSaved} />}

        <section className="intro">
          <h1>Your munim checks every GST invoice before you pay it.</h1>
          <p>
            Drop in supplier invoices. Five agents read them, prove every rupee with GST rules, investigate anything odd, and tell you which to pay, query or hold, with the evidence.
          </p>
        </section>

        <CommandBar onApply={applyActions} busy={phase === "running"} />
        {notice && (
          <p className="notice" role="status">
            {notice}
          </p>
        )}

        <div className="desk">
          <section className="intake" aria-label="Invoices to audit">
            <div className="ledger-sheet">
              <h2>Invoices</h2>
              <label
                className={`drop ${drag ? "over" : ""}`}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDrag(true);
                }}
                onDragLeave={() => setDrag(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDrag(false);
                  addFiles(e.dataTransfer.files);
                }}
              >
                <UploadSimple size={26} weight="duotone" aria-hidden="true" />
                <span>
                  <b>Drop PDFs or phone photos of invoices</b>
                  <small>Up to 10 at a time, 3.8 MB in total</small>
                </span>
                <input type="file" multiple accept="application/pdf,image/*,text/plain" onChange={(e) => e.target.files && addFiles(e.target.files)} />
              </label>
              <button className="sample-btn" onClick={loadSampleDocs} disabled={phase === "running"}>
                <Lightning size={18} weight="fill" aria-hidden="true" /> Load the 9 sample invoices (with planted problems)
              </button>
              {docs.length > 0 && (
                <ul className="doc-list">
                  {docs.map((d, i) => {
                    const sample = SAMPLES.find((s) => s.id === d.id);
                    return (
                      <li key={d.id}>
                        <span className="ln">{String(i + 1).padStart(2, "0")}</span>
                        <FilePdf size={18} weight="duotone" aria-hidden="true" />
                        <span className="dn">
                          <a href={sample ? `/samples/${sample.file}` : undefined} target="_blank" rel="noreferrer">
                            {sample?.title ?? d.name}
                          </a>
                          {sample && <small>Planted: {sample.plant}</small>}
                        </span>
                        <button className="icon" aria-label={`Remove ${d.name}`} onClick={() => setDocs((x) => x.filter((y) => y.id !== d.id))} disabled={phase === "running"}>
                          <Trash size={16} aria-hidden="true" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
              {error && (
                <p className="error" role="alert">
                  {error}
                </p>
              )}
              <div className="run-row">
                {phase === "running" ? (
                  <button className="primary" onClick={() => abort.current?.abort()}>
                    <Stop size={18} weight="fill" aria-hidden="true" /> Stop
                  </button>
                ) : (
                  <button className="primary" onClick={() => run()} disabled={!docs.length}>
                    <Play size={18} weight="fill" aria-hidden="true" /> {phase === "done" ? "Audit again" : `Audit ${docs.length || ""} invoice${docs.length === 1 ? "" : "s"}`}
                  </button>
                )}
                {docs.length > 0 && <span className="meta">{totalKb} KB · checked against GSTIN {saved.profile.gstin || "(not set)"}</span>}
              </div>
            </div>
          </section>

          <section className="room" aria-label="Agent room">
            <div className="room-head">
              <h2>Agent room</h2>
              {model && <span className="model">{model}</span>}
            </div>
            <ul className="crew">
              {(Object.keys(AGENTS) as AgentName[]).map((a) => (
                <li key={a} className={`${active.has(a) && !(doneAgents.has(a) && phase !== "running") ? "busy" : ""} ${doneAgents.has(a) ? "did" : ""}`}>
                  <AgentIcon name={a} size={22} />
                  <span>
                    <b>{a}</b>
                    <small>{AGENTS[a].kind === "code" ? "code" : "AI"}</small>
                  </span>
                </li>
              ))}
            </ul>
            <Trace events={events} startedAt={startedAt} />
          </section>
        </div>

        <div ref={resultRef}>
          {report && (
            <>
              <ReportView
                report={report}
                findings={findings}
                extracted={extracted}
                confidence={confidence}
                x={{ decisions, onDecide: recordDecision, from: saved.profile.name ?? "Accounts team", filter, setFilter, onConfirmBank: confirmBank, bankConfirmed: (inv) => saved.confirmedBanks.includes(bankKey(inv)), request, clearRequest: () => setRequest(null) }}
              />
              <div className="export">
                <button className="ghost" onClick={download}>
                  <DownloadSimple size={18} aria-hidden="true" /> Download memo
                </button>
                <button className="ghost" onClick={() => window.print()}>
                  <Printer size={18} aria-hidden="true" /> Print
                </button>
              </div>
            </>
          )}
        </div>

        {saved.decisions.length > 0 && (
          <section className="log" aria-labelledby="log-h">
            <div className="log-head">
              <h2 id="log-h">Decision log</h2>
              <button
                className="ghost"
                onClick={() => {
                  const a = document.createElement("a");
                  a.href = URL.createObjectURL(new Blob([decisionsCsv(saved.decisions)], { type: "text/csv" }));
                  a.download = "munim-decisions.csv";
                  a.click();
                }}
              >
                <DownloadSimple size={16} aria-hidden="true" /> Export CSV
              </button>
            </div>
            <p className="hint">Every approval, query and hold, with who-what-when and the reason for any override. Kept in this browser.</p>
            <table className="log-table">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Supplier</th>
                  <th>Invoice</th>
                  <th>Amount</th>
                  <th>Munim said</th>
                  <th>Decision</th>
                  <th>Reason</th>
                </tr>
              </thead>
              <tbody>
                {[...saved.decisions].reverse().map((d) => (
                  <tr key={d.key + d.at}>
                    <td>{new Date(d.at).toLocaleString("en-IN", { dateStyle: "short", timeStyle: "short" })}</td>
                    <td>{d.supplier}</td>
                    <td>{d.number}</td>
                    <td>{inr(d.amount)}</td>
                    <td className={`c-${d.auditStatus}`}>{d.auditStatus}</td>
                    <td className={`dtag-cell d-${d.decision}`}>{d.decision === "pay" ? "Approved" : d.decision === "query" ? "Queried" : "Held"}</td>
                    <td>{d.reason ?? ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <button className="link-btn" onClick={() => setSaved((s) => ({ ...s, decisions: [] }))}>
              Clear the log
            </button>
          </section>
        )}

        <HowItWorks />
      </main>
      <footer className="foot">
        <p>
          Munim AI checks invoices; it does not file returns or give tax advice. Rules reflect GST rates from 22 September 2025. Sample companies are fictional. <a href="https://github.com/Himanshu-2005-code/munim-ai">Source on GitHub</a>
        </p>
      </footer>
    </>
  );
}

function Settings({ saved, setSaved }: { saved: Saved; setSaved: (f: (s: Saved) => Saved) => void }) {
  const p = saved.profile;
  return (
    <section className="settings" aria-label="Your business and memory">
      <div>
        <h2>Your business</h2>
        <label>
          Your GSTIN
          <input value={p.gstin ?? ""} onChange={(e) => setSaved((s) => ({ ...s, profile: { ...s.profile, gstin: e.target.value.toUpperCase().trim() } }))} placeholder="07AAKCS4821M1ZY" />
        </label>
        <label>
          Approval limit (₹)
          <input type="number" value={p.approvalLimit ?? ""} onChange={(e) => setSaved((s) => ({ ...s, profile: { ...s.profile, approvalLimit: Number(e.target.value) || undefined } }))} />
        </label>
        <p className="hint">Invoices billed to another GSTIN, or split to stay under this limit, are flagged. The demo uses the fictional Sharma Kitchenware Pvt Ltd.</p>
      </div>
      <div>
        <h2>
          <Brain size={20} weight="duotone" aria-hidden="true" /> What Munim remembers
        </h2>
        {saved.memory.length === 0 ? (
          <p className="hint">Nothing yet. Munim learns each supplier's usual bank account and billing after an audit.</p>
        ) : (
          <ul className="memory">
            {saved.memory.map((m) => (
              <li key={m.gstin}>
                <b>{m.name}</b>
                <span>
                  {m.gstin} · {m.invoices} invoices · {inr(m.totalBilled)} · bank …{(m.bankAccount ?? "").slice(-4) || "—"}
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="hint">Stored only in this browser. A changed bank account is never learned automatically.</p>
        <button className="ghost" onClick={() => setSaved((s) => ({ ...s, memory: structuredClone(DEMO_MEMORY), profile: { ...PROFILE }, demoMemory: true }))}>
          <ArrowsClockwise size={16} aria-hidden="true" /> Reset to demo
        </button>
        <button className="ghost" onClick={() => setSaved((s) => ({ ...s, memory: [], demoMemory: false }))}>
          <Trash size={16} aria-hidden="true" /> Forget everything
        </button>
      </div>
    </section>
  );
}
