import { useRef, useState, type ReactNode } from "react";
import { DownloadSimple, UploadSimple, Trash, ArrowsClockwise, Storefront, CheckCircle, Warning } from "@phosphor-icons/react";
import { Plus } from "@phosphor-icons/react";
import { OPTIONAL_CHECKS, type Entity } from "../../lib/schema";
import { entitiesOf, regionOfCountry, validateTaxId } from "../../lib/tax";
import { CURRENCIES } from "../../lib/fx";
import { deleteAllData, exportData, forgetMemory, importData, navigate, refreshFx, removeEntity, resetDemo, saveEntity, setPrefs, setProfile, toast, useStore, type Prefs } from "../store";
import { COUNTRY_NAMES, flag, money, saveFile } from "../lib/client";
import { VOICE_LANGS } from "../components/CommandBar";

const SECTIONS = [
  ["business", "Companies"],
  ["money", "Money"],
  ["orders", "Purchase orders"],
  ["checks", "Tax checks"],
  ["approvals", "Approvals"],
  ["messages", "Supplier messages"],
  ["look", "Look and feel"],
  ["motion", "Motion and 3D"],
  ["voice", "Voice"],
  ["data", "Your data"],
] as const;

/** A row of mutually exclusive choices. */
function Choice<T extends string>({ label, value, options, onChange, hint }: { label: string; value: T; options: Array<[T, string]>; onChange: (v: T) => void; hint?: string }) {
  return (
    <div className="set-row">
      <div className="set-label">
        <span id={`l-${label}`}>{label}</span>
        {hint && <small>{hint}</small>}
      </div>
      <div className="seg-ctl" role="radiogroup" aria-labelledby={`l-${label}`}>
        {options.map(([v, t]) => (
          <button key={v} role="radio" aria-checked={value === v} className={value === v ? "on" : ""} onClick={() => onChange(v)}>
            {t}
          </button>
        ))}
      </div>
    </div>
  );
}

function Toggle({ label, hint, checked, onChange, disabled }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className="set-row toggle-row">
      <span className="set-label">
        <span>{label}</span>
        {hint && <small>{hint}</small>}
      </span>
      <input type="checkbox" role="switch" className="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="set-row field-row">
      <span className="set-label">
        <span>{label}</span>
        {hint && <small>{hint}</small>}
      </span>
      {children}
    </label>
  );
}

export function Settings() {
  const profile = useStore((s) => s.profile);
  const prefs = useStore((s) => s.prefs);
  const memory = useStore((s) => s.memory);
  const audits = useStore((s) => s.audits);
  const decisions = useStore((s) => s.decisions);
  const fileRef = useRef<HTMLInputElement>(null);
  const [limitText, setLimitText] = useState(String(profile.approvalLimit ?? ""));
  const fx = useStore((s) => s.fx);
  const skip = new Set(profile.skipChecks ?? []);
  const p = <K extends keyof Prefs>(k: K) => (v: Prefs[K]) => setPrefs({ [k]: v } as Partial<Prefs>);

  return (
    <div className="page settings-page">
      <div className="page-head">
        <div>
          <h1>Settings</h1>
          <p className="sub">Changes save as you make them, on this device.</p>
        </div>
      </div>
      <div className="settings-layout">
        <nav className="set-nav" aria-label="Settings sections">
          {SECTIONS.map(([id, t]) => (
            <a key={id} href={`#/settings`} onClick={(e) => (e.preventDefault(), document.getElementById(`set-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" }))}>
              {t}
            </a>
          ))}
        </nav>
        <div className="set-body">
          <section id="set-business" className="set-sec">
            <h2>Companies</h2>
            <p className="set-intro">Each invoice is checked under the tax rules of the company it is billed to. Vouch matches companies by tax number, then by name.</p>
            <Field label="Group or business name">
              <input value={profile.name ?? ""} onChange={(e) => setProfile({ name: e.target.value })} />
            </Field>
            <EntityEditor />
          </section>

          <section id="set-money" className="set-sec">
            <h2>Money</h2>
            <Field label="Home currency" hint={`Dashboards, the approval limit and tax at risk use this. Rates: ${fx.source}, ${fx.date}.`}>
              <select value={profile.homeCurrency ?? "USD"} onChange={(e) => setProfile({ homeCurrency: e.target.value })}>
                {CURRENCIES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </Field>
            <div className="set-row">
              <span className="set-label">
                <span>Exchange rates</span>
                <small>Daily reference rates from the European Central Bank; built-in rates if offline.</small>
              </span>
              <button className="ghost small" onClick={() => refreshFx(true)}>
                <ArrowsClockwise size={14} aria-hidden="true" /> Update now
              </button>
            </div>
            <Field label="Default payment terms (days)" hint="Used when an invoice shows no due date or terms.">
              <input inputMode="numeric" value={profile.defaultTermsDays ?? 30} onChange={(e) => setProfile({ defaultTermsDays: Math.min(365, Number(e.target.value.replace(/\D/g, "")) || 0) })} />
            </Field>
          </section>

          <section id="set-orders" className="set-sec">
            <h2>Purchase orders</h2>
            <Choice
              label="Price tolerance"
              hint="How much above the PO price an invoice may be before it's flagged."
              value={String(profile.priceTolerance ?? 2)}
              options={[
                ["0", "Exact"],
                ["2", "2%"],
                ["5", "5%"],
                ["10", "10%"],
              ]}
              onChange={(v) => setProfile({ priceTolerance: Number(v) })}
            />
            <Choice
              label="Quantity over receipt"
              hint="Billing for more than was delivered."
              value={String(profile.qtyTolerance ?? 0)}
              options={[
                ["0", "Never"],
                ["5", "Up to 5%"],
                ["10", "Up to 10%"],
              ]}
              onChange={(v) => setProfile({ qtyTolerance: Number(v) })}
            />
            <Toggle label="Every invoice must quote a PO" hint="Invoices without a PO number go to review." checked={!!profile.requirePo} onChange={(v) => setProfile({ requirePo: v })} />
          </section>

          <section id="set-checks" className="set-sec">
            <h2>Tax checks</h2>
            <p className="set-intro">Tax-number check digits, tax maths, local tax rules and changed bank accounts are always checked.</p>
            <Choice
              label="India: missing e-invoice number (IRN)"
              hint="E-invoicing is required for suppliers above ₹5 crore turnover."
              value={profile.irn ?? "info"}
              options={[
                ["info", "Note only"],
                ["warning", "Needs review"],
                ["error", "Hold"],
              ]}
              onChange={(v) => setProfile({ irn: v })}
            />
            {OPTIONAL_CHECKS.map((c) => {
              const on = !c.codes.some((x) => skip.has(x));
              return (
                <Toggle
                  key={c.label}
                  label={c.label}
                  hint={c.detail}
                  checked={on}
                  onChange={(v) => {
                    const next = new Set(skip);
                    for (const x of c.codes) if (v) next.delete(x);
                    else next.add(x);
                    setProfile({ skipChecks: [...next] });
                  }}
                />
              );
            })}
            <Choice
              label="Large bill means"
              hint="Compared with the supplier's average invoice."
              value={String(profile.unusualMultiple ?? 3)}
              options={[
                ["2", "2× usual"],
                ["3", "3× usual"],
                ["5", "5× usual"],
              ]}
              onChange={(v) => setProfile({ unusualMultiple: Number(v) })}
            />
            <Toggle label="Second look by the Investigator agent" hint="Re-reads up to 4 invoices with serious problems to catch misreads. Off makes audits faster and cheaper." checked={profile.investigate !== false} onChange={(v) => setProfile({ investigate: v })} />
          </section>

          <section id="set-approvals" className="set-sec">
            <h2>Approvals</h2>
            <Field label={`Approval limit (${profile.homeCurrency ?? "USD"})`} hint={profile.approvalLimit ? `Bills split to stay just under ${money(profile.approvalLimit, profile.homeCurrency ?? "USD")} are flagged.` : "Leave empty to skip split-billing checks."}>
              <input
                inputMode="numeric"
                value={limitText}
                onChange={(e) => {
                  const t = e.target.value.replace(/[^\d]/g, "");
                  setLimitText(t);
                  setProfile({ approvalLimit: Number(t) || undefined });
                }}
              />
            </Field>
            <Toggle label="Approving a held invoice needs a reason" hint="Always on. Every override is logged." checked disabled onChange={() => {}} />
            <Toggle label="Approving a Review invoice needs a reason" checked={prefs.reviewNeedsReason} onChange={p("reviewNeedsReason")} />
          </section>

          <section id="set-messages" className="set-sec">
            <h2>Supplier messages</h2>
            <p className="set-intro">Used to sign the messages Vouch drafts when you ask a supplier to fix an invoice.</p>
            <Field label="Your name">
              <input value={prefs.signName} placeholder="e.g. Himanshu, Accounts" onChange={(e) => setPrefs({ signName: e.target.value })} />
            </Field>
            <Field label="Phone for replies">
              <input value={prefs.signPhone} inputMode="tel" placeholder="Optional" onChange={(e) => setPrefs({ signPhone: e.target.value })} />
            </Field>
          </section>

          <section id="set-look" className="set-sec">
            <h2>Look and feel</h2>
            <Choice
              label="Theme"
              value={prefs.theme}
              options={[
                ["light", "Light"],
                ["dark", "Dark"],
                ["system", "Match device"],
              ]}
              onChange={p("theme")}
            />
            <Choice
              label="Text size"
              value={prefs.textSize}
              options={[
                ["normal", "Normal"],
                ["large", "Large"],
              ]}
              onChange={p("textSize")}
            />
            <Choice
              label="Spacing"
              hint="Compact fits more rows in tables."
              value={prefs.density}
              options={[
                ["comfortable", "Comfortable"],
                ["compact", "Compact"],
              ]}
              onChange={p("density")}
            />
            <Choice
              label="Number style"
              hint="Local writes rupees the Indian way."
              value={prefs.numbers}
              options={[
                ["local", "Local (₹1,09,830)"],
                ["international", "International (₹109,830)"],
              ]}
              onChange={p("numbers")}
            />
          </section>

          <section id="set-motion" className="set-sec">
            <h2>Motion and 3D</h2>
            <Choice
              label="Animations"
              hint="Reduced keeps the 3D scene still. Your device's reduce-motion setting is always respected."
              value={prefs.motion}
              options={[
                ["full", "Full"],
                ["reduced", "Reduced"],
                ["off", "Off"],
              ]}
              onChange={p("motion")}
            />
            <Toggle label="Opening animation" hint="Plays each time you open Vouch. Any key skips it." checked={prefs.intro} onChange={p("intro")} />
          </section>

          <section id="set-voice" className="set-sec">
            <h2>Voice</h2>
            <Choice
              label="Language you speak in"
              value={prefs.voiceLang}
              options={VOICE_LANGS}
              onChange={p("voiceLang")}
            />
            <Toggle label="Read replies aloud" checked={prefs.speakReplies} onChange={p("speakReplies")} />
          </section>

          <section id="set-data" className="set-sec">
            <h2>Your data</h2>
            <p className="set-intro">
              Everything stays in this browser: {memory.length} supplier{memory.length === 1 ? "" : "s"}, {audits.length} audit{audits.length === 1 ? "" : "s"} and {decisions.length} decision{decisions.length === 1 ? "" : "s"}. Invoices are sent to the AI model only while an audit runs.
            </p>
            <div className="btn-row">
              <button className="ghost" onClick={() => saveFile(`vouch-backup-${new Date().toISOString().slice(0, 10)}.json`, exportData(), "application/json")}>
                <DownloadSimple size={16} aria-hidden="true" /> Download backup
              </button>
              <button className="ghost" onClick={() => fileRef.current?.click()}>
                <UploadSimple size={16} aria-hidden="true" /> Restore backup
              </button>
              <input
                ref={fileRef}
                type="file"
                accept="application/json,.json"
                hidden
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (!f) return;
                  try {
                    importData(await f.text());
                    toast("Backup restored", "ok");
                  } catch (err) {
                    toast(err instanceof Error ? err.message : "Couldn't read that file", "warn");
                  }
                }}
              />
              <button className="ghost" onClick={() => navigate("/suppliers")}>
                <Storefront size={16} aria-hidden="true" /> View suppliers
              </button>
            </div>
            <div className="danger-zone">
              <div>
                <b>Forget suppliers</b>
                <small>Bank accounts and averages are learned again from new audits.</small>
              </div>
              <button className="ghost" onClick={() => confirm("Forget all saved suppliers? Bank-account checks start from scratch.") && forgetMemory()}>
                <Trash size={16} aria-hidden="true" /> Forget
              </button>
            </div>
            <div className="danger-zone">
              <div>
                <b>Reset to the demo business</b>
                <small>Clears audits and decisions. Keeps your look-and-feel settings.</small>
              </div>
              <button className="ghost" onClick={() => confirm("Reset to the demo business? Your audits and decisions will be cleared.") && resetDemo()}>
                <ArrowsClockwise size={16} aria-hidden="true" /> Reset
              </button>
            </div>
            <div className="danger-zone">
              <div>
                <b>Delete everything</b>
                <small>Removes all Vouch data from this browser. This can't be undone.</small>
              </div>
              <button className="ghost danger" onClick={() => confirm("Delete all Vouch data from this browser? This can't be undone.") && deleteAllData()}>
                <Trash size={16} aria-hidden="true" /> Delete
              </button>
            </div>
            <p className="model-note">
              {audits.at(-1) ? (
                <>
                  <CheckCircle size={15} weight="fill" className="okc" aria-hidden="true" /> AI model on the last audit: {audits.at(-1)!.model}
                </>
              ) : (
                <>
                  <Warning size={15} aria-hidden="true" /> The AI model is shown after your first audit.
                </>
              )}
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}

const COUNTRIES = Object.keys(COUNTRY_NAMES);

/** Add, edit and remove the business's companies. Tax numbers are checked as you type. */
function EntityEditor() {
  const profile = useStore((s) => s.profile);
  const list = entitiesOf(profile);
  return (
    <div className="entities">
      {list.map((e) => (
        <EntityRow key={e.id} e={e} />
      ))}
      <button
        className="ghost small"
        onClick={() => saveEntity({ id: `e${Date.now().toString(36)}`, name: "New company", country: "US", currency: "USD" })}
      >
        <Plus size={14} aria-hidden="true" /> Add a company
      </button>
    </div>
  );
}

function EntityRow({ e }: { e: Entity }) {
  const v = e.taxId ? validateTaxId(e.taxId, e.country) : null;
  const region = regionOfCountry(e.country);
  const up = (patch: Partial<Entity>) => saveEntity({ ...e, ...patch });
  return (
    <fieldset className="entity">
      <legend>
        {flag(e.country)} {e.name}
      </legend>
      <label>
        Name
        <input value={e.name} onChange={(x) => up({ name: x.target.value })} />
      </label>
      <label>
        Country
        <select
          value={e.country}
          onChange={(x) => {
            const r = regionOfCountry(x.target.value);
            up({ country: x.target.value, currency: r?.currency ?? e.currency });
          }}
        >
          {COUNTRIES.map((c) => (
            <option key={c} value={c}>
              {COUNTRY_NAMES[c]}
            </option>
          ))}
        </select>
      </label>
      <label>
        {region?.idLabel ?? "Tax number"}
        <input className="mono" value={e.taxId ?? ""} onChange={(x) => up({ taxId: x.target.value.toUpperCase().trim() || undefined })} />
        {v && <small className={v.valid ? "okc" : "badc"}>{v.valid ? `Valid${v.state ? ` · ${v.state}` : ""}${v.entity ? ` · ${v.entity}` : ""}` : v.problems[0]}</small>}
      </label>
      <label>
        Currency
        <select value={e.currency} onChange={(x) => up({ currency: x.target.value })}>
          {CURRENCIES.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </label>
      {(e.country === "US" || e.country === "CA" || e.country === "IN" || e.country === "AU") && (
        <label>
          State / province
          <input value={e.state ?? ""} onChange={(x) => up({ state: x.target.value || undefined })} />
        </label>
      )}
      {e.currency === "EUR" && (
        <label>
          Your IBAN (for SEPA files)
          <input className="mono" value={e.iban ?? ""} onChange={(x) => up({ iban: x.target.value.toUpperCase().replace(/\s/g, "") || undefined })} />
        </label>
      )}
      <button className="icon danger-icon" aria-label={`Remove ${e.name}`} onClick={() => confirm(`Remove ${e.name}?`) && removeEntity(e.id)}>
        <Trash size={16} />
      </button>
    </fieldset>
  );
}
