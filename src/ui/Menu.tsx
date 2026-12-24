import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";

export interface MenuItem {
  label: string;
  icon?: React.ReactNode;
  hint?: string;
  danger?: boolean;
  disabled?: boolean;
  onSelect: () => void;
}

/**
 * Accessible dropdown menu: opens on click, Enter, Space or ArrowDown; arrow keys move;
 * Esc or a click outside closes; focus returns to the button.
 */
export function Menu({ label, button, items, align = "end", className = "" }: { label: string; button: React.ReactNode; items: Array<MenuItem | "sep" | { heading: string }>; align?: "start" | "end"; className?: string }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<React.CSSProperties>({});
  const btn = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const id = useId();

  const place = () => {
    const r = btn.current!.getBoundingClientRect();
    const W = window.innerWidth,
      H = window.innerHeight;
    const up = r.bottom > H * 0.6;
    const end = align === "end" || r.left + 260 > W;
    setPos({
      ...(up ? { bottom: H - r.top + 6, maxHeight: r.top - 12 } : { top: r.bottom + 6, maxHeight: H - r.bottom - 12 }),
      ...(end ? { right: Math.max(8, W - r.right) } : { left: Math.max(8, r.left) }),
      overflowY: "auto",
    });
  };
  useEffect(() => {
    if (!open) return;
    const first = list.current?.querySelector<HTMLElement>("[role=menuitem]:not([aria-disabled=true])");
    first?.focus();
    const close = (e: MouseEvent) => {
      if (!list.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setOpen(false);
    };
    const onScroll = () => setOpen(false);
    document.addEventListener("mousedown", close);
    window.addEventListener("resize", onScroll);
    return () => {
      document.removeEventListener("mousedown", close);
      window.removeEventListener("resize", onScroll);
    };
  }, [open]);

  function onKey(e: React.KeyboardEvent) {
    const els = Array.from(list.current?.querySelectorAll<HTMLElement>("[role=menuitem]:not([aria-disabled=true])") ?? []);
    const i = els.indexOf(document.activeElement as HTMLElement);
    if (e.key === "ArrowDown") (els[(i + 1) % els.length] ?? els[0])?.focus();
    else if (e.key === "ArrowUp") (els[(i - 1 + els.length) % els.length] ?? els[0])?.focus();
    else if (e.key === "Home") els[0]?.focus();
    else if (e.key === "End") els.at(-1)?.focus();
    else if (e.key === "Escape" || e.key === "Tab") {
      setOpen(false);
      btn.current?.focus();
    } else return;
    e.preventDefault();
  }

  return (
    <>
      <button
        ref={btn}
        className={`menu-btn ${className}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-label={label}
        onClick={(e) => {
          e.stopPropagation();
          place();
          setOpen((o) => !o);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            place();
            setOpen(true);
          }
        }}
      >
        {button}
      </button>
      {open &&
        createPortal(
          <div ref={list} id={id} role="menu" aria-label={label} className="menu" style={pos} onKeyDown={onKey}>
            {items.map((it, i) =>
              it === "sep" ? (
                <hr key={i} />
              ) : "heading" in it ? (
                <p key={i} className="menu-h">
                  {it.heading}
                </p>
              ) : (
                <button
                  key={i}
                  role="menuitem"
                  tabIndex={-1}
                  aria-disabled={it.disabled || undefined}
                  className={`menu-item ${it.danger ? "danger" : ""}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (it.disabled) return;
                    setOpen(false);
                    btn.current?.focus();
                    it.onSelect();
                  }}
                >
                  {it.icon}
                  <span>{it.label}</span>
                  {it.hint && <kbd>{it.hint}</kbd>}
                </button>
              ),
            )}
          </div>,
          document.body,
        )}
    </>
  );
}
