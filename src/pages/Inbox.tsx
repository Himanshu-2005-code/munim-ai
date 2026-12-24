import { useMemo, useState } from "react";
import { CaretDown, DotsThree, Funnel, SortAscending, ArrowLeft, ArrowRight, CheckCircle, ChatCircleText, HandPalm, FilePdf, Eye, MagnifyingGlass, Microphone, Tray } from "@phosphor-icons/react";
import { decide, navigate, setRequest, useStore, confirmBank, bankKey, type InvoiceRecord, type Status } from "../store";
import { inr } from "../lib/client";
import { Menu } from "../ui/Menu";
import { DecisionBar, ConfirmBank, type DecisionKind } from "../components/Decide";
import { Extracted, FindingItem, groupFindings } from "../components/Results";
import { Info } from "@phosphor-icons/react";

const LABEL: Record<Status, string> = { pass: "Pass", review: "Review", hold: "Hold" };
const DEC: Record<DecisionKind, string> = { pay: "Approved", query: "Queried", hold: "Held" };

export function StatusPill({ s }: { s: Status }) {
  return <span className={`pill p-${s}`}>{LABEL[s]}</span>;
}

export function Inbox({ query }: { query: URLSearchParams }) {
  const invoices = useStore((s) => s.invoices);
  const decisions = useStore((s) => s.decisions);
  const status = (query.get("status") as Status | "all" | null) ?? "all";
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<"newest" | "amount" | "supplier" | "risk">("newest");
  const [decided, setDecided] = useState<"all" | "open" | "done">("all");
  const [sel, setSel] = useState<Set<string>>(new Set());
  const dec = (id: string) => decisions.find((d) => d.key === id);

  const rows = useMemo(() => {
    let r = [...invoices];
    if (status !== "all") r = r.filter((x) => x.status === status);
    if (decided === "open") r = r.filter((x) => !dec(x.id));
    if (decided === "done") r = r.filter((x) => dec(x.id));
    const t = q.trim().toLowerCase();
    if (t) r = r.filter((x) => [x.invoice.supplier.name, x.invoice.invoiceNumber, x.invoice.supplier.gstin, x.label].some((v) => v?.toLowerCase().includes(t)));
    const rank = { hold: 0, review: 1, pass: 2 };
    r.sort((a, b) => (sort === "amount" ? (b.invoice.totals.grandTotal ?? 0) - (a.invoice.totals.grandTotal ?? 0) : sort === "supplier" ? (a.invoice.supplier.name ?? "").localeCompare(b.invoice.supplier.name ?? "") : sort === "risk" ? rank[a.status] - rank[b.status] : b.at.localeCompare(a.at) || rank[a.status] - rank[b.status]));
    return r;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invoices, decisions, status, q, sort, decided]);

  const setStatus = (s: string) => navigate(s === "all" ? "/inbox" : `/inbox?status=${s}`);
  const selectable = rows.filter((r) => r.status === "pass" && !dec(r.id));
  const approveSelected = () => {
    const picked = rows.filter((r) => sel.has(r.id));
    if (!picked.length || !confirm(`Approve ${picked.length} passed invoice${picked.length === 1 ? "" : "s"} for payment (${inr(picked.reduce((a, r) => a + (r.invoice.totals.grandTotal ?? 0), 0))})?`)) return;
    for (const r of picked) decide({ key: r.id, invoice: r.label, supplier: r.invoice.supplier.name ?? r.label, number: r.invoice.invoiceNumber ?? "—", amount: r.invoice.totals.grandTotal ?? 0, decision: "pay", auditStatus: r.status, at: new Date().toISOString() });
    setSel(new Set());
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Inbox</h1>
          <p className="sub">Every audited invoice. Click one to see the document next to its findings.</p>
        </div>
      </div>
      {invoices.length === 0 ? (
        <Empty />
      ) : (
        <>
          <div className="toolbar">
            <div className="tabs-row" role="tablist" aria-label="Status">
              {(["all", "hold", "review", "pass"] as const).map((s) => (
                <button key={s} role="tab" aria-selected={status === s} className={status === s ? "on" : ""} onClick={() => setStatus(s)}>
                  {s === "all" ? "All" : LABEL[s]} <em>{s === "all" ? invoices.length : invoices.filter((x) => x.status === s).length}</em>
                </button>
              ))}
            </div>
            <label className="tsearch">
              <MagnifyingGlass size={16} aria-hidden="true" />
              <span className="sr-only">Filter invoices</span>
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Supplier, number or GSTIN" />
            </label>
            <Menu
              label="Decision filter"
              className="ghost"
              button={
                <>
                  <Funnel size={16} aria-hidden="true" /> {decided === "all" ? "Any decision" : decided === "open" ? "Undecided" : "Decided"} <CaretDown size={14} aria-hidden="true" />
                </>
              }
              items={[
                { label: "Any decision", onSelect: () => setDecided("all") },
                { label: "Undecided", onSelect: () => setDecided("open") },
                { label: "Decided", onSelect: () => setDecided("done") },
              ]}
            />
            <Menu
              label="Sort"
              className="ghost"
              button={
                <>
                  <SortAscending size={16} aria-hidden="true" /> {{ newest: "Newest", amount: "Amount", supplier: "Supplier", risk: "Risk" }[sort]} <CaretDown size={14} aria-hidden="true" />
                </>
              }
              items={[
                { label: "Newest first", onSelect: () => setSort("newest") },
                { label: "Highest risk first", onSelect: () => setSort("risk") },
                { label: "Largest amount", onSelect: () => setSort("amount") },
                { label: "Supplier A–Z", onSelect: () => setSort("supplier") },
              ]}
            />
          </div>
          {sel.size > 0 && (
            <div className="bulk" role="region" aria-label="Bulk actions">
              <b>{sel.size} selected</b>
              <button className="primary small" onClick={approveSelected}>
                <CheckCircle size={16} weight="fill" aria-hidden="true" /> Approve to pay
              </button>
              <button className="ghost small" onClick={() => setSel(new Set())}>
                Clear
              </button>
            </div>
          )}
          <div className="table-card" tabIndex={0} role="region" aria-label="Table">
            <table className="itable inbox-table">
              <thead>
                <tr>
                  <th className="cb">
                    <input type="checkbox" aria-label="Select all passed invoices" checked={selectable.length > 0 && selectable.every((r) => sel.has(r.id))} disabled={!selectable.length} onChange={(e) => setSel(e.target.checked ? new Set(selectable.map((r) => r.id)) : new Set())} />
                  </th>
                  <th>Supplier</th>
                  <th>Invoice</th>
                  <th className="num">Amount</th>
                  <th>Audit</th>
                  <th>Issues</th>
                  <th>Decision</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const d = dec(r.id);
                  const n = r.findings.filter((f) => f.severity !== "info").length;
                  const open = () => navigate(`/inbox/${encodeURIComponent(r.id)}`);
                  const ask = (kind: DecisionKind) => {
                    open();
                    setRequest({ id: r.id, kind });
                  };
                  return (
                    <tr key={r.id} onClick={open} className="clickable">
                      <td className="cb" onClick={(e) => e.stopPropagation()}>
                        <input type="checkbox" aria-label={`Select ${r.invoice.supplier.name}`} disabled={r.status !== "pass" || !!d} checked={sel.has(r.id)} onChange={(e) => setSel((s) => (e.target.checked ? new Set(s).add(r.id) : new Set([...s].filter((x) => x !== r.id))))} />
                      </td>
                      <td>
                        <b>{r.invoice.supplier.name ?? "—"}</b>
                        <small className="mono">{r.invoice.supplier.gstin ?? ""}</small>
                      </td>
                      <td>
                        {r.invoice.invoiceNumber ?? "—"}
                        <small>
                          {r.invoice.invoiceDate ?? ""} {r.source === "voice" && <Microphone size={12} aria-label="entered by voice" />}
                        </small>
                      </td>
                      <td className="num">{inr(r.invoice.totals.grandTotal)}</td>
                      <td>
                        <StatusPill s={r.status} />
                      </td>
                      <td>{n ? <span className={`issues i-${r.status}`}>{n}</span> : <span className="muted">—</span>}</td>
                      <td>{d ? <span className={`dchip d-${d.decision}`}>{DEC[d.decision]}</span> : <span className="muted">Open</span>}</td>
                      <td className="act" onClick={(e) => e.stopPropagation()}>
                        <Menu
                          label={`Actions for ${r.invoice.supplier.name} ${r.invoice.invoiceNumber}`}
                          className="icon"
                          button={<DotsThree size={22} weight="bold" />}
                          items={[
                            { label: "Open", icon: <Eye size={18} />, onSelect: open },
                            { label: "View PDF", icon: <FilePdf size={18} />, disabled: !r.pdfUrl, onSelect: () => r.pdfUrl && window.open(r.pdfUrl, "_blank") },
                            "sep",
                            { label: "Approve to pay…", icon: <CheckCircle size={18} />, onSelect: () => ask("pay") },
                            { label: "Ask supplier to fix…", icon: <ChatCircleText size={18} />, disabled: r.status === "pass", onSelect: () => ask("query") },
                            { label: "Hold…", icon: <HandPalm size={18} />, danger: true, onSelect: () => ask("hold") },
                          ]}
                        />
                      </td>
                    </tr>
                  );
                })}
                {!rows.length && (
                  <tr>
                    <td colSpan={8} className="empty-row">
                      No invoices match these filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

function Empty() {
  return (
    <div className="empty-state">
      <Tray size={48} weight="duotone" aria-hidden="true" />
      <h2>No invoices yet</h2>
      <p>Run an audit and every invoice lands here with its status and findings.</p>
      <button className="primary" onClick={() => navigate("/audit")}>
        Start an audit
      </button>
    </div>
  );
}

/** Split view: the document on the left, Munim's findings and your decision on the right. */
export function InvoiceDetail({ id }: { id: string }) {
  const invoices = useStore((s) => s.invoices);
  const decisions = useStore((s) => s.decisions);
  const request = useStore((s) => s.request);
  const confirmed = useStore((s) => s.confirmedBanks);
  const profile = useStore((s) => s.profile);
  const [tab, setTab] = useState<"findings" | "data">("findings");
  const idx = invoices.findIndex((r) => r.id === id);
  const r: InvoiceRecord | undefined = invoices[idx];
  if (!r)
    return (
      <div className="page">
        <p>That invoice isn't in your inbox any more.</p>
        <button className="ghost" onClick={() => navigate("/inbox")}>
          Back to inbox
        </button>
      </div>
    );
  const prev = invoices[idx - 1],
    next = invoices[idx + 1];
  const bankOk = confirmed.includes(bankKey(r.invoice));
  const shown = groupFindings(r.findings.filter((f) => f.severity !== "info" && !(bankOk && f.code === "bank-changed")));
  const notes = r.findings.filter((f) => f.severity === "info");
  return (
    <div className="page detail">
      <div className="detail-nav">
        <button className="ghost small" onClick={() => navigate("/inbox")}>
          <ArrowLeft size={16} aria-hidden="true" /> Inbox
        </button>
        <span className="muted">
          {idx + 1} of {invoices.length}
        </span>
        <button className="icon" disabled={!prev} onClick={() => prev && navigate(`/inbox/${encodeURIComponent(prev.id)}`)} aria-label="Previous invoice">
          <ArrowLeft size={18} />
        </button>
        <button className="icon" disabled={!next} onClick={() => next && navigate(`/inbox/${encodeURIComponent(next.id)}`)} aria-label="Next invoice">
          <ArrowRight size={18} />
        </button>
      </div>
      <div className="split">
        <section className="doc-view" aria-label="Original document">
          {r.pdfUrl ? (
            r.pdfUrl.startsWith("blob:") && !r.label.toLowerCase().endsWith(".pdf") ? (
              <img src={r.pdfUrl} alt={`Invoice from ${r.invoice.supplier.name}`} />
            ) : (
              <iframe src={`${r.pdfUrl}#toolbar=0&view=FitH`} title={`Invoice ${r.invoice.invoiceNumber}`} />
            )
          ) : (
            <div className="no-doc">
              <FilePdf size={40} weight="duotone" aria-hidden="true" />
              <p>{r.source === "voice" ? "This invoice was entered by voice." : "The original file was only kept for the session it was uploaded in."}</p>
            </div>
          )}
        </section>
        <section className="facts" aria-label="Findings and decision">
          <div className="facts-head">
            <StatusPill s={r.status} />
            <h1>{r.invoice.supplier.name ?? r.label}</h1>
            <p className="sub">
              {r.invoice.invoiceNumber ?? "—"} · {r.invoice.invoiceDate ?? "—"} · <b>{inr(r.invoice.totals.grandTotal)}</b>
            </p>
            <p className="reason">{r.reason}</p>
          </div>
          <DecisionBar
            id={r.id}
            label={r.label}
            inv={r.invoice}
            status={r.status}
            findings={r.findings}
            current={decisions.find((d) => d.key === r.id)}
            from={profile.name ?? "Accounts team"}
            onDecide={decide}
            openRequest={request?.id === r.id ? request.kind : null}
            clearRequest={() => setRequest(null)}
          />
          <div className="tabs-row" role="tablist" aria-label="Invoice details">
            <button role="tab" aria-selected={tab === "findings"} className={tab === "findings" ? "on" : ""} onClick={() => setTab("findings")}>
              Findings <em>{shown.length}</em>
            </button>
            <button role="tab" aria-selected={tab === "data"} className={tab === "data" ? "on" : ""} onClick={() => setTab("data")}>
              Extracted data <em>{Math.round(r.confidence * 100)}%</em>
            </button>
          </div>
          <div className="tab-panel" role="tabpanel">
            {tab === "findings" ? (
              <>
                {shown.length === 0 && <p className="ok-note">No problems found by the rules or the agents.</p>}
                <ul className="findings">
                  {shown.map((f, i) => (
                    <FindingItem key={i} f={f} extra={f.code === "bank-changed" ? <ConfirmBank inv={r.invoice} onConfirm={() => confirmBank(r.invoice)} /> : null} />
                  ))}
                </ul>
                {bankOk && <p className="ok-note">You verified the new bank account; Munim has saved it.</p>}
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
              </>
            ) : (
              <Extracted inv={r.invoice} />
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
