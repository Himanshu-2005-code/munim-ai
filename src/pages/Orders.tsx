import { Fragment, useRef, useState } from "react";
import { ClipboardText, UploadSimple, DownloadSimple, ArrowsClockwise, CaretRight } from "@phosphor-icons/react";
import { latestRecords, navigate, setPurchaseData, toast, useStore } from "../store";
import { money, parseCsv, saveFile } from "../lib/client";
import { DEMO_POS, DEMO_RECEIPTS } from "../../lib/samples";
import type { GoodsReceipt, PurchaseOrder } from "../../lib/schema";

const PO_TEMPLATE = "po_number,supplier,supplier_tax_id,currency,company_id,date,description,quantity,unit_price\nPO-1001,Acme Supplies,DE812340006,EUR,de,2026-12-01,Shipping cartons,500,1.86\n";
const GR_TEMPLATE = "po_number,description,quantity,date\nPO-1001,Shipping cartons,500,2026-12-10\n";

function toPos(rows: Array<Record<string, string>>): PurchaseOrder[] {
  const map = new Map<string, PurchaseOrder>();
  for (const r of rows) {
    const n = r.po_number || r.po || r.number;
    if (!n) continue;
    const po = map.get(n) ?? { number: n, supplier: r.supplier ?? "", supplierTaxId: r.supplier_tax_id || undefined, currency: (r.currency || "USD").toUpperCase(), entityId: r.company_id || undefined, date: r.date || undefined, lines: [] };
    po.lines.push({ description: r.description ?? "", quantity: Number(r.quantity) || 0, unitPrice: Number(r.unit_price) || 0 });
    map.set(n, po);
  }
  return [...map.values()];
}
const toReceipts = (rows: Array<Record<string, string>>): GoodsReceipt[] => rows.filter((r) => r.po_number).map((r) => ({ poNumber: r.po_number, description: r.description ?? "", quantity: Number(r.quantity) || 0, date: r.date || undefined }));

export function Orders() {
  const pos = useStore((s) => s.purchaseOrders);
  const receipts = useStore((s) => s.receipts);
  const invoices = useStore((s) => s.invoices);
  const [open, setOpen] = useState<string | null>(null);
  const poFile = useRef<HTMLInputElement>(null);
  const grFile = useRef<HTMLInputElement>(null);
  const list = latestRecords(invoices);

  const load = async (f: File | undefined, kind: "po" | "gr") => {
    if (!f) return;
    try {
      const rows = parseCsv(await f.text());
      if (kind === "po") {
        const p = toPos(rows);
        if (!p.length) throw new Error("No purchase orders found. Use the template's column names.");
        setPurchaseData(p, null);
      } else {
        const g = toReceipts(rows);
        if (!g.length) throw new Error("No goods receipts found. Use the template's column names.");
        setPurchaseData(null, g);
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : "Couldn't read that file", "warn");
    }
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Purchase orders</h1>
          <p className="sub">The Matcher agent checks every invoice against what you ordered and what arrived (three-way match).</p>
        </div>
        <div className="btn-row tight">
          <button className="ghost" onClick={() => poFile.current?.click()}>
            <UploadSimple size={16} aria-hidden="true" /> Import POs (CSV)
          </button>
          <button className="ghost" onClick={() => grFile.current?.click()}>
            <UploadSimple size={16} aria-hidden="true" /> Import receipts (CSV)
          </button>
          <input ref={poFile} type="file" accept=".csv,text/csv" hidden onChange={(e) => (load(e.target.files?.[0], "po"), (e.target.value = ""))} />
          <input ref={grFile} type="file" accept=".csv,text/csv" hidden onChange={(e) => (load(e.target.files?.[0], "gr"), (e.target.value = ""))} />
        </div>
      </div>
      <p className="muted small templates">
        Templates:{" "}
        <button className="link-plain u" onClick={() => saveFile("vouch-po-template.csv", PO_TEMPLATE, "text/csv")}>
          <DownloadSimple size={13} aria-hidden="true" /> purchase orders
        </button>{" "}
        ·{" "}
        <button className="link-plain u" onClick={() => saveFile("vouch-receipts-template.csv", GR_TEMPLATE, "text/csv")}>
          <DownloadSimple size={13} aria-hidden="true" /> goods receipts
        </button>{" "}
        ·{" "}
        <button className="link-plain u" onClick={() => setPurchaseData(structuredClone(DEMO_POS), structuredClone(DEMO_RECEIPTS))}>
          <ArrowsClockwise size={13} aria-hidden="true" /> load the demo orders
        </button>
      </p>
      {!pos.length ? (
        <div className="empty-state">
          <ClipboardText size={48} weight="duotone" aria-hidden="true" />
          <h2>No purchase orders</h2>
          <p>Import your open POs and goods receipts to turn on three-way matching.</p>
        </div>
      ) : (
        <div className="table-card" tabIndex={0} role="region" aria-label="Purchase orders">
          <table className="itable">
            <thead>
              <tr>
                <th aria-label="Expand" />
                <th>PO</th>
                <th>Supplier</th>
                <th className="num">Value</th>
                <th>Received</th>
                <th>Billed</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {pos.map((po) => {
                const value = po.lines.reduce((a, l) => a + l.quantity * l.unitPrice, 0);
                const ordered = po.lines.reduce((a, l) => a + l.quantity, 0);
                const got = receipts.filter((r) => r.poNumber === po.number).reduce((a, r) => a + r.quantity, 0);
                const bills = list.filter((r) => !r.findings.some((f) => f.code === "duplicate") && r.invoice.poNumber && r.invoice.poNumber.replace(/\W/g, "").toUpperCase() === po.number.replace(/\W/g, "").toUpperCase());
                const billed = bills.reduce((a, r) => a + r.invoice.lines.reduce((x, l) => x + (l.quantity ?? 0), 0), 0);
                const problem = bills.some((r) => r.findings.some((f) => f.code.startsWith("po-") && f.severity === "error"));
                const status = problem ? "Mismatch" : billed >= ordered && ordered ? "Fully billed" : got >= ordered && ordered ? "Received" : got ? "Part received" : "Open";
                const isOpen = open === po.number;
                return (
                  <Fragment key={po.number}>
                    <tr className="clickable" onClick={() => setOpen(isOpen ? null : po.number)}>
                      <td>
                        <CaretRight size={14} className={isOpen ? "rot90" : ""} aria-hidden="true" />
                      </td>
                      <td className="mono">
                        <b>{po.number}</b>
                        <small>{po.date ?? ""}</small>
                      </td>
                      <td>{po.supplier}</td>
                      <td className="num">{money(value, po.currency)}</td>
                      <td>
                        <Progress value={got} max={ordered} />
                      </td>
                      <td>
                        <Progress value={billed} max={ordered} warn={billed > got} />
                      </td>
                      <td>
                        <span className={`po-status ${problem ? "bad" : status === "Fully billed" || status === "Received" ? "good" : ""}`}>{status}</span>
                      </td>
                    </tr>
                    {isOpen && (
                      <tr className="po-detail">
                        <td />
                        <td colSpan={6}>
                          <table className="mini">
                            <thead>
                              <tr>
                                <th>Item</th>
                                <th className="num">Ordered</th>
                                <th className="num">Unit price</th>
                                <th className="num">Received</th>
                              </tr>
                            </thead>
                            <tbody>
                              {po.lines.map((l, i) => (
                                <tr key={i}>
                                  <td>{l.description}</td>
                                  <td className="num">{l.quantity}</td>
                                  <td className="num">{money(l.unitPrice, po.currency)}</td>
                                  <td className="num">{receipts.filter((r) => r.poNumber === po.number && r.description === l.description).reduce((a, r) => a + r.quantity, 0)}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                          {bills.length > 0 && (
                            <p className="small">
                              Invoices:{" "}
                              {bills.map((b) => (
                                <button key={b.id} className="link-plain u" onClick={() => navigate(`/inbox/${encodeURIComponent(b.id)}`)}>
                                  {b.invoice.invoiceNumber}
                                </button>
                              ))}
                            </p>
                          )}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Progress({ value, max, warn }: { value: number; max: number; warn?: boolean }) {
  const pct = max ? Math.min(100, (value / max) * 100) : 0;
  return (
    <span className={`prog ${warn ? "warn" : ""}`} title={`${value} of ${max}`}>
      <span className="prog-t">
        <i style={{ width: `${pct}%` }} />
      </span>
      <small>
        {value}/{max}
      </small>
    </span>
  );
}
