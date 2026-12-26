import { z } from "zod";
import { analyst, clerk, drafter } from "../lib/assistant.js";
import { InvoiceSchema } from "../lib/schema.js";

export const config = { maxDuration: 60 };

const Body = z.discriminatedUnion("task", [
  z.object({ task: z.literal("clerk"), text: z.string().min(1).max(2000), lang: z.enum(["en", "hi"]).optional() }),
  z.object({ task: z.literal("ask"), text: z.string().min(1).max(500), suppliers: z.array(z.string().max(120)).max(80), today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }),
  z.object({
    task: z.literal("draft"),
    from: z.string().max(120),
    invoice: InvoiceSchema,
    findings: z.array(z.object({ invoice: z.string(), code: z.string(), severity: z.enum(["error", "warning", "info"]), title: z.string(), detail: z.string(), source: z.enum(["rule", "ai"]), ref: z.string().optional(), expected: z.string().optional(), found: z.string().optional() })).max(60),
  }),
]);

const hits = new Map<string, number[]>();
function limited(ip: string) {
  const t = Date.now();
  const list = (hits.get(ip) ?? []).filter((x) => t - x < 600_000);
  if (list.length >= 60) return true;
  list.push(t);
  hits.set(ip, list);
  return false;
}

/** Clerk (voice/typed commands → proposed actions) and Drafter (supplier correction request). */
export async function POST(request: Request): Promise<Response> {
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  if (limited(ip)) return Response.json({ error: "Too many requests. Please wait a few minutes." }, { status: 429 });
  let body: z.infer<typeof Body>;
  try {
    body = Body.parse(await request.json());
  } catch (err) {
    return Response.json({ error: "Invalid request", detail: err instanceof Error ? err.message.slice(0, 300) : String(err) }, { status: 400 });
  }
  if (body.task === "clerk") return Response.json(await clerk(body.text, undefined, body.lang ?? "en"));
  if (body.task === "ask") return Response.json(await analyst(body.text, body.suppliers, body.today));
  return Response.json(await drafter(body.invoice, body.findings, body.from));
}
