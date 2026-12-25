import { Robot, ShieldCheck } from "@phosphor-icons/react";
import type { Finding, Invoice, Report } from "../../lib/schema";
import { flag, money } from "../lib/client";
import { validateTaxId } from "../../lib/tax";

export function VerdictStamp({ verdict }: { verdict: Report["verdict"] }) {
  const word = { clear: "CLEAR", review: "REVIEW", hold: "HOLD" }[verdict];
  return (
    <div className={`vstamp v-${verdict}`} aria-label={`Verdict: ${word}`}>
      <span>{word}</span>
      <small>Vouch · audited</small>
    </div>
  );
}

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

export function FindingItem({ f, extra }: { f: Finding; extra?: React.ReactNode }) {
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
      {extra}
    </li>
  );
}

export function Extracted({ inv }: { inv: Invoice }) {
  const cur = inv.currency ?? "USD";
  const m = (n: number | null | undefined) => money(n, cur);
  const india = inv.lines.some((l) => l.cgst != null || l.sgst != null || l.igst != null);
  const v = validateTaxId(inv.supplier.taxId, inv.supplier.country);
  return (
    <div className="extracted">
      <dl>
        <dt>Document</dt>
        <dd>{inv.documentType ?? "—"}</dd>
        <dt>Supplier {v.label}</dt>
        <dd className="mono">
          {flag(inv.supplier.country ?? v.country)} {inv.supplier.taxId ?? "—"}
        </dd>
        <dt>Billed to</dt>
        <dd>
          {inv.buyer.name ?? "—"} <span className="mono muted">{inv.buyer.taxId ?? ""}</span>
        </dd>
        <dt>Currency</dt>
        <dd>{cur}</dd>
        <dt>PO number</dt>
        <dd className="mono">{inv.poNumber ?? "—"}</dd>
        <dt>Terms</dt>
        <dd>{inv.paymentTerms ?? "—"}</dd>
        <dt>Place of supply</dt>
        <dd>{inv.placeOfSupply ?? "—"}</dd>
        <dt>Bank account</dt>
        <dd className="mono">
          {inv.bankAccount ?? "—"} {inv.bankCode ? <span className="muted">· {inv.bankCode}</span> : null}
        </dd>
      </dl>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Item</th>
              <th>Code</th>
              <th>Qty</th>
              <th>Unit price</th>
              <th>Net</th>
              <th>Rate</th>
              {india ? (
                <>
                  <th>CGST</th>
                  <th>SGST</th>
                  <th>IGST</th>
                </>
              ) : (
                <th>Tax</th>
              )}
            </tr>
          </thead>
          <tbody>
            {inv.lines.map((l, i) => (
              <tr key={i}>
                <td>{l.description}</td>
                <td>{l.itemCode ?? "—"}</td>
                <td>{l.quantity}</td>
                <td>{m(l.unitPrice)}</td>
                <td>{m(l.taxableValue)}</td>
                <td>{l.taxRate != null ? `${l.taxRate}%` : "—"}</td>
                {india ? (
                  <>
                    <td>{m(l.cgst)}</td>
                    <td>{m(l.sgst)}</td>
                    <td>{m(l.igst)}</td>
                  </>
                ) : (
                  <td>{m(l.tax)}</td>
                )}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={4}>Net total</td>
              <td>{m(inv.totals.taxableValue)}</td>
              <td />
              {india ? (
                <>
                  <td>{m(inv.totals.cgst)}</td>
                  <td>{m(inv.totals.sgst)}</td>
                  <td>{m(inv.totals.igst)}</td>
                </>
              ) : (
                <td>{m(inv.totals.tax)}</td>
              )}
            </tr>
            <tr>
              <td colSpan={india ? 8 : 6}>Total due</td>
              <td>{m(inv.totals.grandTotal)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}
