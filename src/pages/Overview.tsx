import { Lightning, ArrowRight, Warning, CurrencyCircleDollar, SealCheck, Wallet, Globe, Percent } from "@phosphor-icons/react";
import { addSamples, fmtHome, latestRecords, navigate, payBlocker, recordInfo, runAudit, useStore } from "../store";
import { flag, localToday, money } from "../lib/client";
import { VerdictStamp } from "../components/Results";
import { Hero3D } from "../three/Hero3D";
import { CountUp } from "../ui/CountUp";
import { Columns, HBars, Ring } from "../ui/Charts";
import { cashForecast, discountOf, spendBy } from "../../lib/finance";
import { REGIONS } from "../../lib/tax";

export function Overview() {
  const state = useStore((s) => s);
  const { invoices, decisions, audits, activity, phase, fx, paid } = state;
  const home = state.profile.homeCurrency ?? "USD";
  const H = (n: number) => money(n, home, { compact: n >= 100000 });

  if (!invoices.length)
    return (
      <div className="page">
        <section className="hero">
          <div className="hero-3d">
            <Hero3D />
          </div>
          <div className="hero-copy">
            <h1>Every invoice, checked before you pay.</h1>
            <p>
              Drop in supplier invoices from any country. Seven agents read them, prove every number against local tax rules, match them to your purchase orders, and line up what to pay, query or hold. Nothing is paid or learned without your say-so.
            </p>
            <div className="hero-cta">
              <button className="primary big" disabled={phase === "running"} onClick={async () => runAudit(await addSamples())}>
                <Lightning size={20} weight="fill" aria-hidden="true" /> Run the demo: 15 invoices, 6 countries
              </button>
              <button className="ghost big" onClick={() => navigate("/audit")}>
                Upload your own <ArrowRight size={18} aria-hidden="true" />
              </button>
            </div>
            <ul className="region-strip" aria-label="Tax rules built in">
              {REGIONS.map((r) => (
                <li key={r.id} title={`${r.name}: ${r.taxName}, ${r.idLabel}`}>
                  <span aria-hidden="true">{flag(r.id === "EU" ? "EU" : r.countries[0])}</span> {r.id === "EU" ? "EU" : r.name} <small>{r.taxName}</small>
                </li>
              ))}
            </ul>
          </div>
        </section>
        <ol className="steps3">
          <li>
            <b>Capture</b>
            <span>PDFs, phone photos, or read an invoice out loud in English, Hindi and more.</span>
          </li>
          <li>
            <b>Audit</b>
            <span>Reader, Checker, Matcher, Investigator and Reporter agents, live, with every tool call shown.</span>
          </li>
          <li>
            <b>Decide and pay</b>
            <span>Approve, query or hold; build a payment run, take early-payment discounts, export to your bank or ledger.</span>
          </li>
        </ol>
      </div>
    );

  const today = localToday();
  const list = latestRecords(invoices);
  const info = new Map(list.map((r) => [r.id, recordInfo(r, state)]));
  const dec = (id: string) => decisions.find((d) => d.key === id);
  const holds = list.filter((r) => r.status === "hold" && !dec(r.id));
  const toDecide = list.filter((r) => !dec(r.id));
  const taxAtRisk = holds.reduce((a, r) => a + info.get(r.id)!.taxHome, 0);
  const unpaid = list.filter((r) => !paid[r.id] && dec(r.id)?.decision !== "hold" && r.status !== "hold");
  const week = new Date(Date.parse(today) + 7 * 86400000).toISOString().slice(0, 10);
  const dueWeek = unpaid.filter((r) => (info.get(r.id)!.due ?? "9999") <= week);
  const discounts = unpaid.map((r) => ({ r, d: discountOf(r.invoice) })).filter((x) => x.d && x.d.by >= today && !payBlocker(x.r, state)?.startsWith("On hold"));
  const discountTotal = discounts.reduce((a, x) => a + info.get(x.r.id)!.totalHome * (x.d!.percent / 100), 0);
  const counts = { hold: list.filter((r) => r.status === "hold").length, review: list.filter((r) => r.status === "review").length, pass: list.filter((r) => r.status === "pass").length };
  const forecast = cashForecast(
    unpaid.map((r) => ({ id: r.id, inv: r.invoice, currency: info.get(r.id)!.currency, amount: info.get(r.id)!.total, due: info.get(r.id)!.due })),
    today,
    fx,
    home,
    6,
  );
  const byCountry = spendBy(list, (r) => info.get(r.id)!.supplierCountry ?? "??", (r) => info.get(r.id)!.totalHome).slice(0, 6);
  const issues = new Map<string, number>();
  for (const r of list)
    for (const f of r.findings)
      if (f.severity !== "info") {
        const k = f.title.replace(/^Lines? [\d, and]+: /, "");
        issues.set(k, (issues.get(k) ?? 0) + 1);
      }
  const top = [...issues.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  const last = audits.at(-1);

  return (
    <div className="page">
      <section className="hero hero-slim">
        <div className="hero-3d">
          <Hero3D compact />
        </div>
        <div className="hero-copy">
          <p className="hello">{state.profile.name ?? "Your business"}</p>
          <h1>{toDecide.length ? `${toDecide.length} invoice${toDecide.length === 1 ? "" : "s"} need your decision` : "All caught up"}</h1>
          <p className="sub">
            {list.length} invoices in {new Set(list.map((r) => info.get(r.id)!.currency)).size} currencies · totals in {home} · {fx.source.includes("live") ? `live ECB rates, ${fx.date}` : "approximate rates"}
          </p>
          <div className="hero-cta">
            <button className="primary" onClick={() => navigate("/approvals")}>
              Review decisions <ArrowRight size={16} aria-hidden="true" />
            </button>
            <button className="ghost" onClick={() => navigate("/payments")}>
              Plan payments
            </button>
          </div>
        </div>
      </section>

      <div className="kpis">
        <button className="kpi k-hold" onClick={() => navigate("/inbox?status=hold")}>
          <Warning size={22} weight="duotone" aria-hidden="true" />
          <span className="kv">
            <CountUp value={holds.length} format={(n) => String(n)} />
          </span>
          <span className="kl">On hold, undecided</span>
        </button>
        <button className="kpi k-risk" onClick={() => navigate("/tax")}>
          <CurrencyCircleDollar size={22} weight="duotone" aria-hidden="true" />
          <span className="kv">
            <CountUp value={Math.round(taxAtRisk)} format={H} />
          </span>
          <span className="kl">Tax you could lose</span>
        </button>
        <button className="kpi k-review" onClick={() => navigate("/payments")}>
          <Wallet size={22} weight="duotone" aria-hidden="true" />
          <span className="kv">
            <CountUp value={dueWeek.length} format={(n) => String(n)} />
          </span>
          <span className="kl">Due in the next 7 days</span>
        </button>
        <button className="kpi k-pay" onClick={() => navigate("/payments")}>
          <Percent size={22} weight="duotone" aria-hidden="true" />
          <span className="kv">
            <CountUp value={Math.round(discountTotal)} format={H} />
          </span>
          <span className="kl">Early-payment discounts open</span>
        </button>
      </div>

      <div className="grid3">
        <section className="panel">
          <h2>Where invoices stand</h2>
          <div className="ring-wrap">
            <Ring
              title="Invoices by audit result"
              parts={[
                { label: "Hold", value: counts.hold, cls: "s-hold" },
                { label: "Review", value: counts.review, cls: "s-review" },
                { label: "Pass", value: counts.pass, cls: "s-pass" },
              ]}
              center={
                <>
                  <b>{list.length}</b>
                  <small>invoices</small>
                </>
              }
            />
            <ul className="legend vertical">
              {(["hold", "review", "pass"] as const).map((k) => (
                <li key={k}>
                  <button className="link-plain" onClick={() => navigate(`/inbox?status=${k}`)}>
                    <i className={`sw s-${k}`} /> {k === "hold" ? "Hold" : k === "review" ? "Review" : "Pass"} <b>{counts[k]}</b>
                  </button>
                </li>
              ))}
            </ul>
          </div>
          {last && (
            <div className="last-run">
              <VerdictStamp verdict={last.report.verdict} />
              <p>
                <b>Last audit:</b> {last.report.headline}
                <br />
                <small>
                  {(last.durationMs / 1000).toFixed(1)}s · {last.report.usage.calls} model calls
                </small>
              </p>
            </div>
          )}
        </section>
        <section className="panel span2">
          <div className="panel-head">
            <h2>Cash going out, next 6 weeks</h2>
            <span className="muted small">in {home}</span>
          </div>
          <Columns title={`Payments due per week in ${home}`} format={(n) => money(n, home)} data={forecast.map((w) => ({ label: w.week === 0 ? "This wk" : `+${w.week} wk`, value: w.total, hint: `${w.count} invoice${w.count === 1 ? "" : "s"}, from ${w.start}` }))} />
        </section>
      </div>

      <div className="grid2">
        <section className="panel">
          <h2>
            <Globe size={18} weight="duotone" aria-hidden="true" /> Spend by supplier country
          </h2>
          <HBars title={`Spend by supplier country in ${home}`} format={H} data={byCountry.map((c) => ({ label: `${flag(c.key)} ${c.key}`, value: c.total }))} />
        </section>
        <section className="panel">
          <h2>Most common problems</h2>
          {top.length ? (
            <ul className="bars">
              {top.map(([t, n]) => (
                <li key={t}>
                  <span className="bl">{t}</span>
                  <span className="bb">
                    <i style={{ width: `${(n / (top[0]?.[1] ?? 1)) * 100}%` }} />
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
          <h2>
            <SealCheck size={18} weight="duotone" aria-hidden="true" /> Recent activity
          </h2>
          <span className="muted small">Approved so far: {fmtHome(list.filter((r) => dec(r.id)?.decision === "pay").reduce((a, r) => a + info.get(r.id)!.totalHome, 0))}</span>
        </div>
        <ul className="activity">
          {[...activity].reverse().slice(0, 8).map((a) => (
            <li key={a.id}>
              <time>{new Date(a.at).toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" })}</time>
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
