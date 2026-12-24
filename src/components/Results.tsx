import { useState } from "react";
import { CaretDown, CheckCircle, Robot, ShieldCheck, Warning, XCircle, Info } from "@phosphor-icons/react";
import type { Finding, Invoice, Report } from "../../lib/schema";
import { inr } from "../lib/client";

const STATUS = {
  pass: { label: "Pass", Icon: CheckCircle },
  review: { label: "Review", Icon: Warning },
  hold: { label: "Hold", Icon: XCircle },
} as const;

export function VerdictStamp({ verdict }: { verdict: Report["verdict"] }) {
  const word = { clear: "CLEAR", review: "REVIEW", hold: "HOLD" }[verdict];
  return (
    <div className={`vstamp v-${verdict}`} aria-label={`Verdict: ${word}`}>
      <span>{word}</span>
      <small>Munim AI · audited</small>
    </div>
  );
}

export function ReportView({ report, findings, extracted, confidence }: { report: Report; findings: Finding[]; extracted: Record<string, Invoice>; confidence: Record<string, number> }) {
  return (
    <section className="report" aria-labelledby="report-h">
      <div className="report-head">
        <VerdictStamp verdict={report.verdict} />
        <div>
          <h2 id="report-h">{report.headline}</h2>
          <p className="summary">{report.summary}</p>
        </div>
      </div>
      <dl className="figures">
        <div>
          <dt>Input tax credit at risk</dt>
          <dd className="risk">{inr(report.itcAtRisk)}</dd>
        </div>
        <div>
          <dt>Invoices</dt>
          <dd>
            {(["hold", "review", "pass"] as const).map((s) => {
              const n = report.perInvoice.filter((p) => p.status === s).length;
              return n ? (
                <span key={s} className={`count c-${s}`}>
                  {n} {STATUS[s].label.toLowerCase()}
                </span>
              ) : null;
            })}
          </dd>
        </div>
        <div>
          <dt>Cost of this audit</dt>
          <dd>
            {report.usage.calls} model calls · ${report.usage.costUsd.toFixed(4)}
          </dd>
        </div>
      </dl>
      {report.actions.length > 0 && (
        <div className="actions">
          <h3>Do this next</h3>
          <ol>
            {report.actions.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ol>
        </div>
      )}
      <h3>Invoice by invoice</h3>
      <ul className="ledger">
        {report.perInvoice.map((p) => (
          <InvoiceRow key={p.invoice} p={p} inv={extracted[p.invoice]} findings={findings.filter((f) => f.invoice === p.invoice)} confidence={confidence[p.invoice]} />
        ))}
      </ul>
    </section>
  );
}

function InvoiceRow({ p, inv, findings, confidence }: { p: Report["perInvoice"][number]; inv?: Invoice; findings: Finding[]; confidence?: number }) {
  const [open, setOpen] = useState(p.status !== "pass");
  const [showData, setShowData] = useState(false);
  const S = STATUS[p.status];
  const shown = groupFindings(findings.filter((f) => f.severity !== "info"));
  const notes = findings.filter((f) => f.severity === "info");
  return (
    <li className={`row st-${p.status}`}>
      <button className="row-head" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <span className={`pill p-${p.status}`}>
          <S.Icon size={16} weight="fill" aria-hidden="true" /> {S.label}
        </span>
        <span className="who">
          <strong>{inv?.supplier.name ?? p.invoice}</strong>
          <span>
            {inv?.invoiceNumber ?? "—"} · {inv?.invoiceDate ?? "—"}
          </span>
        </span>
        <span className="amt">{inr(inv?.totals.grandTotal)}</span>
        <CaretDown size={16} weight="bold" className={open ? "rot" : ""} aria-hidden="true" />
      </button>
      {open && (
        <div className="row-body">
          <p className="reason">{p.reason}</p>
          {shown.length === 0 && <p className="ok-note">No problems found by the rules or the agents.</p>}
          <ul className="findings">
            {shown.map((f, i) => (
              <FindingItem key={i} f={f} />
            ))}
          </ul>
          {notes.length > 0 && (
            <ul className="notes">
              {notes.map((f, i) => (
                <li key={i}>
                  <Info size={15} weight="duotone" aria-hidden="true" /> <span>
                    <strong>{f.title}.</strong> {f.detail}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {inv && (
            <>
              <button className="link-btn" onClick={() => setShowData((s) => !s)} aria-expanded={showData}>
                {showData ? "Hide" : "Show"} what the Reader extracted{confidence != null ? ` (confidence ${Math.round(confidence * 100)}%)` : ""}
              </button>
              {showData && <Extracted inv={inv} />}
            </>
          )}
        </div>
      )}
    </li>
  );
}

/** One card per problem: the same issue on several lines becomes "Lines 1 and 2: …". */
export function groupFindings(list: Finding[]): Finding[] {
  const out: Finding[] = [];
  const seen = new Map<string, { f: Finding; lines: string[] }>();
  for (const f of list) {
    const m = f.title.match(/^Line (\d+): (.*)$/);
    const key = m ? `${f.code}|${m[2]}` : `${f.code}|${f.title}|${f.detail}`;
    const g = seen.get(key);
    if (g && m) {
      g.lines.push(m[1]);
      g.f.title = `Lines ${g.lines.slice(0, -1).join(", ")} and ${g.lines.at(-1)}: ${m[2]}`;
      g.f.expected = g.f.found = undefined;
    } else if (!g) {
      const copy = { ...f };
      seen.set(key, { f: copy, lines: m ? [m[1]] : [] });
      out.push(copy);
    }
  }
  return out;
}

function FindingItem({ f }: { f: Finding }) {
  return (
    <li className={`finding sev-${f.severity}`}>
      <div className="f-top">
        <strong>{f.title}</strong>
        <span className={`src src-${f.source}`}>
          {f.source === "rule" ? <ShieldCheck size={13} weight="fill" aria-hidden="true" /> : <Robot size={13} weight="fill" aria-hidden="true" />}
          {f.source === "rule" ? "Verified by rule" : "AI judgement"}
        </span>
      </div>
      <p>{f.detail}</p>
      {(f.expected || f.found) && (
        <p className="ef">
          {f.expected && (
            <span>
              Should be <b>{f.expected}</b>
            </span>
          )}
          {f.found && (
            <span>
              Invoice shows <b>{f.found}</b>
            </span>
          )}
        </p>
      )}
      {f.ref && <p className="ref">{f.ref}</p>}
    </li>
  );
}

function Extracted({ inv }: { inv: Invoice }) {
  return (
    <div className="extracted">
      <dl>
        <dt>Document</dt>
        <dd>{inv.documentType ?? "—"}</dd>
        <dt>Supplier GSTIN</dt>
        <dd className="mono">{inv.supplier.gstin ?? "—"}</dd>
        <dt>Buyer GSTIN</dt>
        <dd className="mono">{inv.buyer.gstin ?? "—"}</dd>
        <dt>Place of supply</dt>
        <dd>{inv.placeOfSupply ?? "—"}</dd>
        <dt>Bank account</dt>
        <dd className="mono">{inv.bankAccount ?? "—"}</dd>
      </dl>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Item</th>
              <th>HSN</th>
              <th>Qty</th>
              <th>Taxable</th>
              <th>GST</th>
              <th>CGST</th>
              <th>SGST</th>
              <th>IGST</th>
            </tr>
          </thead>
          <tbody>
            {inv.lines.map((l, i) => (
              <tr key={i}>
                <td>{l.description}</td>
                <td>{l.hsn}</td>
                <td>{l.quantity}</td>
                <td>{inr(l.taxableValue)}</td>
                <td>{l.gstRate != null ? `${l.gstRate}%` : "—"}</td>
                <td>{inr(l.cgst)}</td>
                <td>{inr(l.sgst)}</td>
                <td>{inr(l.igst)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={3}>Total</td>
              <td>{inr(inv.totals.taxableValue)}</td>
              <td />
              <td>{inr(inv.totals.cgst)}</td>
              <td>{inr(inv.totals.sgst)}</td>
              <td>{inr(inv.totals.igst)}</td>
            </tr>
            <tr>
              <td colSpan={7}>Grand total</td>
              <td>{inr(inv.totals.grandTotal)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}
