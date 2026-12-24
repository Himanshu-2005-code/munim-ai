import { useState } from "react";
import { CaretRight, Wrench } from "@phosphor-icons/react";
import type { TraceEvent } from "../../lib/schema";
import { AgentIcon } from "./AgentIcon";

type Row = Extract<TraceEvent, { type: "agent" } | { type: "tool" }>;

/** The live agent room: every agent step and tool call, in order, with timings. */
export function Trace({ events, startedAt }: { events: TraceEvent[]; startedAt: number | null }) {
  const rows = events.filter((e): e is Row => e.type === "agent" || e.type === "tool");
  if (!rows.length) return <p className="trace-empty">Agent activity will appear here as it happens.</p>;
  return (
    <ol className="trace" aria-live="polite">
      {rows.map((e, i) => (
        <TraceRow key={i} e={e} t={startedAt ? (e.at - startedAt) / 1000 : 0} />
      ))}
    </ol>
  );
}

function TraceRow({ e, t }: { e: Row; t: number }) {
  const [open, setOpen] = useState(false);
  if (e.type === "tool") {
    return (
      <li className="trace-row tool">
        <span className="t">{t.toFixed(1)}s</span>
        <AgentIcon name={e.agent} size={16} />
        <button className="tool-btn" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          <Wrench size={14} weight="bold" aria-hidden="true" />
          <span>
            {e.agent} called <code>{e.tool}</code>
            {e.invoice ? ` on ${short(e.invoice)}` : ""} · {e.ms} ms
          </span>
          <CaretRight size={12} weight="bold" className={open ? "rot" : ""} aria-hidden="true" />
        </button>
        {open && (
          <div className="tool-io">
            <p>Input</p>
            <pre>{JSON.stringify(e.input, null, 1).slice(0, 1500)}</pre>
            <p>Output</p>
            <pre>{JSON.stringify(e.output, null, 1).slice(0, 2500)}</pre>
          </div>
        )}
      </li>
    );
  }
  return (
    <li className={`trace-row s-${e.status}`}>
      <span className="t">{t.toFixed(1)}s</span>
      <AgentIcon name={e.agent} size={16} />
      <p>
        <strong>{e.agent}</strong>
        {e.invoice && <span className="inv"> · {short(e.invoice)}</span>} <span className="msg">{e.message}</span>
        {e.ms != null && <span className="ms"> {(e.ms / 1000).toFixed(1)}s</span>}
      </p>
    </li>
  );
}

const short = (s: string) => s.replace(/\.(pdf|png|jpe?g|webp|txt)$/i, "").replace(/^\d+-/, "");
