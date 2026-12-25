import { test as base, expect, type Page } from "@playwright/test";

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
    await page.route(/\/api\/(fx|vat)/, async (route) => {
      const u = new URL(route.request().url());
      const r = await fetch(`http://localhost:4174${u.pathname}${u.search}`);
      await route.fulfill({ status: r.status, headers: { "content-type": "application/json" }, body: Buffer.from(await r.arrayBuffer()) });
    });
    await use(page);
  },
});
export { expect };

export async function runDemo(page: Page) {
  await page.goto("/#/audit");
  await page.getByRole("button", { name: /Load 15 sample invoices/ }).click();
  await expect(page.locator(".doc-list li")).toHaveCount(15);
  await page.getByRole("button", { name: /Run audit \(15\)/ }).click();
  await expect(page.getByLabel("Verdict: HOLD").first()).toBeVisible({ timeout: 30_000 });
}

