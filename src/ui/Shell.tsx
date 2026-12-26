import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { LogoMark } from "./Logo";
import { entitiesOf } from "../../lib/tax";
import { localToday } from "../lib/client";
import {
  SquaresFour,
  Tray,
  Robot,
  SealCheck, ChatCircleText,
  Storefront,
  ChartBar,
  Wallet,
  ClipboardText,
  Receipt,
  GearSix,
  MagnifyingGlass,
  Plus,
  Microphone,
  Bell,
  UploadSimple,
  Lightning,
  List,
  X,
  ArrowsClockwise,
  Buildings,
  CheckCircle,
  Warning,
  Info,
} from "@phosphor-icons/react";
import { addFiles, addSamples, applyActions, latestRecords, navigate, recordInfo, resetDemo, runAudit, useStore, type State } from "../store";
import { Menu } from "./Menu";
import { CommandBar } from "../components/CommandBar";

export const NAV = [
  { to: "/", label: "Overview", Icon: SquaresFour, group: "Work" },
  { to: "/inbox", label: "Inbox", Icon: Tray, group: "Work" },
  { to: "/audit", label: "Audit room", Icon: Robot, group: "Work" },
  { to: "/approvals", label: "Approvals", Icon: SealCheck, group: "Work" },
  { to: "/ask", label: "Ask", Icon: ChatCircleText, group: "Work" },
  { to: "/payments", label: "Payments", Icon: Wallet, group: "Money" },
  { to: "/orders", label: "Purchase orders", Icon: ClipboardText, group: "Money" },
  { to: "/tax", label: "Tax & filing", Icon: Receipt, group: "Money" },
  { to: "/suppliers", label: "Suppliers", Icon: Storefront, group: "Records" },
  { to: "/reports", label: "Reports", Icon: ChartBar, group: "Records" },
  { to: "/settings", label: "Settings", Icon: GearSix, group: "Records" },
] as const;

const dueSoonCount = (s: State) => {
  const today = localToday();
  const week = new Date(Date.parse(today) + 7 * 86400000).toISOString().slice(0, 10);
  return latestRecords(s.invoices).filter((r) => !s.paid[r.id] && s.decisions.some((d) => d.key === r.id && d.decision === "pay") && (recordInfo(r, s).due ?? "9999") <= week).length;
};
const pendingCount = (s: State) => s.invoices.filter((r) => r.status !== "pass" && !s.decisions.some((d) => d.key === r.id)).length;

export function Shell({ path, children }: { path: string; children: React.ReactNode }) {
  const pending = useStore(pendingCount);
  const dueSoon = useStore(dueSoonCount);
  const phase = useStore((s) => s.phase);
  const docs = useStore((s) => s.docs.length);
  const [drawerAt, setDrawerAt] = useState<string | null>(null);
  const drawer = drawerAt === path;
  const setDrawer = (v: boolean) => setDrawerAt(v ? path : null);
  const [palette, setPalette] = useState(false);
  const [voice, setVoice] = useState(false);
  const file = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette((p) => !p);
      }
      if (e.key === "/" && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) {
        e.preventDefault();
        setPalette(true);
      }
    };
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, []);

  const section = "/" + (path.split("/")[1] ?? "");
  return (
    <div className={`shell ${drawer ? "drawer-open" : ""}`}>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <aside className="side" aria-label="Main navigation">
        <div className="side-brand">
          <LogoMark size={36} />
          <span>
            <b>Vouch</b>
            <small>AI accounts payable</small>
          </span>
          <button className="icon only-mobile" onClick={() => setDrawer(false)} aria-label="Close menu">
            <X size={20} />
          </button>
        </div>
        <nav>
          {NAV.map(({ to, label, Icon, group }, i) => {
            const on = to === "/" ? section === "/" : section === to;
            return (
              <Fragment key={to}>
              {(i === 0 || NAV[i - 1].group !== group) && <span className="nav-group">{group}</span>}
              <a
                href={`#${to}`}
                className={on ? "on" : ""}
                aria-current={on ? "page" : undefined}
                onClick={(e) => {
                  e.preventDefault();
                  navigate(to);
                }}
              >
                <Icon size={20} weight={on ? "fill" : "duotone"} aria-hidden="true" />
                <span>{label}</span>
                {to === "/approvals" && pending > 0 && <em className="badge">{pending}</em>}
                {to === "/audit" && phase === "running" && <em className="live" aria-label="running" />}
                {to === "/payments" && dueSoon > 0 && <em className="badge warn">{dueSoon}</em>}
              </a>
              </Fragment>
            );
          })}
        </nav>
        <BusinessCard />
      </aside>
      <div className="scrim" onClick={() => setDrawer(false)} aria-hidden="true" />

      <div className="main-col">
        <header className="top">
          <button className="icon only-mobile" onClick={() => setDrawer(true)} aria-label="Open menu">
            <List size={22} />
          </button>
          <button className="search" onClick={() => setPalette(true)} aria-label="Search and commands">
            <MagnifyingGlass size={18} aria-hidden="true" />
            <span>Search invoices, suppliers, actions…</span>
            <kbd>Ctrl K</kbd>
          </button>
          <div className="top-actions">
            <button className={`icon-pill ${voice ? "on" : ""}`} onClick={() => setVoice((v) => !v)} aria-label="Talk to Vouch" aria-expanded={voice}>
              <Microphone size={20} weight="fill" aria-hidden="true" />
            </button>
            <Notifications />
            <Menu
              label="New audit"
              className="primary new-btn"
              button={
                <>
                  <Plus size={18} weight="bold" aria-hidden="true" /> <span className="long">New audit</span>
                </>
              }
              items={[
                { label: "Upload invoices…", icon: <UploadSimple size={18} />, onSelect: () => file.current?.click() },
                { label: "Load 9 sample invoices", icon: <Lightning size={18} />, onSelect: () => addSamples().then(() => navigate("/audit")) },
                { label: "Speak an invoice", icon: <Microphone size={18} />, onSelect: () => setVoice(true) },
                "sep",
                { label: docs ? `Run audit on ${docs} document${docs === 1 ? "" : "s"}` : "Run audit (add documents first)", icon: <Robot size={18} />, disabled: !docs || phase === "running", onSelect: () => runAudit() },
              ]}
            />
            <input
              ref={file}
              type="file"
              hidden
              multiple
              accept="application/pdf,image/*,text/plain,.eml,message/rfc822"
              onChange={(e) => {
                if (e.target.files) addFiles(e.target.files).then(() => navigate("/audit"));
                e.target.value = "";
              }}
            />
          </div>
        </header>
        {voice && (
          <div className="voice-panel">
            <CommandBar onApply={(a) => (setVoice(false), applyActions(a))} busy={phase === "running"} />
          </div>
        )}
        <main id="main" className="page-wrap">
          {children}
        </main>
      </div>
      {palette && <Palette onClose={() => setPalette(false)} openVoice={() => setVoice(true)} openUpload={() => file.current?.click()} />}
      <Toasts />
    </div>
  );
}

function BusinessCard() {
  const profile = useStore((s) => s.profile);
  return (
    <div className="biz">
      <Menu
        label="Business menu"
        align="start"
        className="biz-btn"
        button={
          <>
            <Buildings size={20} weight="duotone" aria-hidden="true" />
            <span>
              <b>{profile.name ?? "Your business"}</b>
              <small>
                {entitiesOf(profile).length} compan{entitiesOf(profile).length === 1 ? "y" : "ies"} · {profile.homeCurrency ?? "USD"}
              </small>
            </span>
          </>
        }
        items={[
          { heading: "Business" },
          { label: "Business settings", icon: <GearSix size={18} />, onSelect: () => navigate("/settings") },
          { label: "Supplier memory", icon: <Storefront size={18} />, onSelect: () => navigate("/suppliers") },
          "sep",
          { label: "Reset to demo data", icon: <ArrowsClockwise size={18} />, danger: true, onSelect: resetDemo },
        ]}
      />
    </div>
  );
}

function Notifications() {
  const activity = useStore((s) => s.activity);
  const [seen, setSeen] = useState(activity.length);
  const unread = Math.max(0, activity.length - seen);
  const recent = [...activity].reverse().slice(0, 8);
  return (
    <span className="notif" onClick={() => setSeen(activity.length)}>
      <Menu
        label={`Activity${unread ? `, ${unread} new` : ""}`}
        className="icon-pill"
        button={
          <>
            <Bell size={20} weight="fill" aria-hidden="true" />
            {unread > 0 && <em className="dot">{unread}</em>}
          </>
        }
        items={
          recent.length
            ? [{ heading: "Recent activity" }, ...recent.map((a) => ({ label: a.text, hint: new Date(a.at).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }), onSelect: () => a.to && navigate(a.to) }))]
            : [{ heading: "No activity yet. Run an audit to begin." }]
        }
      />
    </span>
  );
}

function Toasts() {
  const toasts = useStore((s) => s.toasts);
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast t-${t.tone}`}>
          {t.tone === "ok" ? <CheckCircle size={18} weight="fill" /> : t.tone === "warn" ? <Warning size={18} weight="fill" /> : <Info size={18} weight="fill" />}
          <span>{t.text}</span>
        </div>
      ))}
    </div>
  );
}

/** Ctrl+K: jump to any page, invoice or supplier, or run an action. */
function Palette({ onClose, openVoice, openUpload }: { onClose: () => void; openVoice: () => void; openUpload: () => void }) {
  const invoices = useStore((s) => s.invoices);
  const memory = useStore((s) => s.memory);
  const [q, setQ] = useState("");
  const [i, setI] = useState(0);
  const items = useMemo(() => {
    const all: Array<{ group: string; label: string; sub?: string; run: () => void }> = [
      ...NAV.map((n) => ({ group: "Go to", label: n.label, run: () => navigate(n.to) })),
      { group: "Actions", label: "Load 9 sample invoices", run: () => addSamples().then(() => navigate("/audit")) },
      { group: "Actions", label: "Run audit", run: () => runAudit() },
      { group: "Actions", label: "Upload invoices", run: openUpload },
      { group: "Actions", label: "Talk to Vouch (voice)", run: openVoice },
      { group: "Actions", label: "Show invoices on hold", run: () => navigate("/inbox?status=hold") },
      ...[...invoices].reverse().map((r) => ({ group: "Invoices", label: `${r.invoice.supplier.name ?? r.label} · ${r.invoice.invoiceNumber ?? ""}`, sub: r.status.toUpperCase(), run: () => navigate(`/inbox/${encodeURIComponent(r.id)}`) })),
      ...memory.map((m) => ({ group: "Suppliers", label: m.name, sub: m.taxId, run: () => navigate(`/suppliers/${m.taxId}`) })),
    ];
    const t = q.trim().toLowerCase();
    return (t ? all.filter((x) => (x.label + " " + (x.sub ?? "")).toLowerCase().includes(t)) : all).slice(0, 14);
  }, [q, invoices, memory, openUpload, openVoice]);
  const choose = (k: number) => {
    const it = items[k];
    if (!it) return;
    onClose();
    it.run();
  };
  return (
    <div className="palette-back" onClick={onClose}>
      <div className="palette" role="dialog" aria-modal="true" aria-label="Search and commands" onClick={(e) => e.stopPropagation()}>
        <div className="palette-in">
          <MagnifyingGlass size={20} aria-hidden="true" />
          <input
            autoFocus
            value={q}
            onChange={(e) => (setQ(e.target.value), setI(0))}
            placeholder="Type a page, supplier, invoice number or action"
            aria-label="Search"
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") setI((x) => Math.min(items.length - 1, x + 1));
              else if (e.key === "ArrowUp") setI((x) => Math.max(0, x - 1));
              else if (e.key === "Enter") choose(i);
              else if (e.key === "Escape") onClose();
              else return;
              e.preventDefault();
            }}
          />
          <kbd>Esc</kbd>
        </div>
        <ul className="palette-list" role="listbox" aria-label="Results">
          {items.map((it, k) => (
            <li key={k} role="option" aria-selected={k === i} className={k === i ? "on" : ""} onMouseEnter={() => setI(k)} onClick={() => choose(k)}>
              <span className="pg">{it.group}</span>
              <span className="pl">{it.label}</span>
              {it.sub && <span className="ps">{it.sub}</span>}
            </li>
          ))}
          {!items.length && <li className="empty">Nothing matches “{q}”.</li>}
        </ul>
      </div>
    </div>
  );
}
