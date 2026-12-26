import { riskFor } from "../lib/insights";
import { auditTrailPdf } from "../lib/trail";
import { useState } from "react";
import { UploadSimple, Lightning, Play, Stop, Trash, FilePdf, Microphone, ArrowRight, DownloadSimple, Printer, CheckCircle, ShieldCheck, Warning, Storefront, SealCheck, EnvelopeSimple } from "@phosphor-icons/react";
import { latestRecords, recordInfo, useSender, addFiles, addSamples, decide, navigate, removeDoc, runAudit, setRequest, stopAudit, useStore, bankKey, getState } from "../store";
import { SAMPLES } from "../../lib/samples";
import { validateTaxId as validateGstin } from "../../lib/tax";
import { money, reportMarkdown, saveFile, flag } from "../lib/client";
import { quickBooksCsv, spendBy, tallyXml, xeroCsv } from "../../lib/finance";
import { entitiesOf } from "../../lib/tax";
import { Columns, HBars } from "../ui/Charts";
import { AGENTS, AgentIcon } from "../components/AgentIcon";
import { Trace } from "../components/Trace";
import { DecisionBar, decisionsCsv } from "../components/Decide";
import { VerdictStamp } from "../components/Results";
import { HowItWorks } from "../components/HowItWorks";
import { StatusPill } from "./Inbox";
import type { AgentName } from "../../lib/schema";

/* ---------------- Audit room ---------------- */
export function AuditRoom() {
  const docs = useStore((s) => s.docs);
  const notes = useStore((s) => s.emailNotes);
  const events = useStore((s) => s.events);
  const phase = useStore((s) => s.phase);
  const error = useStore((s) => s.error);
  const audits = useStore((s) => s.audits);
  const [drag, setDrag] = useState(false);
  const model = events.find((e) => e.type === "run");
  const startedAt = model?.at ?? null;
  const active = new Set<AgentName>(),
    did = new Set<AgentName>();
  for (const e of events) if (e.type === "agent") (e.status === "done" ? did : active).add(e.agent);
  const report = events.find((e) => e.type === "report");
  const kb = Math.round(docs.reduce((a, d) => a + d.size, 0) / 1024);
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Audit room</h1>
          <p className="sub">Add invoices, then watch the agents work. Every step and tool call is shown.</p>
        </div>
        {phase === "running" ? (
          <button className="primary" onClick={stopAudit}>
            <Stop size={18} weight="fill" aria-hidden="true" /> Stop
          </button>
        ) : (
          <button className="primary" onClick={() => runAudit()} disabled={!docs.length}>
            <Play size={18} weight="fill" aria-hidden="true" /> Run audit{docs.length ? ` (${docs.length})` : ""}
          </button>
        )}
      </div>
      <div className="desk">
        <section className="ledger-sheet" aria-label="Documents">
          <h2>Documents</h2>
          <label
            className={`drop ${drag ? "over" : ""}`}
            onDragOver={(e) => (e.preventDefault(), setDrag(true))}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDrag(false);
              addFiles(e.dataTransfer.files);
            }}
          >
            <UploadSimple size={26} weight="duotone" aria-hidden="true" />
            <span>
              <b>Drop PDFs, phone photos or saved e-mails (.eml)</b>
              <small>Or click to choose · up to 10 · 3.8 MB in total · e-mails are checked for fraud signs too</small>
            </span>
            <input type="file" multiple accept="application/pdf,image/*,text/plain,.eml,message/rfc822" onChange={(e) => e.target.files && addFiles(e.target.files)} />
          </label>
          <button className="sample-btn" onClick={addSamples} disabled={phase === "running"}>
            <Lightning size={18} weight="fill" aria-hidden="true" /> Load 15 sample invoices from 6 countries (with planted problems)
          </button>
          {docs.length > 0 && (
            <ul className="doc-list">
              {docs.map((d, i) => {
                const s = SAMPLES.find((x) => x.id === d.id);
                return (
                  <li key={d.id}>
                    <span className="ln">{String(i + 1).padStart(2, "0")}</span>
                    {s ? <span className="flag" aria-hidden="true">{flag(s.country)}</span> : d.id.startsWith("v") ? <Microphone size={18} weight="duotone" aria-hidden="true" /> : <FilePdf size={18} weight="duotone" aria-hidden="true" />}
                    <span className="dn">
                      {s ? (
                        <a href={`/samples/${s.file}`} target="_blank" rel="noreferrer">
                          {s.title}
                        </a>
                      ) : (
                        <span className="dname">{d.name}</span>
                      )}
                      {s && <small>Planted: {s.plant}</small>}
                      {notes[d.id] && (
                        <small className="eml-note">
                          <EnvelopeSimple size={13} aria-hidden="true" /> From {notes[d.id].from || "unknown sender"}
                          {notes[d.id].warnings.map((w) => (
                            <span key={w.code} className="eml-warn" title={w.detail}>
                              <Warning size={13} weight="fill" aria-hidden="true" /> {w.title}
                            </span>
                          ))}
                        </small>
                      )}
                    </span>
                    <button className="icon" aria-label={`Remove ${d.name}`} onClick={() => removeDoc(d.id)} disabled={phase === "running"}>
                      <Trash size={16} aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {docs.length > 0 && <p className="meta">{kb} KB · {docs.length} document{docs.length === 1 ? "" : "s"}</p>}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
        </section>
        <section className="room" aria-label="Agent room">
          <div className="room-head">
            <h2>Agents</h2>
            {model && model.type === "run" && <span className="model">{model.model}</span>}
          </div>
          <ul className="crew">
            {(Object.keys(AGENTS) as AgentName[]).map((a) => (
              <li key={a} className={`${active.has(a) && phase === "running" && !did.has(a) ? "busy" : ""} ${did.has(a) ? "did" : ""}`}>
                <AgentIcon name={a} size={22} />
                <span>
                  <b>{a}</b>
                  <small>{AGENTS[a].kind === "code" ? "code" : "AI"}</small>
                </span>
              </li>
            ))}
          </ul>
          <Trace events={events} startedAt={startedAt} />
          {report && report.type === "report" && phase === "done" && (
            <div className="room-done">
              <VerdictStamp verdict={report.report.verdict} />
              <div>
                <b>{report.report.headline}</b>
                <div className="room-links">
                  <button className="primary small" onClick={() => navigate("/approvals")}>
                    Review decisions <ArrowRight size={16} aria-hidden="true" />
                  </button>
                  <button className="ghost small" onClick={() => navigate(`/reports/${audits.at(-1)?.id ?? ""}`)}>
                    Audit memo
                  </button>
                </div>
              </div>
            </div>
          )}
        </section>
      </div>
      <HowItWorks />
    </div>
  );
}

/* ---------------- Approvals queue ---------------- */
export function Approvals() {
  const invoices = useStore((s) => s.invoices);
  const decisions = useStore((s) => s.decisions);
  const sender = useSender();
  const request = useStore((s) => s.request);
  const open = invoices.filter((r) => r.status !== "pass" && !decisions.some((d) => d.key === r.id)).sort((a, b) => (a.status === b.status ? 0 : a.status === "hold" ? -1 : 1));
  const ready = invoices.filter((r) => r.status === "pass" && !decisions.some((d) => d.key === r.id));
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Approvals</h1>
          <p className="sub">Exceptions first. Paying anything Vouch flagged needs a reason, and every decision is logged.</p>
        </div>
      </div>
      {!invoices.length ? (
        <div className="empty-state">
          <SealCheck size={48} weight="duotone" aria-hidden="true" />
          <h2>Nothing to approve yet</h2>
          <p>Run an audit to fill this queue.</p>
          <button className="primary" onClick={() => navigate("/audit")}>
            Start an audit
          </button>
        </div>
      ) : (
        <>
          <h2 className="qh">
            Needs your decision <em>{open.length}</em>
          </h2>
          {open.length === 0 && <p className="ok-note">All flagged invoices have a decision.</p>}
          <div className="queue">
            {open.map((r) => {
              const top = r.findings.filter((f) => f.severity !== "info").slice(0, 3);
              return (
                <article key={r.id} className={`qcard st-${r.status}`}>
                  <header>
                    <StatusPill s={r.status} />
                    <button className="link-plain qtitle" onClick={() => navigate(`/inbox/${encodeURIComponent(r.id)}`)}>
                      {r.invoice.supplier.name}
                    </button>
                    <span className="amt">{money(r.invoice.totals.grandTotal, r.invoice.currency ?? "USD")}</span>
                  </header>
                  <p className="sub">
                    {r.invoice.invoiceNumber} · {r.invoice.invoiceDate}
                  </p>
                  <ul className="qissues">
                    {top.map((f, i) => (
                      <li key={i} className={`sev-${f.severity}`}>
                        {f.severity === "error" ? <Warning size={14} weight="fill" aria-hidden="true" /> : <ShieldCheck size={14} weight="fill" aria-hidden="true" />} {f.title}
                      </li>
                    ))}
                  </ul>
                  <DecisionBar id={r.id} label={r.label} inv={r.invoice} status={r.status} findings={r.findings} current={undefined} from={sender} onDecide={decide} openRequest={request?.id === r.id ? request.kind : null} clearRequest={() => setRequest(null)} />
                </article>
              );
            })}
          </div>
          {ready.length > 0 && (
            <>
              <h2 className="qh">
                Passed, ready to approve <em>{ready.length}</em>
              </h2>
              <div className="queue">
                {ready.map((r) => (
                  <article key={r.id} className="qcard st-pass">
                    <header>
                      <StatusPill s="pass" />
                      <button className="link-plain qtitle" onClick={() => navigate(`/inbox/${encodeURIComponent(r.id)}`)}>
                        {r.invoice.supplier.name}
                      </button>
                      <span className="amt">{money(r.invoice.totals.grandTotal, r.invoice.currency ?? "USD")}</span>
                    </header>
                    <p className="sub">{r.invoice.invoiceNumber} · no problems found</p>
                    <DecisionBar id={r.id} label={r.label} inv={r.invoice} status="pass" findings={r.findings} current={undefined} from={sender} onDecide={decide} />
                  </article>
                ))}
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}

/* ---------------- Suppliers ---------------- */
function RiskBadge({ taxId }: { taxId: string }) {
  const st = useStore((s) => s);
  const r = riskFor(taxId, st);
  return (
    <span className={`risk-badge risk-${r.level}`} title={r.factors.map((f) => `${f.title} (+${f.points})`).join("\n") || "Nothing worrying"}>
      {r.score} <small>{r.level}</small>
    </span>
  );
}

export function Suppliers() {
  const memory = useStore((s) => s.memory);
  const invoices = useStore((s) => s.invoices);
  const state = useStore((s) => s);
  const sorted = [...memory].sort((a, b) => riskFor(b.taxId, state).score - riskFor(a.taxId, state).score);
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Suppliers</h1>
          <p className="sub">What Vouch remembers about each supplier, riskiest first. The risk score is computed by code from their tax number, bank accounts, bills and audit results.</p>
        </div>
      </div>
      {!memory.length ? (
        <div className="empty-state">
          <Storefront size={48} weight="duotone" aria-hidden="true" />
          <h2>No suppliers yet</h2>
          <p>Vouch learns suppliers from your audits.</p>
        </div>
      ) : (
        <div className="table-card" tabIndex={0} role="region" aria-label="Table">
          <table className="itable">
            <thead>
              <tr>
                <th>Supplier</th>
                <th>Tax number</th>
                <th className="num">Invoices</th>
                <th className="num">Billed</th>
                <th>Bank account</th>
                <th>Open issues</th>
                <th className="num">Risk</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((m) => {
                const v = validateGstin(m.taxId);
                const recs = invoices.filter((r) => r.invoice.supplier.taxId?.toUpperCase() === m.taxId);
                const issues = recs.filter((r) => r.status === "hold").length;
                return (
                  <tr key={m.taxId} className="clickable" onClick={() => navigate(`/suppliers/${m.taxId}`)}>
                    <td>
                      <b>
                        <span className="flag" aria-hidden="true">{flag(v.country)}</span> {m.name}
                      </b>
                      <small>
                        {v.label}
                        {v.state ? ` · ${v.state}` : v.entity ? ` · ${v.entity}` : ""}
                      </small>
                    </td>
                    <td className="mono">
                      {m.taxId} {v.valid ? <CheckCircle size={14} weight="fill" className="okc" aria-label="valid tax number" /> : <Warning size={14} weight="fill" className="badc" aria-label="invalid tax number" />}
                    </td>
                    <td className="num">{m.invoices}</td>
                    <td className="num">{money(m.totalBilled, m.currency ?? "USD")}</td>
                    <td className="mono">…{(m.bankAccount ?? "").slice(-4) || "—"}</td>
                    <td>{issues ? <span className="issues i-hold">{issues} on hold</span> : <span className="muted">None</span>}</td>
                    <td className="num">
                      <RiskBadge taxId={m.taxId} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function SupplierDetail({ taxId }: { taxId: string }) {
  const memory = useStore((s) => s.memory);
  const invoices = useStore((s) => s.invoices);
  const confirmed = useStore((s) => s.confirmedBanks);
  const m = memory.find((x) => x.taxId === taxId);
  const recs = invoices.filter((r) => r.invoice.supplier.taxId?.toUpperCase() === taxId);
  const v = validateGstin(taxId);
  const accounts = [...new Set(recs.map((r) => r.invoice.bankAccount).filter(Boolean))] as string[];
  return (
    <div className="page">
      <button className="ghost small" onClick={() => navigate("/suppliers")}>
        ← Suppliers
      </button>
      <div className="page-head">
        <div>
          <h1>{m?.name ?? recs[0]?.invoice.supplier.name ?? taxId}</h1>
          <p className="sub mono">
            {flag(v.country)} {taxId} · {v.label}
            {v.state ? ` · ${v.state}` : ""}
            {v.entity ? ` · ${v.entity}` : ""}
          </p>
        </div>
      </div>
      <div className="kpis">
        <div className="kpi">
          <span className="kv">{m?.invoices ?? recs.length}</span>
          <span className="kl">Invoices seen</span>
        </div>
        <div className="kpi">
          <span className="kv">{money(m?.totalBilled ?? 0, m?.currency ?? recs[0]?.invoice.currency ?? "USD")}</span>
          <span className="kl">Total billed</span>
        </div>
        <div className="kpi">
          <span className="kv mono">…{(m?.bankAccount ?? "").slice(-4) || "—"}</span>
          <span className="kl">Trusted bank account</span>
        </div>
        <div className="kpi">
          <span className="kv">{v.valid ? "Valid" : "Invalid"}</span>
          <span className="kl">{v.label} check</span>
        </div>
      </div>
      <RiskPanel taxId={taxId} />
      {accounts.length > 1 && (
        <section className="panel warn-panel">
          <h2>
            <Warning size={20} weight="fill" aria-hidden="true" /> More than one bank account
          </h2>
          <ul>
            {accounts.map((a) => (
              <li key={a} className="mono">
                …{a.slice(-4)} {a === m?.bankAccount ? "(trusted)" : confirmed.some((c) => c.endsWith(a.replace(/\D/g, ""))) ? "(verified by you)" : "(not verified)"}
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="panel">
        <h2>Invoices</h2>
        <ul className="srows">
          {recs.map((r) => (
            <li key={r.id}>
              <StatusPill s={r.status} />
              <button className="link-plain" onClick={() => navigate(`/inbox/${encodeURIComponent(r.id)}`)}>
                {r.invoice.invoiceNumber} · {r.invoice.invoiceDate}
              </button>
              <span className="amt">{money(r.invoice.totals.grandTotal, r.invoice.currency ?? "USD")}</span>
              <span className="mono muted">bank …{(r.invoice.bankAccount ?? "").slice(-4) || "—"}{confirmed.includes(bankKey(r.invoice)) ? " ✓" : ""}</span>
            </li>
          ))}
          {!recs.length && <li className="muted">Known from earlier records only.</li>}
        </ul>
      </section>
    </div>
  );
}

function RiskPanel({ taxId }: { taxId: string }) {
  const st = useStore((s) => s);
  const r = riskFor(taxId, st);
  return (
    <section className={`panel risk-panel risk-${r.level}`} aria-label="Supplier risk">
      <div className="risk-head">
        <div className="risk-dial" role="img" aria-label={`Risk ${r.score} out of 100, ${r.level}`} style={{ ["--p" as string]: `${r.score}` }}>
          <span>{r.score}</span>
        </div>
        <div>
          <h2>Supplier risk: {r.level}</h2>
          <p className="muted">Computed by code, not AI. Each point below can be checked.</p>
        </div>
      </div>
      {r.factors.length ? (
        <ul className="risk-factors">
          {r.factors.map((f) => (
            <li key={f.id}>
              <b>
                +{f.points} · {f.title}
              </b>
              <span>{f.detail}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p>Nothing worrying: valid tax number, the same bank account, no held or duplicate bills.</p>
      )}
    </section>
  );
}

/* ---------------- Reports ---------------- */
export function Reports() {
  const audits = useStore((s) => s.audits);
  const decisions = useStore((s) => s.decisions);
  const state = useStore((s) => s);
  const list = latestRecords(state.invoices);
  const home = state.profile.homeCurrency ?? "USD";
  const info = new Map(list.map((r) => [r.id, recordInfo(r, state)]));
  const approved = list.filter((r) => decisions.some((d) => d.key === r.id && d.decision === "pay"));
  const scope = approved.length ? approved : list;
  const items = scope.map((r) => ({ inv: r.invoice, due: info.get(r.id)!.due }));
  const bySupplier = spendBy(list, (r) => r.invoice.supplier.name ?? "?", (r) => info.get(r.id)!.totalHome).slice(0, 8);
  const byMonth = spendBy(list, (r) => (r.invoice.invoiceDate ?? "????-??").slice(0, 7), (r) => info.get(r.id)!.totalHome).sort((a, b) => a.key.localeCompare(b.key));
  const india = list.filter((r) => info.get(r.id)!.region?.id === "IN");
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Reports</h1>
          <p className="sub">Exports for your ledger, spend analytics, audit memos and the decision log.</p>
        </div>
      </div>
      {list.length > 0 && (
        <>
          <section className="panel">
            <div className="panel-head">
              <h2>Send to your accounting system</h2>
              <span className="muted small">{approved.length ? `${approved.length} approved invoices` : `All ${list.length} invoices (none approved yet)`}</span>
            </div>
            <div className="export-grid">
              <button className="export-card" onClick={() => saveFile("vouch-quickbooks-bills.csv", quickBooksCsv(items), "text/csv")}>
                <b>QuickBooks</b>
                <small>Bills import (CSV)</small>
              </button>
              <button className="export-card" onClick={() => saveFile("vouch-xero-bills.csv", xeroCsv(items), "text/csv")}>
                <b>Xero</b>
                <small>Bills import (CSV)</small>
              </button>
              <button className="export-card" disabled={!india.length} onClick={() => saveFile("vouch-tally-purchases.xml", tallyXml(india.filter((r) => scope.includes(r)).map((r) => ({ inv: r.invoice })), entitiesOf(state.profile).find((e) => e.country === "IN")?.name ?? "Company"), "application/xml")}>
                <b>Tally Prime</b>
                <small>{india.length ? "Purchase vouchers (XML)" : "For Indian companies"}</small>
              </button>
              <button
                className="export-card"
                disabled={!list.length}
                onClick={async () => {
                  const blob = await auditTrailPdf(getState());
                  const a = document.createElement("a");
                  a.href = URL.createObjectURL(blob);
                  a.download = `vouch-audit-trail-${new Date().toISOString().slice(0, 10)}.pdf`;
                  a.click();
                  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
                }}
              >
                <b>Audit trail (PDF)</b>
                <small>Every invoice, check and decision, with fingerprinted decisions</small>
              </button>
              <button className="export-card" onClick={() => saveFile("vouch-decisions.csv", decisionsCsv(decisions), "text/csv")} disabled={!decisions.length}>
                <b>Decision log</b>
                <small>Audit trail (CSV)</small>
              </button>
            </div>
          </section>
          <div className="grid2">
            <section className="panel">
              <h2>Top suppliers by spend</h2>
              <HBars title={`Spend by supplier in ${home}`} format={(n) => money(n, home, { compact: n >= 100000 })} data={bySupplier.map((x) => ({ label: x.key, value: x.total }))} />
            </section>
            <section className="panel">
              <h2>Spend by invoice month</h2>
              <Columns title={`Spend by month in ${home}`} format={(n) => money(n, home)} data={byMonth.map((x) => ({ label: x.key, value: x.total }))} height={140} />
            </section>
          </div>
        </>
      )}
      <section className="panel">
        <h2>Audit runs</h2>
        {!audits.length ? (
          <p className="muted">No audits yet.</p>
        ) : (
          <div className="table-card flat" tabIndex={0} role="region" aria-label="Table">
            <table className="itable">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Verdict</th>
                  <th className="num">Invoices</th>
                  <th className="num">Tax at risk</th>
                  <th className="num">Time</th>
                  <th className="num">Cost</th>
                </tr>
              </thead>
              <tbody>
                {[...audits].reverse().map((a) => (
                  <tr key={a.id} className="clickable" onClick={() => navigate(`/reports/${a.id}`)}>
                    <td>{new Date(a.at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</td>
                    <td>
                      <span className={`pill p-${a.report.verdict === "clear" ? "pass" : a.report.verdict}`}>{a.report.verdict.toUpperCase()}</span>
                    </td>
                    <td className="num">{a.report.perInvoice.length}</td>
                    <td className="num">{money(a.report.taxAtRisk, a.report.currency ?? "USD")}</td>
                    <td className="num">{(a.durationMs / 1000).toFixed(1)}s</td>
                    <td className="num">${a.report.usage.costUsd.toFixed(4)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <section className="panel">
        <div className="panel-head">
          <h2>Decision log</h2>
          <button className="ghost small" disabled={!decisions.length} onClick={() => saveFile("vouch-decisions.csv", decisionsCsv(decisions), "text/csv")}>
            <DownloadSimple size={16} aria-hidden="true" /> Export CSV
          </button>
        </div>
        {!decisions.length ? (
          <p className="muted">Approvals, queries and holds appear here with time and reason.</p>
        ) : (
          <div className="table-card flat" tabIndex={0} role="region" aria-label="Table">
            <table className="itable log-table">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Supplier</th>
                  <th>Invoice</th>
                  <th className="num">Amount</th>
                  <th>Vouch said</th>
                  <th>Decision</th>
                  <th>Reason</th>
                </tr>
              </thead>
              <tbody>
                {[...decisions].reverse().map((d) => (
                  <tr key={d.key + d.at}>
                    <td>{new Date(d.at).toLocaleString("en-IN", { dateStyle: "short", timeStyle: "short" })}</td>
                    <td>{d.supplier}</td>
                    <td>{d.number}</td>
                    <td className="num">{money(d.amount, d.currency ?? "USD")}</td>
                    <td>
                      <span className={`pill p-${d.auditStatus}`}>{d.auditStatus}</span>
                    </td>
                    <td>
                      <span className={`dchip d-${d.decision}`}>{d.decision === "pay" ? "Approved" : d.decision === "query" ? "Queried" : "Held"}</span>
                    </td>
                    <td>{d.reason ?? ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

export function ReportDetail({ id }: { id: string }) {
  const audit = useStore((s) => s.audits.find((a) => a.id === id));
  const invoices = useStore((s) => s.invoices);
  if (!audit)
    return (
      <div className="page">
        <p>Report not found.</p>
        <button className="ghost" onClick={() => navigate("/reports")}>
          Back to reports
        </button>
      </div>
    );
  const recs = invoices.filter((r) => r.auditId === id);
  const r = audit.report;
  const md = () => reportMarkdown(r, recs.flatMap((x) => x.findings), Object.fromEntries(recs.map((x) => [x.label, x.invoice])));
  return (
    <div className="page memo-page">
      <div className="detail-nav no-print">
        <button className="ghost small" onClick={() => navigate("/reports")}>
          ← Reports
        </button>
        <span className="spacer" />
        <button
          className="ghost small"
          onClick={() => saveFile(`vouch-audit-${id}.md`, md(), "text/markdown")}
        >
          <DownloadSimple size={16} aria-hidden="true" /> Download memo
        </button>
        <button className="ghost small" onClick={() => window.print()}>
          <Printer size={16} aria-hidden="true" /> Print
        </button>
      </div>
      <article className="memo">
        <header className="memo-head">
          <VerdictStamp verdict={r.verdict} />
          <div>
            <p className="eyebrowless">Audit {id} · {new Date(audit.at).toLocaleString("en-IN", { dateStyle: "long", timeStyle: "short" })}</p>
            <h1>{r.headline}</h1>
            <p>{r.summary}</p>
          </div>
        </header>
        <dl className="figures">
          <div>
            <dt>Tax at risk</dt>
            <dd className="risk">{money(r.taxAtRisk, r.currency ?? "USD")}</dd>
          </div>
          <div>
            <dt>Invoices</dt>
            <dd>
              {r.perInvoice.filter((p) => p.status === "hold").length} hold · {r.perInvoice.filter((p) => p.status === "review").length} review · {r.perInvoice.filter((p) => p.status === "pass").length} pass
            </dd>
          </div>
          <div>
            <dt>Run</dt>
            <dd>
              {(audit.durationMs / 1000).toFixed(1)}s · {r.usage.calls} model calls · ${r.usage.costUsd.toFixed(4)}
            </dd>
          </div>
        </dl>
        {r.actions.length > 0 && (
          <>
            <h2>Do this next</h2>
            <ol>
              {r.actions.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ol>
          </>
        )}
        <h2>Invoices</h2>
        <ul className="srows">
          {r.perInvoice.map((p) => {
            const rec = recs.find((x) => x.label === p.invoice);
            return (
              <li key={p.invoice}>
                <StatusPill s={p.status} />
                <button className="link-plain" onClick={() => rec && navigate(`/inbox/${encodeURIComponent(rec.id)}`)}>
                  {rec?.invoice.supplier.name ?? p.invoice} · {rec?.invoice.invoiceNumber}
                </button>
                <span className="muted">{p.reason}</span>
              </li>
            );
          })}
        </ul>
        <p className="muted small">Model: {audit.model}</p>
      </article>
    </div>
  );
}
