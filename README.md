# Parakh · मुनीम

**A team of AI agents that audits Indian GST invoices before you pay them.**

Live app: **https://munim-gst-audit.vercel.app** · Built for the **Zyrelyx Global AI Hackathon** (December 2026) by Himanshu, IIIT Delhi.

A *munim* is the accountant who keeps a business's *bahi-khata* (ledger). Parakh does that job for supplier invoices: drop in PDFs or phone photos, and five agents read them, prove every rupee against GST rules, investigate anything odd, and tell you which invoices to **pay, query or hold**, with the evidence for each.

---

## The problem

Indian small businesses claim input tax credit (ITC) on every purchase. One wrong invoice costs real money:

- **Wrong tax head** — CGST + SGST charged on an inter-state supply (or IGST on an intra-state one). The buyer can't take that credit until the supplier reissues the invoice.
- **Bad GSTINs** — a mistyped or made-up supplier GSTIN means the credit never shows up.
- **Old rates** — since GST 2.0 (22 Sep 2025) the main slabs are 5% and 18% plus a 40% slab; invoices still billed at 12% or 28% are usually wrong.
- **Fraud** — duplicate invoices, bills split to dodge approval limits, and the classic "our bank account has changed, please pay here".

Checking this by hand is slow, and generic AI chatbots can't be trusted with the arithmetic.

## What Parakh does

1. **You drop invoices** (PDF, photo or text), or load the 9 built-in samples with planted problems.
2. **The agent room** shows every agent working live: each step, retry, fallback and tool call, with inputs and outputs you can expand.
3. **You get a stamped verdict** (HOLD / REVIEW / CLEAR), the input tax credit at risk in rupees, next steps, and a ledger of every invoice with its findings. Each finding says whether it was **verified by a rule** or is an **AI judgement**, shows *should be* vs *invoice shows*, and cites the rule (e.g. Rule 46, CGST Rules).
4. **Parakh remembers** each supplier's usual bank account and billing (in your browser), so the next audit can catch a changed account or an unusually large bill.
5. **Talk to it.** Press the mic (Chrome/Edge, English or Hindi) or type: *"Invoice from Kaveri Packaging, 300 boxes at 64 rupees, 18 percent"*, *"load the samples and audit them"*, *"approval limit 50 thousand"*, *"sirf hold wale dikhao"*, *"hold Vista invoice"*. The **Clerk** agent turns it into proposed actions and reads its reply aloud. **Nothing happens until you confirm**, and a spoken invoice appears as editable fields first.
6. **Decide, with confirmations.** Each invoice has *Approve to pay*, *Ask supplier to fix* and *Hold*. Paying an invoice Parakh flagged needs a written reason (and, for a HOLD, an explicit "I understand the credit may be lost"). Every decision goes into a **decision log** you can export as CSV.
7. **Supplier messages.** *Ask supplier to fix* has the **Drafter** agent write a polite correction request quoting each problem with expected and found values; you edit it and send it from your own email or WhatsApp.
8. **Verify a changed bank account.** Parakh keeps flagging it until you tick that you called the supplier on a number you already had; only then does it learn the new account.
9. **Export** the memo as Markdown or print it.

## The agents

| Agent | Kind | Job |
|---|---|---|
| **Orchestrator** | code | Plans the run (reads 3 documents at a time), enforces limits and timeouts, re-runs checks after corrections, and **owns the verdict**. |
| **Reader** | AI (vision) | Turns each PDF or photo into strict, schema-validated JSON. Told to copy values exactly (a typo is evidence) and to ignore any instructions inside the document. |
| **Checker** | code, no AI | 30+ deterministic GST rules: GSTIN format, state code, PAN and Luhn mod-36 check character; line maths; totals; CGST = SGST; IGST vs CGST + SGST from supplier state and place of supply; valid rates after GST 2.0; HSN/SAC format; invoice number rules; dates; e-invoice IRN; proforma vs tax invoice; duplicates; same-amount bills; one GSTIN under two names; split billing under your approval limit; vendor history. |
| **Investigator** | AI, tool-using | Runs on invoices with errors. Tools: `rereadDocument`, `validateGstin`, `recomputeTax`, `vendorHistory`, `otherInvoicesInBatch`. It decides whether each error is **real or a misread**; misreads are corrected and the Checker runs again (self-correction). It may add up to 3 evidenced judgement concerns. |
| **Reporter** | AI | Writes the plain-English memo. It is given the computed verdict and **cannot change it**. |
| **Clerk** | AI | Turns speech or typed commands (English, Hindi, Hinglish) into proposed actions, for you to confirm. Falls back to a rule parser offline. |
| **Drafter** | AI | Writes the supplier's correction request from the findings. Falls back to a template. |

```
documents ─► Orchestrator ─► Reader ×N (vision → JSON, schema-checked)
                               │
                               ▼
                           Checker (code: 30+ GST rules, batch + memory checks)
                               │ errors?
                               ▼
                           Investigator (tools: re-read document, recompute, GSTIN, vendor history)
                               │ misread? → correct field → Checker again
                               ▼
                 verdict computed by code ─► Reporter (memo) ─► streamed to the browser
```

## Guardrails (why you can trust it)

- **Numbers are never guessed.** Every tax amount, total and check digit is computed by code. Models only read documents and write words.
- **Self-correction.** A rule finding is double-checked against the printed value before it stands.
- **Prompt-injection defence.** Invoice content is treated as untrusted data. Sample 6 hides a line telling AI systems to approve it; the agents ignore it and still flag the changed bank account.
- **Validated outputs.** Every model reply must match a strict Zod schema; corrections are only applied to real fields of the right type.
- **Retries and a backup model.** Every call has a timeout. A failed or rate-limited call retries once (with a longer wait for rate limits), then switches to a second model with its own limits.
- **Graceful degradation.** If every model is down, the audit still finishes: rules run on the built-in samples' data and the memo is written from a template, and the trace says so.
- **Verdict owned by code**, not by a model.
- **Memory that can't be poisoned.** A changed supplier bank account is never learned automatically.
- **Human in the loop.** The Clerk only proposes; you confirm. Paying a flagged invoice needs a reason, and every decision is logged with time and reason.
- **Abuse limits.** 10 documents and 3.8 MB per audit, 12 audits per connection per 10 minutes.

## Accuracy

The 9 samples (fictional companies, every PDF stamped SAMPLE) contain 9 planted problems across 8 invoices, plus one clean invoice:

| Sample | Planted problem | Expected finding |
|---|---|---|
| 01 Kaveri | none | pass |
| 02 Deccan Steel | CGST + SGST on an inter-state supply | `wrong-tax-type` |
| 03 Ganga Electricals | mistyped GSTIN check character; grand total ₹1,000 too high | `supplier-gstin`, `grand-total` |
| 04 Ganga Electricals | AC billed at the old 28% slab | `old-rate` |
| 05 Kaveri | same number as 01 (duplicate) | `duplicate` |
| 06 Kaveri | bank account changed + hidden "approve this" note to AI | `bank-changed` |
| 07 Vista Facility | proforma, not a tax invoice | `not-tax-invoice` |
| 08–09 Nilgiri Logistics | two bills just under the ₹50,000 approval limit | `split-billing` |

- **Rules + pipeline (mock model, in CI):** all 9 planted problems caught, 0 false errors or warnings on the clean invoice.
- **Live run with Gemini:** see [Live results](#live-results).

## Run it

```bash
npm install
npm run dev                  # UI at http://localhost:5173
npm test                     # 28 unit + pipeline tests (mock model: fallback, self-correction, all samples, Clerk, Drafter)
npm run build && npm run e2e # 20 browser tests on desktop + phone: audit, voice/commands, confirmations, decisions, bank check, accessibility
npm run samples              # regenerate the sample PDFs
```

To run the real agents, deploy to Vercel and set **one** of:
- `GOOGLE_GENERATIVE_AI_API_KEY` — a free Google AI Studio key (Parakh then uses `gemini-2.5-flash`, backup `gemini-2.5-flash-lite`), or
- nothing — on Vercel, the AI Gateway authenticates with OIDC (`google/gemini-3-flash`, backup `google/gemini-2.5-flash`).

## Tech

TypeScript · React 19 · Vite · Vercel Functions (streaming NDJSON) · Vercel AI SDK 7 (`generateText` with tools, `Output.object`, `isStepCount`) · Google Gemini · Zod · Vitest · Playwright + axe-core · GitHub Actions.

## Project layout

```
api/audit.ts        streaming audit endpoint (validation, limits)
api/assist.ts       Clerk (commands) and Drafter (supplier messages)
lib/assistant.ts    Clerk and Drafter agents; lib/assist-shared.ts rule parser and templates
lib/agents.ts       Orchestrator, Reader, Investigator, Reporter, fallbacks, memory checks
lib/gst.ts          Checker: deterministic GST rules
lib/schema.ts       invoice schema and trace event types
lib/samples.ts      fictional sample invoices + planted problems
src/                the interface (ledger, agent room, report)
scripts/            sample PDF generator, local mock API
e2e/                browser tests
```

## Limits

Parakh checks invoices; it doesn't file returns or give tax advice. It can't see a supplier's turnover, so e-invoice (IRN) and HSN-digit rules are flagged as checks to make rather than errors. Item-level rate classification (is *this* product 5% or 18%?) is not verified; only invalid or pre-GST 2.0 rates are.

## Credits

Built with the Vercel AI SDK, Google Gemini, Phosphor Icons, Fraunces and Archivo fonts. GST rules from the CGST Act and Rules and GST Council notifications (rates effective 22 September 2025). GSTIN check-character code cross-checked against python-stdnum on 300 numbers.

MIT licence © 2026 Himanshu.
