import { useState } from "react";
import { getState } from "../store";
import { Microphone, MicrophoneSlash, PaperPlaneRight, Check, X, SpeakerHigh, SpeakerSlash, Sparkle } from "@phosphor-icons/react";
import { hasDevanagari } from "../../lib/hindi";
import { describeAction, parseCommandFallback, type Action, type ClerkReply } from "../../lib/assist-shared";
import { say, useSpeech } from "../lib/voice";

const EXAMPLES = [
  "Load the samples and audit them",
  "Invoice from Kaveri Packaging, 300 boxes at 64 rupees, 18 percent, CGST SGST",
  "Approval limit 50 thousand",
  "Sirf hold wale dikhao",
  "कावेरी का बिल, तीन सौ बॉक्स, चौंसठ रुपये, 18 प्रतिशत",
  "विस्टा का बिल होल्ड करो",
];

async function askClerk(text: string, lang: "en" | "hi"): Promise<ClerkReply> {
  try {
    const r = await fetch("/api/assist", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ task: "clerk", text, lang }) });
    if (!r.ok) throw new Error(String(r.status));
    return (await r.json()) as ClerkReply;
  } catch {
    return parseCommandFallback(text, lang); // offline or server down: rules still work
  }
}

/**
 * Speak or type to Parakh. The Clerk agent proposes actions; nothing happens until you confirm.
 * Spoken invoices are shown as editable fields before they join the batch.
 */
export function CommandBar({ onApply, busy }: { onApply: (actions: Action[]) => void; busy: boolean }) {
  const [lang, setLang] = useState<"en-IN" | "hi-IN">(() => getState().prefs.voiceLang);
  const [text, setText] = useState("");
  const [thinking, setThinking] = useState(false);
  const [proposal, setProposal] = useState<{ said: string; reply: ClerkReply; keep: boolean[] } | null>(null);
  const [voiceOn, setVoiceOn] = useState(() => getState().prefs.speakReplies);

  async function submit(said: string) {
    if (!said.trim()) return;
    setThinking(true);
    const reply = await askClerk(said.trim(), lang === "hi-IN" || hasDevanagari(said) ? "hi" : "en");
    setThinking(false);
    setProposal({ said: said.trim(), reply, keep: reply.actions.map(() => true) });
    if (voiceOn) say(reply.reply, hasDevanagari(reply.reply) ? "hi-IN" : lang);
    setText("");
  }
  const speech = useSpeech(lang, (t) => submit(t));

  function confirm() {
    if (!proposal) return;
    const chosen = proposal.reply.actions.filter((_, i) => proposal.keep[i]);
    setProposal(null);
    speech.setInterim("");
    if (chosen.length) onApply(chosen);
  }

  function editInvoice(i: number, patch: (a: Extract<Action, { type: "addInvoice" }>) => void) {
    if (!proposal) return;
    const actions = structuredClone(proposal.reply.actions);
    const a = actions[i];
    if (a.type === "addInvoice") patch(a);
    setProposal({ ...proposal, reply: { ...proposal.reply, actions } });
  }

  return (
    <section className="command" aria-label="Talk to Parakh">
      <div className="cmd-row">
        {speech.supported && (
          <button
            className={`mic ${speech.listening ? "on" : ""}`}
            onClick={() => (speech.listening ? speech.stop() : speech.start())}
            aria-label={speech.listening ? "Stop listening" : "Speak a command or an invoice"}
            aria-pressed={speech.listening}
            disabled={busy}
          >
            {speech.listening ? <MicrophoneSlash size={22} weight="fill" /> : <Microphone size={22} weight="fill" />}
          </button>
        )}
        <form
          className="cmd-form"
          onSubmit={(e) => {
            e.preventDefault();
            submit(text);
          }}
        >
          <label htmlFor="cmd" className="sr-only">
            Command
          </label>
          <input id="cmd" value={speech.listening ? speech.interim : text} onChange={(e) => setText(e.target.value)} placeholder={speech.listening ? (lang === "hi-IN" ? "सुन रहा हूँ…" : "Listening…") : lang === "hi-IN" ? "बोलें या लिखें: “कावेरी का बिल, 300 बॉक्स, 64 रुपये, 18 प्रतिशत”" : speech.supported ? "Say or type: “invoice from Kaveri, 300 boxes at 64, 18 percent”" : "Type a command or read out an invoice"} disabled={busy || speech.listening} />
          <button type="submit" className="send" aria-label="Send" disabled={busy || !text.trim() || thinking}>
            <PaperPlaneRight size={18} weight="fill" />
          </button>
        </form>
        <div className="cmd-opts">
          <button className="chip" onClick={() => setLang(lang === "en-IN" ? "hi-IN" : "en-IN")} aria-label={`Voice language: ${lang === "en-IN" ? "English" : "Hindi"}`}>
            {lang === "en-IN" ? "EN" : "हिं"}
          </button>
          <button className="chip" onClick={() => setVoiceOn((v) => !v)} aria-label={voiceOn ? "Mute spoken replies" : "Turn on spoken replies"} aria-pressed={voiceOn}>
            {voiceOn ? <SpeakerHigh size={16} /> : <SpeakerSlash size={16} />}
          </button>
        </div>
      </div>
      {speech.error && <p className="cmd-err">{speech.error}</p>}
      {thinking && (
        <p className="cmd-thinking">
          <Sparkle size={14} weight="fill" aria-hidden="true" /> The Clerk agent is working out what you meant…
        </p>
      )}
      {!proposal && !thinking && (
        <div className="cmd-examples">
          {EXAMPLES.map((e) => (
            <button key={e} className="ex" onClick={() => submit(e)} disabled={busy}>
              “{e}”
            </button>
          ))}
        </div>
      )}
      {proposal && (
        <div className="proposal" role="dialog" aria-label="Confirm what Parakh understood">
          <p className="heard">
            You said: <q>{proposal.said}</q>
          </p>
          <p className="understood">
            <Sparkle size={14} weight="fill" aria-hidden="true" /> {proposal.reply.reply} <span className="by">({proposal.reply.by === "rules" ? "rule parser" : "Clerk agent"})</span>
          </p>
          {proposal.reply.actions.length > 0 && (
            <ul className="proposed">
              {proposal.reply.actions.map((a, i) => (
                <li key={i}>
                  <label className="keep">
                    <input type="checkbox" checked={proposal.keep[i]} onChange={(e) => setProposal({ ...proposal, keep: proposal.keep.map((k, j) => (j === i ? e.target.checked : k)) })} />
                    {describeAction(a, hasDevanagari(proposal.reply.reply) ? "hi" : "en")}
                  </label>
                  {a.type === "addInvoice" && (
                    <div className="spoken">
                      <label>
                        Supplier
                        <input value={a.invoice.supplierName ?? ""} onChange={(e) => editInvoice(i, (x) => void (x.invoice.supplierName = e.target.value))} />
                      </label>
                      <label>
                        GSTIN
                        <input value={a.invoice.supplierGstin ?? ""} onChange={(e) => editInvoice(i, (x) => void (x.invoice.supplierGstin = e.target.value.toUpperCase() || null))} placeholder="optional" />
                      </label>
                      {a.invoice.items.map((it, k) => (
                        <div className="item" key={k}>
                          <label>
                            Item
                            <input value={it.description} onChange={(e) => editInvoice(i, (x) => void (x.invoice.items[k].description = e.target.value))} />
                          </label>
                          <label>
                            Qty
                            <input type="number" value={it.quantity} onChange={(e) => editInvoice(i, (x) => void (x.invoice.items[k].quantity = Number(e.target.value)))} />
                          </label>
                          <label>
                            Price ₹
                            <input type="number" value={it.unitPrice} onChange={(e) => editInvoice(i, (x) => void (x.invoice.items[k].unitPrice = Number(e.target.value)))} />
                          </label>
                          <label>
                            GST %
                            <input type="number" value={it.gstRate ?? ""} onChange={(e) => editInvoice(i, (x) => void (x.invoice.items[k].gstRate = e.target.value === "" ? null : Number(e.target.value)))} />
                          </label>
                        </div>
                      ))}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
          <div className="prop-actions">
            {proposal.reply.actions.length > 0 && (
              <button className="primary" onClick={confirm} disabled={!proposal.keep.some(Boolean)}>
                <Check size={18} weight="bold" aria-hidden="true" /> Confirm
              </button>
            )}
            <button className="ghost" onClick={() => setProposal(null)}>
              <X size={18} aria-hidden="true" /> {proposal.reply.actions.length ? "Cancel" : "Close"}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
