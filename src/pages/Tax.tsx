import { useRef, useState } from "react";
import { Receipt, UploadSimple, ShieldCheck, CheckCircle, Warning, Question } from "@phosphor-icons/react";
import { checkVatNumbers, latestRecords, navigate, recordInfo, setGstr2b, toast, useStore } from "../store";
import { flag, money } from "../lib/client";
import { matchGstr2b, parseGstr2b, type Gstr2bStatus } from "../../lib/finance";
import { validateEuVat } from "../../lib/tax/eu";

const G_LABEL: Record<Gstr2bStatus, string> = { matched: "In GSTR-2B", "amount-differs": "Tax amount differs", "missing-in-2b": "Not in GSTR-2B yet", "only-in-2b": "In GSTR-2B, not in your books" };

export function Tax() {
  const state = useStore((s) => s);
  const { invoices, decisions, gstr2b, vatChecks, profile } = state;
  const home = profile.homeCurrency ?? "USD";
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const list = latestRecords(invoices);
  const info = new Map(list.map((r) => [r.id, recordInfo(r, state)]));

  // Recoverable vs at-risk tax per company
  const byEntity = new Map<string, { name: string; country: string; regime: string; currency: string; ok: number; review: number; risk: number; okHome: number; riskHome: number }>();
  for (const r of list) {
    const i = info.get(r.id)!;
    const key = i.entity?.id ?? "unknown";
    const row = byEntity.get(key) ?? { name: i.entity?.name ?? "Unknown company", country: i.entity?.country ?? "", regime: i.region ? `${i.region.name} ${i.region.taxName}` : "—", currency: i.entity?.currency ?? i.currency, ok: 0, review: 0, risk: 0, okHome: 0, riskHome: 0 };
    const held = r.status === "hold" || decisions.some((d) => d.key === r.id && d.decision === "hold");
    if (held) {
      row.risk += i.tax;
      row.riskHome += i.taxHome;
    } else if (r.status === "review") row.review += i.tax;
    else {
      row.ok += i.tax;
      row.okHome += i.taxHome;
    }
    byEntity.set(key, row);
  }

  const indian = list.filter((r) => info.get(r.id)!.region?.id === "IN");
  const gMatch = gstr2b ? matchGstr2b(indian.map((r) => ({ id: r.id, inv: r.invoice })), gstr2b.rows) : null;
  const euNumbers = [...new Set(list.map((r) => (r.invoice.supplier.taxId ?? "").replace(/\s/g, "").toUpperCase()).filter((n) => n && validateEuVat(n).country))];

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Tax &amp; filing</h1>
          <p className="sub">How much tax each company can reclaim, what is at risk, and checks against official registers.</p>
        </div>
      </div>
      {!list.length ? (
        <div className="empty-state">
          <Receipt size={48} weight="duotone" aria-hidden="true" />
          <h2>No invoices yet</h2>
          <p>Run an audit to see reclaimable tax by company.</p>
          <button className="primary" onClick={() => navigate("/audit")}>
            Start an audit
          </button>
        </div>
      ) : (
        <>
          <section className="panel">
            <h2>Input tax by company</h2>
            <div className="table-card flat" tabIndex={0} role="region" aria-label="Input tax by company">
              <table className="itable">
                <thead>
                  <tr>
                    <th>Company</th>
                    <th>Rules</th>
                    <th className="num">Safe to reclaim</th>
                    <th className="num">Needs a check</th>
                    <th className="num">At risk</th>
                    <th className="num">At risk ({home})</th>
                  </tr>
                </thead>
                <tbody>
                  {[...byEntity.values()].map((e) => (
                    <tr key={e.name}>
                      <td>
                        <b>
                          {flag(e.country)} {e.name}
                        </b>
                      </td>
                      <td>{e.regime}</td>
                      <td className="num good">{money(e.ok, e.currency)}</td>
                      <td className="num">{money(e.review, e.currency)}</td>
                      <td className="num bad">{money(e.risk, e.currency)}</td>
                      <td className="num">{money(e.riskHome, home)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="muted small">Amounts are the tax printed on each invoice, in that company's currency. Held invoices count as at risk until the supplier fixes them.</p>
          </section>

          <div className="grid2">
            <section className="panel">
              <div className="panel-head">
                <h2>
                  {flag("IN")} India: match with GSTR-2B
                </h2>
                <button className="ghost small" onClick={() => file.current?.click()} disabled={!indian.length}>
                  <UploadSimple size={16} aria-hidden="true" /> Upload GSTR-2B JSON
                </button>
                <input
                  ref={file}
                  type="file"
                  accept="application/json,.json"
                  hidden
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (!f) return;
                    try {
                      const rows = parseGstr2b(JSON.parse(await f.text()));
                      setGstr2b({ at: new Date().toISOString(), file: f.name, rows });
                      toast(`Read ${rows.length} invoices from GSTR-2B`);
                    } catch (err) {
                      toast(err instanceof Error ? err.message : "Couldn't read that file", "warn");
                    }
                  }}
                />
              </div>
              <p className="muted small">Input tax credit is only available if your supplier reported the invoice. Download GSTR-2B (JSON) from the GST portal and upload it here.</p>
              {gMatch ? (
                <ul className="srows">
                  {gMatch.map((g, i) => (
                    <li key={i}>
                      <span className={`g-tag g-${g.status}`}>{G_LABEL[g.status]}</span>
                      {g.id ? (
                        <button className="link-plain" onClick={() => navigate(`/inbox/${encodeURIComponent(g.id!)}`)}>
                          {g.supplier} · {g.number}
                        </button>
                      ) : (
                        <span>
                          {g.supplier} · {g.number}
                        </span>
                      )}
                      <span className="amt">{money(g.booksTax ?? g.portalTax ?? 0, "INR")}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted">{indian.length ? `${indian.length} Indian invoices waiting to be matched.` : "No Indian invoices in this audit."}</p>
              )}
            </section>

            <section className="panel">
              <div className="panel-head">
                <h2>{flag("EU")} EU: live VAT number check (VIES)</h2>
                <button
                  className="ghost small"
                  disabled={!euNumbers.length || busy}
                  onClick={async () => {
                    setBusy(true);
                    const r = await checkVatNumbers(euNumbers);
                    setBusy(false);
                    toast(`Checked ${Object.keys(r).length} VAT number${Object.keys(r).length === 1 ? "" : "s"} with the European Commission`);
                  }}
                >
                  <ShieldCheck size={16} aria-hidden="true" /> {busy ? "Checking…" : "Check all"}
                </button>
              </div>
              <p className="muted small">Confirms with the European Commission that each supplier's VAT number is active today.</p>
              {euNumbers.length ? (
                <ul className="srows">
                  {euNumbers.map((n) => {
                    const c = vatChecks[n];
                    return (
                      <li key={n}>
                        <span className="mono">
                          {flag(validateEuVat(n).country)} {n}
                        </span>
                        <span className="muted">{c?.name ?? list.find((r) => (r.invoice.supplier.taxId ?? "").replace(/\s/g, "").toUpperCase() === n)?.invoice.supplier.name}</span>
                        <span className="amt">
                          {!c ? (
                            <span className="muted">
                              <Question size={14} aria-hidden="true" /> Not checked
                            </span>
                          ) : c.valid ? (
                            <span className="good">
                              <CheckCircle size={14} weight="fill" aria-hidden="true" /> Active
                            </span>
                          ) : c.valid === false ? (
                            <span className="bad">
                              <Warning size={14} weight="fill" aria-hidden="true" /> Not active
                            </span>
                          ) : (
                            <span className="muted" title={c.note}>
                              Service busy
                            </span>
                          )}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="muted">No EU suppliers in this audit.</p>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
