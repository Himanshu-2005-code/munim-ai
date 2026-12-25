import { useState } from "react";
import { Wallet, Percent, Lock, DownloadSimple, CheckCircle, Bank, X, CalendarBlank } from "@phosphor-icons/react";
import { cancelRun, createPaymentRun, fmtHome, latestRecords, markRunPaid, navigate, payBlocker, recordInfo, useStore, type InvoiceRecord } from "../store";
import { flag, localToday, money, saveFile } from "../lib/client";
import { bucketOf, cashForecast, discountApr, discountOf, daysBetween, paymentCsv, sepaXml, type PayBucket, type PaymentLine } from "../../lib/finance";
import { entitiesOf } from "../../lib/tax";
import { Columns } from "../ui/Charts";
import { CountUp } from "../ui/CountUp";

const BUCKET: Record<PayBucket, string> = { overdue: "Overdue", "this-week": "Due this week", "next-week": "Due next week", later: "Later", "no-date": "No due date" };

export function Payments() {
  const state = useStore((s) => s);
  const { invoices, paid, runs, fx, profile } = state;
  const home = profile.homeCurrency ?? "USD";
  const today = localToday();
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [date, setDate] = useState(today);
  const [takeDisc, setTakeDisc] = useState(true);

  const list = latestRecords(invoices).filter((r) => !paid[r.id]);
  const rows = list
        .map((r) => {
          const info = recordInfo(r, state);
          const disc = discountOf(r.invoice);
          return { r, info, block: payBlocker(r, state), disc: disc && disc.by >= date ? disc : null, bucket: bucketOf(info.due, today) };
        })
        .sort((a, b) => (a.info.due ?? "9999").localeCompare(b.info.due ?? "9999"));
  const ready = rows.filter((x) => !x.block);
  const blocked = rows.filter((x) => x.block);
  const picked = ready.filter((x) => sel.has(x.r.id));
  const discounts = rows.filter((x) => x.disc && !x.block?.startsWith("On hold") && x.block !== "Duplicate");
  const discountHome = discounts.reduce((a, x) => a + (x.disc!.amount / (x.info.total || 1)) * x.info.totalHome, 0);
  const totals: Record<string, number> = {};
  for (const x of picked) totals[x.info.currency] = (totals[x.info.currency] ?? 0) + x.info.total - (takeDisc && x.disc ? x.disc.amount : 0);
  const pickedHome = picked.reduce((a, x) => a + x.info.totalHome - (takeDisc && x.disc ? (x.disc.amount / (x.info.total || 1)) * x.info.totalHome : 0), 0);
  const forecast = cashForecast(
    rows.filter((x) => !x.block?.startsWith("On hold")).map((x) => ({ id: x.r.id, inv: x.r.invoice, currency: x.info.currency, amount: x.info.total, due: x.info.due })),
    today,
    fx,
    home,
    8,
  );

  function create() {
    if (!picked.length) return;
    const disc = Object.fromEntries(picked.filter((x) => takeDisc && x.disc).map((x) => [x.r.id, x.disc!.amount]));
    const summary = Object.entries(totals)
      .map(([c, v]) => money(v, c))
      .join(" + ");
    if (!confirm(`Create a payment run for ${picked.length} invoice${picked.length === 1 ? "" : "s"} on ${date}: ${summary}? Vouch prepares the bank files; it never moves money itself.`)) return;
    const run = createPaymentRun(
      picked.map((x) => x.r.id),
      date,
      disc,
    );
    const lines: PaymentLine[] = picked.map((x) => ({ id: x.r.id, supplier: x.r.invoice.supplier.name ?? "Supplier", invoiceNumber: x.r.invoice.invoiceNumber ?? "", currency: x.info.currency, amount: x.info.total, account: x.r.invoice.bankAccount, bankCode: x.r.invoice.bankCode, discount: disc[x.r.id] }));
    saveFile(`${run.id}.csv`, paymentCsv(lines, date), "text/csv");
    const eurEntity = entitiesOf(profile).find((e) => e.currency === "EUR");
    if (lines.some((l) => l.currency === "EUR") && eurEntity) {
      const s = sepaXml(lines, eurEntity, date, run.id);
      if (s.count) saveFile(`${run.id}-sepa.xml`, s.xml, "application/xml");
    }
    setSel(new Set());
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Payments</h1>
          <p className="sub">Plan what to pay and when. Vouch prepares bank files; you send them from your bank.</p>
        </div>
      </div>
      {!latestRecords(invoices).length ? (
        <div className="empty-state">
          <Wallet size={48} weight="duotone" aria-hidden="true" />
          <h2>Nothing to pay yet</h2>
          <p>Audit and approve invoices, and they line up here by due date.</p>
          <button className="primary" onClick={() => navigate("/audit")}>
            Start an audit
          </button>
        </div>
      ) : (
        <>
          <div className="kpis">
            <div className="kpi">
              <Wallet size={22} weight="duotone" aria-hidden="true" />
              <span className="kv">
                <CountUp value={ready.length} format={(n) => String(n)} />
              </span>
              <span className="kl">Approved and ready to pay</span>
            </div>
            <div className="kpi k-hold">
              <CalendarBlank size={22} weight="duotone" aria-hidden="true" />
              <span className="kv">
                <CountUp value={rows.filter((x) => x.bucket === "overdue").length} format={(n) => String(n)} />
              </span>
              <span className="kl">Overdue</span>
            </div>
            <div className="kpi k-pay">
              <Percent size={22} weight="duotone" aria-hidden="true" />
              <span className="kv">
                <CountUp value={Math.round(discountHome)} format={(n) => money(n, home)} />
              </span>
              <span className="kl">Discounts you can still take</span>
            </div>
            <div className="kpi">
              <Lock size={22} weight="duotone" aria-hidden="true" />
              <span className="kv">
                <CountUp value={blocked.length} format={(n) => String(n)} />
              </span>
              <span className="kl">Blocked until decided</span>
            </div>
          </div>

          <section className="panel">
            <div className="panel-head">
              <h2>Cash forecast, next 8 weeks</h2>
              <span className="muted small">unpaid, not on hold, in {home}</span>
            </div>
            <Columns title={`Cash going out per week in ${home}`} format={(n) => money(n, home)} data={forecast.map((w) => ({ label: w.week === 0 ? "This wk" : `+${w.week} wk`, value: w.total, hint: `${w.count} invoice${w.count === 1 ? "" : "s"}` }))} />
          </section>

          {discounts.length > 0 && (
            <section className="panel discount-panel">
              <h2>
                <Percent size={18} weight="duotone" aria-hidden="true" /> Early-payment discounts
              </h2>
              <ul className="disc-list">
                {discounts.map((x) => (
                  <li key={x.r.id}>
                    <span>
                      <b>{x.r.invoice.supplier.name}</b> {x.r.invoice.invoiceNumber}
                      <small>
                        {x.disc!.percent}% if paid by {x.disc!.by} ({Math.max(0, daysBetween(today, x.disc!.by))} days left) · worth about {discountApr(x.disc!, daysBetween(x.r.invoice.invoiceDate ?? today, x.info.due ?? today))}% a year
                      </small>
                    </span>
                    <b className="good">Save {money(x.disc!.amount, x.info.currency)}</b>
                    {x.block ? (
                      <button className="ghost small" onClick={() => navigate(`/inbox/${encodeURIComponent(x.r.id)}`)}>
                        {x.block}: decide
                      </button>
                    ) : (
                      <button className="primary small" onClick={() => setSel((s) => new Set(s).add(x.r.id))} disabled={sel.has(x.r.id)}>
                        {sel.has(x.r.id) ? "In this run" : "Pay early"}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="panel">
            <div className="panel-head">
              <h2>Ready to pay</h2>
              <div className="run-controls">
                <label>
                  Pay on <input type="date" value={date} min={today} onChange={(e) => setDate(e.target.value || today)} />
                </label>
                <label className="check">
                  <input type="checkbox" checked={takeDisc} onChange={(e) => setTakeDisc(e.target.checked)} /> Take discounts
                </label>
              </div>
            </div>
            {!ready.length ? (
              <p className="muted">Nothing approved yet. Approve invoices in Approvals or the Inbox and they appear here.</p>
            ) : (
              <div className="table-card flat" tabIndex={0} role="region" aria-label="Invoices ready to pay">
                <table className="itable">
                  <thead>
                    <tr>
                      <th className="cb">
                        <input type="checkbox" aria-label="Select all ready invoices" checked={ready.every((x) => sel.has(x.r.id))} onChange={(e) => setSel(e.target.checked ? new Set(ready.map((x) => x.r.id)) : new Set())} />
                      </th>
                      <th>Supplier</th>
                      <th>Due</th>
                      <th className="num">Amount</th>
                      <th>Pay to</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ready.map((x) => (
                      <Row key={x.r.id} r={x.r} due={x.info.due} bucket={x.bucket} amount={money(x.info.total, x.info.currency)} homeAmt={x.info.currency !== home ? money(x.info.totalHome, home) : null} sel={sel.has(x.r.id)} toggle={(v) => setSel((s) => (v ? new Set(s).add(x.r.id) : new Set([...s].filter((i) => i !== x.r.id))))} disc={takeDisc && x.disc ? money(x.disc.amount, x.info.currency) : null} />
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {picked.length > 0 && (
              <div className="run-bar" role="region" aria-label="Payment run">
                <span>
                  <b>{picked.length} selected</b> ·{" "}
                  {Object.entries(totals)
                    .map(([c, v]) => money(v, c))
                    .join(" + ")}{" "}
                  <span className="muted">≈ {fmtHome(pickedHome)}</span>
                </span>
                <button className="primary" onClick={create}>
                  <Bank size={18} weight="fill" aria-hidden="true" /> Create payment run
                </button>
              </div>
            )}
          </section>

          {blocked.length > 0 && (
            <section className="panel">
              <h2>
                <Lock size={18} weight="duotone" aria-hidden="true" /> Blocked
              </h2>
              <ul className="srows">
                {blocked.map((x) => (
                  <li key={x.r.id}>
                    <span className="flag" aria-hidden="true">
                      {flag(x.info.supplierCountry)}
                    </span>
                    <button className="link-plain" onClick={() => navigate(`/inbox/${encodeURIComponent(x.r.id)}`)}>
                      {x.r.invoice.supplier.name} · {x.r.invoice.invoiceNumber}
                    </button>
                    <span className="lock-tag">{x.block}</span>
                    <span className="amt">{money(x.info.total, x.info.currency)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {runs.length > 0 && (
            <section className="panel">
              <h2>Payment runs</h2>
              <ul className="srows">
                {[...runs].reverse().map((run) => (
                  <li key={run.id}>
                    <b className="mono">{run.id}</b>
                    <span>
                      {run.ids.length} invoice{run.ids.length === 1 ? "" : "s"} on {run.date}
                    </span>
                    <span className="muted">
                      {Object.entries(run.totals)
                        .map(([c, v]) => money(v, c))
                        .join(" + ")}
                      {Object.keys(run.discounts).length ? ` (saved ${Object.entries(run.discounts).map(([c, v]) => money(v, c)).join(" + ")})` : ""}
                    </span>
                    <span className="amt">
                      {run.status === "paid" ? (
                        <span className="dchip d-pay">
                          <CheckCircle size={14} weight="fill" aria-hidden="true" /> Paid
                        </span>
                      ) : (
                        <>
                          <button className="ghost small" onClick={() => markRunPaid(run.id)}>
                            Mark as paid
                          </button>
                          <button className="icon" aria-label={`Cancel ${run.id}`} onClick={() => cancelRun(run.id)}>
                            <X size={16} />
                          </button>
                        </>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="muted small">
                <DownloadSimple size={14} aria-hidden="true" /> Each run downloads a CSV for any bank, plus a SEPA XML file for euro payments to IBANs.
              </p>
            </section>
          )}
        </>
      )}
    </div>
  );
}

function Row({ r, due, bucket, amount, homeAmt, sel, toggle, disc }: { r: InvoiceRecord; due: string | null; bucket: PayBucket; amount: string; homeAmt: string | null; sel: boolean; toggle: (v: boolean) => void; disc: string | null }) {
  return (
    <tr>
      <td className="cb">
        <input type="checkbox" aria-label={`Pay ${r.invoice.supplier.name} ${r.invoice.invoiceNumber}`} checked={sel} onChange={(e) => toggle(e.target.checked)} />
      </td>
      <td>
        <b>{r.invoice.supplier.name}</b>
        <small>{r.invoice.invoiceNumber}</small>
      </td>
      <td>
        <span className={`due-tag b-${bucket}`}>{BUCKET[bucket]}</span>
        <small>{due ?? ""}</small>
      </td>
      <td className="num">
        {amount}
        {disc && <small className="good">−{disc} discount</small>}
        {homeAmt && <small>≈ {homeAmt}</small>}
      </td>
      <td className="mono small">{r.invoice.bankAccount ?? "—"}</td>
    </tr>
  );
}
