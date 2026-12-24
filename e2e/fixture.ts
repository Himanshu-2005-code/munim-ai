import { test as base, expect } from "@playwright/test";

/** Send /api/audit to the local mock API, which runs the real orchestrator with a fake model. */
export const test = base.extend({
  page: async ({ page }, use) => {
    await page.route("**/api/audit", async (route) => {
      const r = await fetch("http://localhost:4174/api/audit", { method: "POST", body: route.request().postData(), headers: { "content-type": "application/json" } });
      await route.fulfill({ status: r.status, headers: { "content-type": "application/x-ndjson" }, body: Buffer.from(await r.arrayBuffer()) });
    });
    await page.route("**/api/assist", async (route) => {
      const r = await fetch("http://localhost:4174/api/assist", { method: "POST", body: route.request().postData(), headers: { "content-type": "application/json" } });
      await route.fulfill({ status: r.status, headers: { "content-type": "application/json" }, body: Buffer.from(await r.arrayBuffer()) });
    });
    await use(page);
  },
});
export { expect };
