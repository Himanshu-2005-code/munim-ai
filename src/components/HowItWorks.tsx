import { AGENTS, AgentIcon } from "./AgentIcon";
import type { AgentName } from "../../lib/schema";

const FLOW: AgentName[] = ["Orchestrator", "Reader", "Checker", "Investigator", "Reporter"];

const GUARDS = [
  ["Numbers are never guessed", "Every tax amount, total and GSTIN check digit is computed by code. Models only read documents and write words."],
  ["Self-correction", "If a rule fires, the Investigator re-reads the exact printed value. A misread is fixed and the rules run again; a real error stands."],
  ["Prompt-injection defence", "Invoice text is treated as untrusted data. Sample 6 hides a note telling AI to approve it; the agents ignore it."],
  ["Validated outputs", "Every model reply must match a strict schema. Corrections are applied only to real fields with the right type."],
  ["Retries and a backup model", "Each call has a timeout. A failed or rate-limited call retries once, then switches to a second model."],
  ["Graceful degradation", "If every model is down, the audit still finishes: rules still run and the memo is written from a template."],
  ["Verdict owned by code", "Hold, review or pass comes from the findings. The Reporter writes the memo but cannot change the verdict."],
  ["Memory that can't be poisoned", "Parakh remembers each supplier's bank account, but never learns a changed one without you confirming it."],
];

/** Architecture and guardrails, for anyone who wants to know why the answer can be trusted. */
export function HowItWorks() {
  return (
    <section className="how" aria-labelledby="how-h">
      <h2 id="how-h">How the agents work together</h2>
      <ol className="flow">
        {FLOW.map((a, i) => (
          <li key={a}>
            <AgentIcon name={a} size={26} />
            <div>
              <b>
                {i + 1}. {a}
              </b>
              <span className={`kind k-${AGENTS[a].kind}`}>{AGENTS[a].kind === "code" ? "code" : "AI agent"}</span>
              <p>{AGENTS[a].role}</p>
            </div>
          </li>
        ))}
      </ol>
      <h3>Guardrails</h3>
      <dl className="guards">
        {GUARDS.map(([t, d]) => (
          <div key={t}>
            <dt>{t}</dt>
            <dd>{d}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
