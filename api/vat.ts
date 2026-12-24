import { validateEuVat, euPrefixOf } from "../lib/tax/eu.js";

/**
 * Live EU VAT number check against the European Commission's VIES service.
 * The number is first checked offline (format and check digits); only well-formed numbers are sent.
 */
export async function GET(request: Request): Promise<Response> {
  const raw = new URL(request.url).searchParams.get("number") ?? "";
  const offline = validateEuVat(raw);
  if (!offline.valid) return Response.json({ number: offline.id, valid: false, source: "offline", problems: offline.problems });
  const cc = euPrefixOf(offline.country!);
  const num = offline.id.slice(2);
  try {
    const r = await fetch(`https://ec.europa.eu/taxation_customs/vies/rest-api/ms/${cc}/vat/${encodeURIComponent(num)}`, { signal: AbortSignal.timeout(6000), headers: { accept: "application/json" } });
    if (!r.ok) throw new Error(`VIES ${r.status}`);
    const j = (await r.json()) as { isValid?: boolean; name?: string; address?: string; requestDate?: string; userError?: string };
    if (j.userError && j.userError !== "VALID" && j.userError !== "INVALID") throw new Error(j.userError);
    return Response.json(
      { number: offline.id, valid: !!j.isValid, source: "VIES (European Commission)", name: j.name && j.name !== "---" ? j.name : null, address: j.address && j.address !== "---" ? j.address : null, checkedAt: j.requestDate ?? new Date().toISOString() },
      { headers: { "cache-control": "public, s-maxage=86400" } },
    );
  } catch (err) {
    return Response.json({ number: offline.id, valid: null, source: "offline", problems: [], note: `VIES is unavailable right now (${err instanceof Error ? err.message : err}). The format and check digits are correct.` });
  }
}
