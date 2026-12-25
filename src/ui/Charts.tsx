/*
  Small, dependency-free SVG charts. One series per chart, one colour, values labelled,
  a hover tooltip on every mark, and a hidden table for screen readers.
*/
import { useState } from "react";

export interface Datum {
  label: string;
  value: number;
  hint?: string;
}

/** Horizontal bars: magnitude by category, biggest first. */
export function HBars({ data, format, title }: { data: Datum[]; format: (n: number) => string; title: string }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <figure className="hbars" aria-label={title}>
      <ul>
        {data.map((d) => (
          <li key={d.label} title={`${d.label}: ${format(d.value)}${d.hint ? ` · ${d.hint}` : ""}`}>
            <span className="hb-l">{d.label}</span>
            <span className="hb-t">
              <i style={{ width: `${Math.max(2, (d.value / max) * 100)}%` }} />
            </span>
            <span className="hb-v">{format(d.value)}</span>
          </li>
        ))}
      </ul>
      <SrTable title={title} data={data} format={format} />
    </figure>
  );
}

/** Vertical columns over time (cash forecast). */
export function Columns({ data, format, title, height = 160 }: { data: Datum[]; format: (n: number) => string; title: string; height?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...data.map((d) => d.value));
  const w = 100 / data.length;
  return (
    <figure className="columns" aria-label={title}>
      <div className="col-plot" style={{ height }} onMouseLeave={() => setHover(null)}>
        <div className="col-grid" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
        {data.map((d, i) => (
          <button
            key={d.label}
            type="button"
            className={`col ${hover === i ? "on" : ""}`}
            style={{ left: `${i * w}%`, width: `${w}%` }}
            onMouseEnter={() => setHover(i)}
            onFocus={() => setHover(i)}
            onBlur={() => setHover(null)}
            aria-label={`${d.label}: ${format(d.value)}${d.hint ? `, ${d.hint}` : ""}`}
          >
            <i style={{ height: `${(d.value / max) * 100}%` }} />
          </button>
        ))}
        {hover != null && (
          <div className="col-tip" style={{ left: `${(hover + 0.5) * w}%` }} role="status">
            <b>{format(data[hover].value)}</b>
            <span>
              {data[hover].label}
              {data[hover].hint ? ` · ${data[hover].hint}` : ""}
            </span>
          </div>
        )}
      </div>
      <div className="col-axis" aria-hidden="true">
        {data.map((d) => (
          <span key={d.label} style={{ width: `${w}%` }}>
            {d.label}
          </span>
        ))}
      </div>
      <SrTable title={title} data={data} format={format} />
    </figure>
  );
}

/** Ring showing parts of a whole (status split). Each part is labelled in the legend beside it. */
export function Ring({ parts, center, title }: { parts: Array<{ label: string; value: number; cls: string }>; center: React.ReactNode; title: string }) {
  const total = parts.reduce((a, p) => a + p.value, 0) || 1;
  const r = 40,
    c = 2 * Math.PI * r;
  const shown = parts.filter((p) => p.value > 0);
  const starts = shown.map((_, i) => shown.slice(0, i).reduce((a, p) => a + (p.value / total) * c, 0));
  return (
    <figure className="ring" aria-label={title}>
      <svg viewBox="0 0 100 100" role="img" aria-label={parts.map((p) => `${p.label} ${p.value}`).join(", ")}>
        <circle cx="50" cy="50" r={r} className="ring-bg" />
        {shown.map((p, i) => {
          const len = Math.max(0, (p.value / total) * c - 2);
          return (
            <circle key={p.label} cx="50" cy="50" r={r} className={`ring-seg ${p.cls}`} strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-starts[i]}>
              <title>{`${p.label}: ${p.value}`}</title>
            </circle>
          );
        })}
      </svg>
      <div className="ring-c">{center}</div>
    </figure>
  );
}

function SrTable({ title, data, format }: { title: string; data: Datum[]; format: (n: number) => string }) {
  return (
    <table className="sr-only">
      <caption>{title}</caption>
      <tbody>
        {data.map((d) => (
          <tr key={d.label}>
            <th scope="row">{d.label}</th>
            <td>{format(d.value)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
