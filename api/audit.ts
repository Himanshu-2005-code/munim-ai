import { z } from "zod";
import { OPTIONAL_CHECKS } from "../lib/schema.js";
import { MODELS, runAudit } from "../lib/agents.js";
import { fetchFx } from "../lib/fx.js";

const OPTIONAL_CODES = OPTIONAL_CHECKS.flatMap((c) => c.codes) as [string, ...string[]];
const Cur = z.string().regex(/^[A-Z]{3}$/);
const Entity = z.object({ id: z.string().max(40), name: z.string().max(160), country: z.string().regex(/^[A-Z]{2}$/), taxId: z.string().max(30).optional(), currency: Cur, state: z.string().max(40).optional(), iban: z.string().max(40).optional(), bic: z.string().max(15).optional() });
const Po = z.object({ number: z.string().max(40), supplier: z.string().max(160), supplierTaxId: z.string().max(30).optional(), currency: Cur, entityId: z.string().max(40).optional(), date: z.string().max(20).optional(), lines: z.array(z.object({ description: z.string().max(200), quantity: z.number(), unitPrice: z.number() })).max(100) });
const Receipt = z.object({ poNumber: z.string().max(40), description: z.string().max(200), quantity: z.number(), date: z.string().max(20).optional() });
import { SAMPLE_TRUTH } from "../lib/samples.js";
import type { TraceEvent } from "../lib/schema.js";

export const config = { maxDuration: 120 };

const Body = z.object({
  invoices: z
    .array(
      z.object({
        id: z.string().max(40),
        name: z.string().max(120),
        data: z.string().optional(),
        mediaType: z.enum(["application/pdf", "image/jpeg", "image/png", "image/webp"]).optional(),
        text: z.string().max(20000).optional(),
      }),
    )
    .min(1)
    .max(20),
  today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  purchaseOrders: z.array(Po).max(500).optional(),
  receipts: z.array(Receipt).max(2000).optional(),
  profile: z.object({
    name: z.string().max(120).optional(),
    taxId: z.string().max(30).optional(),
    homeCurrency: Cur.optional(),
    entities: z.array(Entity).max(30).optional(),
    priceTolerance: z.number().min(0).max(50).optional(),
    qtyTolerance: z.number().min(0).max(50).optional(),
    requirePo: z.boolean().optional(),
    defaultTermsDays: z.number().min(0).max(365).optional(),
    approvalLimit: z.number().positive().max(1e10).optional(),
    irn: z.enum(["info", "warning", "error"]).optional(),
    unusualMultiple: z.number().min(1.5).max(20).optional(),
    skipChecks: z.array(z.enum(OPTIONAL_CODES)).max(20).optional(),
    investigate: z.boolean().optional(),
  }),
  memory: z
    .array(z.object({ taxId: z.string().max(30), name: z.string().max(160), bankAccount: z.string().max(40).nullable().optional(), invoices: z.number(), totalBilled: z.number(), currency: z.string().max(3).optional(), lastInvoiceNumber: z.string().max(40).nullable().optional(), lastSeen: z.string().max(20).optional() }))
    .max(500),
});

// Best-effort abuse guard per server instance: 12 audits per IP per 10 minutes.
const hits = new Map<string, number[]>();
function limited(ip: string) {
  const t = Date.now();
  const list = (hits.get(ip) ?? []).filter((x) => t - x < 600_000);
  if (list.length >= 12) return true;
  list.push(t);
  hits.set(ip, list);
  return false;
}

export async function POST(request: Request): Promise<Response> {
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  if (limited(ip)) return Response.json({ error: "Too many audits from this connection. Please wait a few minutes." }, { status: 429 });
  let body: z.infer<typeof Body>;
  try {
    body = Body.parse(await request.json());
  } catch (err) {
    return Response.json({ error: "Invalid request", detail: err instanceof Error ? err.message.slice(0, 300) : String(err) }, { status: 400 });
  }
  for (const inv of body.invoices) {
    if (!inv.data && !inv.text) return Response.json({ error: `“${inv.name}” has no content.` }, { status: 400 });
    if (inv.data && !inv.mediaType) return Response.json({ error: `“${inv.name}” needs a file type.` }, { status: 400 });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const emit = (e: TraceEvent) => controller.enqueue(encoder.encode(JSON.stringify(e) + "\n"));
      emit({ type: "run", id: crypto.randomUUID(), at: Date.now(), model: MODELS.label, invoices: body.invoices.length });
      try {
        const fx = await fetchFx();
        // The browser's local date, accepted only within a day of the server clock (time zones differ).
        const utc = Date.now();
        const today = body.today && Math.abs(Date.parse(body.today) - utc) < 36 * 3600_000 ? body.today : new Date(utc).toISOString().slice(0, 10);
        await runAudit({
          invoices: body.invoices,
          profile: body.profile,
          memory: body.memory.map((m) => ({ ...m, taxId: m.taxId.toUpperCase() })),
          purchaseOrders: body.purchaseOrders,
          receipts: body.receipts,
          fx,
          emit,
          today,
          sampleTruth: SAMPLE_TRUTH,
        });
      } catch (err) {
        emit({ type: "fatal", message: err instanceof Error ? err.message.slice(0, 300) : String(err), at: Date.now() });
      }
      controller.close();
    },
  });
  return new Response(stream, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store", "x-accel-buffering": "no" } });
}
