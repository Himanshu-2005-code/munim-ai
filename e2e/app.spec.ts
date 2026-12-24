import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "./fixture";

test("demo audit: samples in, agents run, verdict and evidence out", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Load the 9 sample invoices/ }).click();
  await expect(page.locator(".doc-list li")).toHaveCount(9);
  await page.getByRole("button", { name: /Audit 9 invoices/ }).click();
  await expect(page.getByLabel("Verdict: HOLD")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(".trace-row").first()).toBeVisible();
  await expect(page.locator(".tool-btn").first()).toBeVisible();
  const report = page.locator(".report");
  await expect(report.getByText("CGST + SGST charged on an inter-state supply").first()).toBeVisible();
  await expect(report.getByText(/bank account has changed/).first()).toBeVisible();
  await expect(report.getByText("Duplicate invoice").first()).toBeVisible();
  await expect(report.getByText("Not a tax invoice").first()).toBeVisible();
  await expect(report.getByText("Verified by rule").first()).toBeVisible();
  await expect(report.locator(".row.st-pass")).toHaveCount(1);
});

test("memory learns suppliers but not a changed bank account", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Load the 9 sample invoices/ }).click();
  await page.getByRole("button", { name: /Audit 9 invoices/ }).click();
  await expect(page.getByLabel("Verdict: HOLD")).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: /Your business|Settings/ }).click();
  const kaveri = page.locator(".memory li", { hasText: "Kaveri" });
  await expect(kaveri).toContainText("…4410");
  await expect(page.locator(".memory li")).toHaveCount(4);
});

test("download memo and remove a document", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Load the 9 sample invoices/ }).click();
  await page.getByRole("button", { name: /Remove 09-nilgiri/ }).click();
  await expect(page.locator(".doc-list li")).toHaveCount(8);
  await page.getByRole("button", { name: /Audit 8 invoices/ }).click();
  await expect(page.getByLabel(/Verdict/)).toBeVisible({ timeout: 30_000 });
  const dl = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download memo" }).click();
  expect((await dl).suggestedFilename()).toMatch(/munim-audit-.*\.md/);
});

test("no serious accessibility problems", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Load the 9 sample invoices/ }).click();
  await page.getByRole("button", { name: /Audit 9 invoices/ }).click();
  await expect(page.getByLabel("Verdict: HOLD")).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(800);
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  expect(r.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id} ${v.nodes[0]?.target}`)).toEqual([]);
});

test("phone layout has no sideways scroll", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Load the 9 sample invoices/ }).click();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});
