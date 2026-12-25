import { useEffect, useState } from "react";
import { CheckCircle, ChatCircleText, HandPalm, X, Copy, EnvelopeSimple, WhatsappLogo, ShieldCheck } from "@phosphor-icons/react";
import type { Finding, Invoice } from "../../lib/schema";
import { draftFallback, type Draft } from "../../lib/assist-shared";
import { money } from "../lib/client";
import { getState } from "../store";

export type DecisionKind = "pay" | "query" | "hold";
export interface Decision {
  key: string;
  invoice: string;
  supplier: string;
  number: string;
  amount: number;
  currency?: string;
  decision: DecisionKind;
  auditStatus: "pass" | "review" | "hold";
  reason?: string;
  at: string;
}

export const decisionKey = (label: string, inv?: Invoice) => `${inv?.supplier.taxId ?? inv?.supplier.name ?? label}|${inv?.invoiceNumber ?? label}`;

const LABEL: Record<DecisionKind, string> = { pay: "Approved to pay", query: "Queried with supplier", hold: "On hold" };

/** Pay / query / hold buttons for one invoice. Paying a flagged invoice needs a written reason. */
export function DecisionBar(props: { id?: string; label: string; inv?: Invoice; status: "pass" | "review" | "hold"; findings: Finding[]; current?: Decision; from: string; onDecide: (d: Decision) => void; openRequest?: DecisionKind | null; clearRequest?: () => void }) {
  const { label, inv, status, findings, current, onDecide } = props;
  const [ask, setAsk] = useState<DecisionKind | null>(null);
  useEffect(() => {
    if (props.openRequest) {
      // Voice "pay Kaveri" opens the same confirmation as a click.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setAsk(props.openRequest);
      props.clearRequest?.();
    }
  }, [props.openRequest, props]);
  const record = (decision: DecisionKind, reason?: string) =>
    onDecide({ key: props.id ?? decisionKey(label, inv), invoice: label, supplier: inv?.supplier.name ?? label, number: inv?.invoiceNumber ?? "—", amount: inv?.totals.grandTotal ?? 0, currency: inv?.currency ?? undefined, decision, auditStatus: status, reason, at: new Date().toISOString() });

  return (
    <div className="decide">
      {current ? (
        <p className={`decided d-${current.decision}`}>
          <ShieldCheck size={16} weight="fill" aria-hidden="true" /> {LABEL[current.decision]} · {new Date(current.at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}
          {current.reason ? ` · “${current.reason}”` : ""}
          <button className="link-btn" onClick={() => setAsk(current.decision)}>
            Change
          </button>
        </p>
      ) : (
        <div className="decide-btns" role="group" aria-label={`Decision for ${inv?.supplier.name ?? label}`}>
          <button className="dbtn pay" onClick={() => setAsk("pay")}>
            <CheckCircle size={16} weight="fill" aria-hidden="true" /> Approve to pay
          </button>
          {status !== "pass" && inv && (
            <button className="dbtn query" onClick={() => setAsk("query")}>
              <ChatCircleText size={16} weight="fill" aria-hidden="true" /> Ask supplier to fix
            </button>
          )}
          <button className="dbtn hold" onClick={() => setAsk("hold")}>
            <HandPalm size={16} weight="fill" aria-hidden="true" /> Hold
          </button>
        </div>
      )}
      {ask === "pay" && <PayDialog status={status} inv={inv} label={label} findings={findings} onClose={() => setAsk(null)} onConfirm={(reason) => (record("pay", reason), setAsk(null))} />}
      {ask === "hold" && <HoldDialog onClose={() => setAsk(null)} onConfirm={(reason) => (record("hold", reason), setAsk(null))} />}
      {ask === "query" && inv && <DraftDialog inv={inv} findings={findings} from={props.from} onClose={() => setAsk(null)} onSent={() => (record("query"), setAsk(null))} />}
    </div>
  );
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button className="icon" onClick={onClose} aria-label="Close">
            <X size={20} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function PayDialog({ status, inv, label, findings, onClose, onConfirm }: { status: "pass" | "review" | "hold"; inv?: Invoice; label: string; findings: Finding[]; onClose: () => void; onConfirm: (reason?: string) => void }) {
  const [reason, setReason] = useState("");
  const [sure, setSure] = useState(false);
  const errors = findings.filter((f) => f.severity === "error");
  const bank = findings.some((f) => f.code === "bank-changed");
  const needsReason = status === "hold" || (status === "review" && getState().prefs.reviewNeedsReason);
  return (
    <Modal title={`Approve ${inv?.supplier.name ?? label} for payment?`} onClose={onClose}>
      <p>
        {inv?.invoiceNumber} · {money(inv?.totals.grandTotal, inv?.currency ?? "USD")}
      </p>
      {status === "hold" && (
        <div className="warn-box">
          <b>Vouch recommends holding this invoice.</b>
          <ul>
            {errors.map((f, i) => (
              <li key={i}>{f.title}</li>
            ))}
          </ul>
        </div>
      )}
      {bank && <p className="warn-box">The bank account has changed. Only pay after confirming it with the supplier on a phone number you already had.</p>}
      {needsReason && (
        <label className="field">
          Why are you approving it anyway? (saved in the decision log)
          <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} placeholder="e.g. Supplier confirmed by phone; corrected invoice promised" />
        </label>
      )}
      {status === "hold" && (
        <label className="check">
          <input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} /> I understand the input tax credit may be lost
        </label>
      )}
      <div className="modal-actions">
        <button className="primary" disabled={(needsReason && reason.trim().length < 5) || (status === "hold" && !sure)} onClick={() => onConfirm(reason.trim() || undefined)}>
          Approve to pay
        </button>
        <button className="ghost" onClick={onClose}>
          Cancel
        </button>
      </div>
    </Modal>
  );
}

function HoldDialog({ onClose, onConfirm }: { onClose: () => void; onConfirm: (reason?: string) => void }) {
  const [reason, setReason] = useState("");
  return (
    <Modal title="Put this invoice on hold?" onClose={onClose}>
      <label className="field">
        Note (optional)
        <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Waiting for corrected invoice" />
      </label>
      <div className="modal-actions">
        <button className="primary" onClick={() => onConfirm(reason.trim() || undefined)}>
          Hold
        </button>
        <button className="ghost" onClick={onClose}>
          Cancel
        </button>
      </div>
    </Modal>
  );
}

/** The Drafter agent writes the correction request; the user edits and sends it from their own email or WhatsApp. */
function DraftDialog({ inv, findings, from, onClose, onSent }: { inv: Invoice; findings: Finding[]; from: string; onClose: () => void; onSent: () => void }) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    let live = true;
    fetch("/api/assist", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ task: "draft", from, invoice: inv, findings }) })
      .then((r) => (r.ok ? (r.json() as Promise<Draft>) : Promise.reject(new Error(String(r.status)))))
      .catch(() => draftFallback(inv, findings.filter((f) => f.severity !== "info"), from))
      .then((d) => live && setDraft(d));
    return () => {
      live = false;
    };
  }, [inv, findings, from]);
  const full = draft ? `Subject: ${draft.subject}\n\n${draft.body}` : "";
  return (
    <Modal title={`Ask ${inv.supplier.name ?? "the supplier"} to fix ${inv.invoiceNumber ?? "the invoice"}`} onClose={onClose}>
      {!draft ? (
        <p className="cmd-thinking">The Drafter agent is writing the message…</p>
      ) : (
        <>
          <p className="by">Written by {draft.by === "template" ? "a template (AI unavailable)" : "the Drafter agent"}. Check it before sending.</p>
          <label className="field">
            Subject
            <input value={draft.subject} onChange={(e) => setDraft({ ...draft, subject: e.target.value })} />
          </label>
          <label className="field">
            Message
            <textarea value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} rows={11} />
          </label>
          <div className="modal-actions wrap">
            <button
              className="ghost"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(full);
                  setCopied(true);
                } catch {
                  /* ignore */
                }
              }}
            >
              <Copy size={16} aria-hidden="true" /> {copied ? "Copied" : "Copy"}
            </button>
            <a className="ghost" href={`mailto:?subject=${encodeURIComponent(draft.subject)}&body=${encodeURIComponent(draft.body)}`}>
              <EnvelopeSimple size={16} aria-hidden="true" /> Open in email
            </a>
            <a className="ghost" href={`https://wa.me/?text=${encodeURIComponent(full)}`} target="_blank" rel="noreferrer">
              <WhatsappLogo size={16} aria-hidden="true" /> WhatsApp
            </a>
            <button className="primary" onClick={onSent}>
              Mark as queried
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}

/** After you verify a changed bank account with the supplier, Vouch learns it. Never before. */
export function ConfirmBank({ inv, onConfirm }: { inv: Invoice; onConfirm: () => void }) {
  const [open, setOpen] = useState(false);
  const [called, setCalled] = useState(false);
  return (
    <>
      <button className="link-btn" onClick={() => setOpen(true)}>
        I've verified the new bank account
      </button>
      {open && (
        <Modal title="Save the new bank account?" onClose={() => setOpen(false)}>
          <p>
            Vouch will remember account <b className="mono">…{(inv.bankAccount ?? "").slice(-4)}</b> for {inv.supplier.name}, and stop flagging it.
          </p>
          <label className="check">
            <input type="checkbox" checked={called} onChange={(e) => setCalled(e.target.checked)} /> I called the supplier on a number I already had (not one printed on this invoice) and they confirmed the change
          </label>
          <div className="modal-actions">
            <button className="primary" disabled={!called} onClick={() => (onConfirm(), setOpen(false))}>
              Save new account
            </button>
            <button className="ghost" onClick={() => setOpen(false)}>
              Cancel
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}

export function decisionsCsv(list: Decision[]): string {
  const esc = (s: string | number | undefined) => `"${String(s ?? "").replace(/"/g, '""')}"`;
  return ["When,Supplier,Invoice no,Amount,Currency,Vouch status,Decision,Reason", ...list.map((d) => [d.at, d.supplier, d.number, d.amount, d.currency ?? "", d.auditStatus, d.decision, d.reason].map(esc).join(","))].join("\n");
}
