import { useState } from "react";
import { ChatCircleText, PaperPlaneRight, Calculator } from "@phosphor-icons/react";
import { planQuestion, runQuery, type AskAnswer, type Query } from "../../lib/ask";
import { askRows } from "../lib/insights";
import { localToday, money } from "../lib/client";
import { getState, navigate, useStore } from "../store";
import { StatusPill } from "./Inbox";

const SUGGEST = ["How much tax is at risk?", "What do I need to pay this week?", "Which invoices are overdue?", "Who do we spend the most with?", "What's our biggest invoice?", "Show invoices with a bank problem"];

async function plan(text: string, suppliers: string[]): Promise<{ query: Query; by: string }> {
  const today = localToday();
  try {
    const r = await fetch("/api/assist", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ task: "ask", text, suppliers, today }), signal: AbortSignal.timeout(25_000) });
    if (!r.ok) throw new Error(String(r.status));
    return (await r.json()) as { query: Query; by: string };
  } catch {
    return { query: planQuestion(text, suppliers, today), by: "rules" }; // offline: the rule planner still works
  }
}

/** Ask your invoices: the Analyst agent plans the query, code computes the answer. */
export function Ask() {
  const invoices = useStore((s) => s.invoices);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<Array<{ q: string; a: AskAnswer }>>([]);

  async function ask(text: string) {
    const t = text.trim();
    if (!t || busy) return;
    setBusy(true);
    const rows = askRows(getState());
    const { query, by } = await plan(t, [...new Set(rows.map((r) => r.supplier))]);
    setLog((l) => [{ q: t, a: runQuery(query, rows, localToday(), by) }, ...l].slice(0, 10));
    setQ("");
    setBusy(false);
  }
  const rowsById = new Map(askRows(getState()).map((r) => [r.id, r]));

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Ask your invoices</h1>
          <p className="sub">Ask in plain words. The Analyst agent works out which invoices and which measure; code then computes every number from your data, so nothing is made up.</p>
        </div>
      </div>
      {!invoices.length ? (
        <div className="empty-state">
          <ChatCircleText size={48} weight="duotone" aria-hidden="true" />
          <h2>Nothing to ask about yet</h2>
          <p>Run an audit first, or load the sample invoices.</p>
          <button className="primary" onClick={() => navigate("/audit")}>
            Go to the Audit room
          </button>
        </div>
      ) : (
        <>
          <form
            className="ask-box"
            onSubmit={(e) => {
              e.preventDefault();
              void ask(q);
            }}
          >
            <label htmlFor="ask-q" className="sr-only">
              Your question
            </label>
            <input id="ask-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. How much did Kaveri bill us in December?" autoComplete="off" />
            <button className="primary" disabled={busy || !q.trim()}>
              <PaperPlaneRight size={18} weight="fill" aria-hidden="true" /> {busy ? "Thinking…" : "Ask"}
            </button>
          </form>
          <div className="ask-chips" aria-label="Example questions">
            {SUGGEST.map((s) => (
              <button key={s} className="chip" onClick={() => void ask(s)} disabled={busy}>
                {s}
              </button>
            ))}
          </div>
          <div className="ask-log" aria-live="polite">
            {log.map(({ q: question, a }, i) => (
              <article key={i} className="ask-turn">
                <p className="ask-q">{question}</p>
                <div className="ask-a">
                  <p className="ask-answer">{a.answer}</p>
                  <p className="ask-how">
                    <Calculator size={14} aria-hidden="true" /> {a.how} Plan by {a.by === "rules" ? "the rule planner" : `the Analyst agent (${a.by})`}; numbers computed by code.
                  </p>
                  {a.ids.length > 0 && (
                    <ul className="srows">
                      {a.ids.slice(0, 8).map((id) => {
                        const r = rowsById.get(id);
                        if (!r) return null;
                        return (
                          <li key={id}>
                            <StatusPill s={r.status} />
                            <button className="link-plain" onClick={() => navigate(`/inbox/${encodeURIComponent(id)}`)}>
                              {r.supplier} · {r.number}
                            </button>
                            <span className="amt">{money(r.total, r.currency)}</span>
                            <span className="muted">{r.due ? `due ${r.due}` : ""}</span>
                          </li>
                        );
                      })}
                      {a.ids.length > 8 && <li className="muted">and {a.ids.length - 8} more</li>}
                    </ul>
                  )}
                </div>
              </article>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
