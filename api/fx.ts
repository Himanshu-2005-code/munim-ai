import { fetchFx } from "../lib/fx.js";

/** Today's exchange rates against the US dollar (ECB via Frankfurter), cached for 6 hours at the edge. */
export async function GET(): Promise<Response> {
  const fx = await fetchFx();
  return Response.json(fx, { headers: { "cache-control": "public, s-maxage=21600, stale-while-revalidate=86400" } });
}
