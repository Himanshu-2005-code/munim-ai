/** Local stand-in for /api/audit that runs the real orchestrator with a fake model. For tests and screenshots. */
import http from "node:http";
import { runAudit } from "../lib/agents.js";
import { fakeModel } from "../lib/mock-model.js";
import { SAMPLE_TRUTH, SAMPLES } from "../lib/samples.js";
import { draftFallback, parseCommandFallback } from "../lib/assist-shared.js";
import { planQuestion } from "../lib/ask.js";
import { FALLBACK_FX } from "../lib/fx.js";
import { validateEuVat } from "../lib/tax/eu.js";

const port = Number(process.env.PORT ?? 4174);
http
  .createServer(async (req, res) => {
    if (req.method === "GET" && req.url?.startsWith("/api/fx")) {
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify(FALLBACK_FX));
    }
    if (req.method === "GET" && req.url?.startsWith("/api/vat")) {
      const n = new URL(req.url, "http://x").searchParams.get("number") ?? "";
      const v = validateEuVat(n);
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify({ number: v.id, valid: v.valid, source: "mock VIES", name: v.valid ? "TEST COMPANY" : null }));
    }
    if (req.method !== "POST") return res.writeHead(404).end();
    let raw = "";
    for await (const c of req) raw += c;
    const body = JSON.parse(raw);
    if (req.url?.startsWith("/api/assist")) {
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify(body.task === "clerk" ? parseCommandFallback(body.text, body.lang) : body.task === "ask" ? { query: planQuestion(body.text, body.suppliers, body.today), by: "mock-analyst" } : draftFallback(body.invoice, body.findings, body.from)));
    }
    const invoices = body.invoices.map((d: { id: string; name: string }) => (SAMPLES.some((s) => s.id === d.id) ? { id: d.id, name: d.name, text: `SAMPLE:${d.id}` } : d));
    res.writeHead(200, { "content-type": "application/x-ndjson" });
    const emit = (e: unknown) => res.write(JSON.stringify(e) + "\n");
    emit({ type: "run", id: "local", at: Date.now(), model: "mock model (local test)", invoices: invoices.length });
    const m = fakeModel({ delayMs: Number(process.env.DELAY ?? 120) });
    await runAudit({ invoices, profile: body.profile, memory: body.memory, purchaseOrders: body.purchaseOrders, receipts: body.receipts, fx: FALLBACK_FX, emit, today: "2026-12-25", sampleTruth: SAMPLE_TRUTH, models: { primary: m, fallback: m } });
    res.end();
  })
  .listen(port, () => console.log(`mock api on ${port}`));
