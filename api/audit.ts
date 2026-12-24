import { z } from "zod";
import { OPTIONAL_CHECKS } from "../lib/schema.js";

const OPTIONAL_CODES = OPTIONAL_CHECKS.flatMap((c) => c.codes) as [string, ...string[]];
import { MODELS, runAudit } from "../lib/agents.js";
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
    .max(10),
  profile: z.object({
    name: z.string().max(120).optional(),
    gstin: z.string().max(20).optional(),
    approvalLimit: z.number().positive().max(1e10).optional(),
    irn: z.enum(["info", "warning", "error"]).optional(),
    unusualMultiple: z.number().min(1.5).max(20).optional(),
    skipChecks: z.array(z.enum(OPTIONAL_CODES)).max(20).optional(),
    investigate: z.boolean().optional(),
  }),
  memory: z
    .array(z.object({ gstin: z.string().max(20), name: z.string().max(160), bankAccount: z.string().max(40).nullable().optional(), invoices: z.number(), totalBilled: z.number(), lastInvoiceNumber: z.string().max(40).nullable().optional(), lastSeen: z.string().max(20).optional() }))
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
        await runAudit({
          invoices: body.invoices,
          profile: body.profile,
          memory: body.memory.map((m) => ({ ...m, gstin: m.gstin.toUpperCase() })),
          emit,
          today: new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10),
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
