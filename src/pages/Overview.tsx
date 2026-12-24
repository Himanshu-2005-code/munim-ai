import { Lightning, ArrowRight, Robot, SealCheck, Warning, CurrencyInr, Files } from "@phosphor-icons/react";
import { addSamples, navigate, runAudit, useStore } from "../store";
import { inr } from "../lib/client";
import { VerdictStamp } from "../components/Results";

export function Overview() {
  const invoices = useStore((s) => s.invoices);
  const decisions = useStore((s) => s.decisions);
  const audits = useStore((s) => s.audits);
  const activity = useStore((s) => s.activity);
  const phase = useStore((s) => s.phase);

  if (!invoices.length)
    return (
      <div className="page">
        <section className="welcome">
          <h1>Your munim checks every GST invoice before you pay it.</h1>
          <p>Drop in supplier invoices. Seven agents read them, prove every rupee with GST rules, investigate anything odd, and line up what to pay, query or hold. Nothing is paid or learned without your confirmation.</p>
          <div className="welcome-cta">
            <button className="primary big" disabled={phase === "running"} onClick={async () => runAudit(await addSamples())}>
              <Lightning size={20} weight="fill" aria-hidden="true" /> Run the demo audit (9 sample invoices)
            </button>
            <button className="ghost big" onClick={() => navigate("/audit")}>
              Upload your own <ArrowRight size={18} aria-hidden="true" />
            </button>
          </div>
          <ol className="steps3">
            <li>
              <b>Capture</b>
              <span>PDFs, phone photos, or read an invoice out loud.</span>
            </li>
            <li>
              <b>Audit</b>
              <span>Reader, Checker, Investigator and Reporter agents, live.</span>
            </li>
            <li>
              <b>Decide</b>
              <span>Approve, ask the supplier to fix, or hold. Every decision logged.</span>
            </li>
          </ol>
        </section>
      </div>
    );

  const latest = new Map<string, (typeof invoices)[number]>();
  for (const r of invoices) latest.set(`${r.invoice.supplier.gstin}|${r.invoice.invoiceNumber}|${r.label}`, r);
  const list = [...latest.values()];
  const dec = (id: string) => decisions.find((d) => d.key === id);
  const holds = list.filter((r) => r.status === "hold" && !dec(r.id));
  const reviews = list.filter((r) => r.status === "review" && !dec(r.id));
  const tax = (r: (typeof list)[number]) => (r.invoice.totals.cgst ?? 0) + (r.invoice.totals.sgst ?? 0) + (r.invoice.totals.igst ?? 0);
  const itc = holds.reduce((a, r) => a + tax(r), 0);
  const approved = list.filter((r) => dec(r.id)?.decision === "pay").reduce((a, r) => a + (r.invoice.totals.grandTotal ?? 0), 0);
  const counts = { hold: list.filter((r) => r.status === "hold").length, review: list.filter((r) => r.status === "review").length, pass: list.filter((r) => r.status === "pass").length };
  const issues = new Map<string, number>();
  for (const r of list) for (const f of r.findings) if (f.severity !== "info") issues.set(f.title.replace(/^Lines? [\d, and]+: /, ""), (issues.get(f.title.replace(/^Lines? [\d, and]+: /, "")) ?? 0) + 1);
  const top = [...issues.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  const maxIssue = top[0]?.[1] ?? 1;
  const last = audits.at(-1);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Overview</h1>
          <p className="sub">{list.length} invoices audited across {audits.length} run{audits.length === 1 ? "" : "s"}</p>
        </div>
        {last && (
          <button className="ghost" onClick={() => navigate(`/reports/${last.id}`)}>
            Latest audit memo <ArrowRight size={16} aria-hidden="true" />
          </button>
        )}
      </div>
      <div className="kpis">
        <button className="kpi k-hold" onClick={() => navigate("/approvals")}>
          <Warning size={22} weight="duotone" aria-hidden="true" />
          <span className="kv">{holds.length}</span>
          <span className="kl">On hold, undecided</span>
        </button>
        <button className="kpi k-risk" onClick={() => navigate("/inbox?status=hold")}>
          <CurrencyInr size={22} weight="duotone" aria-hidden="true" />
          <span className="kv">{inr(Math.round(itc))}</span>
          <span className="kl">Input tax credit at risk</span>
        </button>
        <button className="kpi k-review" onClick={() => navigate("/inbox?status=review")}>
          <SealCheck size={22} weight="duotone" aria-hidden="true" />
          <span className="kv">{reviews.length}</span>
          <span className="kl">Need a quick check</span>
        </button>
        <button className="kpi k-pay" onClick={() => navigate("/reports")}>
          <Files size={22} weight="duotone" aria-hidden="true" />
          <span className="kv">{inr(approved)}</span>
          <span className="kl">Approved to pay</span>
        </button>
      </div>
      <div className="grid2">
        <section className="panel">
          <h2>Where invoices stand</h2>
          <div className="stack" role="img" aria-label={`${counts.hold} hold, ${counts.review} review, ${counts.pass} pass`}>
            {(["hold", "review", "pass"] as const).map((k) => counts[k] > 0 && <span key={k} className={`seg s-${k}`} style={{ flex: counts[k] }} />)}
          </div>
          <ul className="legend">
            {(["hold", "review", "pass"] as const).map((k) => (
              <li key={k}>
                <button className="link-plain" onClick={() => navigate(`/inbox?status=${k}`)}>
                  <i className={`sw s-${k}`} /> {k === "hold" ? "Hold" : k === "review" ? "Review" : "Pass"} <b>{counts[k]}</b>
                </button>
              </li>
            ))}
          </ul>
          {last && (
            <div className="last-run">
              <VerdictStamp verdict={last.report.verdict} />
              <p>
                <b>Last audit:</b> {last.report.headline}
                <br />
                <small>
                  {new Date(last.at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })} · {(last.durationMs / 1000).toFixed(1)}s · {last.report.usage.calls} model calls
                </small>
              </p>
            </div>
          )}
        </section>
        <section className="panel">
          <h2>Most common problems</h2>
          {top.length ? (
            <ul className="bars">
              {top.map(([t, n]) => (
                <li key={t}>
                  <span className="bl">{t}</span>
                  <span className="bb">
                    <i style={{ width: `${(n / maxIssue) * 100}%` }} />
                  </span>
                  <b>{n}</b>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">No problems found yet.</p>
          )}
        </section>
      </div>
      <section className="panel">
        <div className="panel-head">
          <h2>Recent activity</h2>
          <button className="ghost small" onClick={() => navigate("/audit")}>
            <Robot size={16} aria-hidden="true" /> New audit
          </button>
        </div>
        <ul className="activity">
          {[...activity].reverse().slice(0, 8).map((a) => (
            <li key={a.id}>
              <time>{new Date(a.at).toLocaleString("en-IN", { dateStyle: "short", timeStyle: "short" })}</time>
              {a.to ? (
                <button className="link-plain" onClick={() => navigate(a.to!)}>
                  {a.text}
                </button>
              ) : (
                <span>{a.text}</span>
              )}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
