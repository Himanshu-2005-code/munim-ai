import AxeBuilder from "@axe-core/playwright";
import { expect, runDemo, test } from "./fixture";


test("overview demo button runs the whole audit in the audit room", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Run the demo audit/ }).click();
  await expect(page).toHaveURL(/#\/audit/);
  await expect(page.getByLabel("Verdict: HOLD").first()).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(".trace-row").first()).toBeVisible();
  await expect(page.locator(".tool-btn").first()).toBeVisible();
  await page.goto("/");
  await expect(page.locator(".kpi").first()).toBeVisible();
  await expect(page.locator(".bars li").first()).toBeVisible();
});

test("inbox lists every invoice; filters and the split view show the evidence", async ({ page }) => {
  await runDemo(page);
  await page.goto("/#/inbox");
  await expect(page.locator(".itable tbody tr")).toHaveCount(9);
  await page.getByRole("tab", { name: /Hold/ }).click();
  await expect(page).toHaveURL(/status=hold/);
  const holds = await page.locator(".itable tbody tr").count();
  expect(holds).toBeGreaterThan(3);
  await page.locator(".itable tbody tr", { hasText: "Deccan Steel" }).click();
  await expect(page.getByRole("heading", { name: /Deccan Steel/ })).toBeVisible();
  await expect(page.locator(".doc-view iframe")).toBeVisible();
  await expect(page.getByText("CGST + SGST charged on an inter-state supply").first()).toBeVisible();
  await expect(page.getByText("Verified by rule").first()).toBeVisible();
  await page.getByRole("tab", { name: /Extracted data/ }).click();
  await expect(page.locator(".tab-panel")).toContainText("27");
});

test("row menu and bulk approve for passed invoices", async ({ page }) => {
  await runDemo(page);
  await page.goto("/#/inbox?status=pass");
  await page.getByRole("checkbox", { name: "Select all passed invoices" }).check();
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Approve to pay" }).click();
  await expect(page.locator(".itable tbody tr").first()).toContainText("Approved");
  await page.goto("/#/inbox?status=hold");
  await page.getByRole("button", { name: /Actions for Vista/ }).first().click();
  await page.getByRole("menuitem", { name: /Hold/ }).click();
  await expect(page.getByRole("dialog", { name: "Put this invoice on hold?" })).toBeVisible();
});

test("suppliers learn from audits but not a changed bank account", async ({ page }) => {
  await runDemo(page);
  await page.goto("/#/suppliers");
  const kaveri = page.locator("tr", { hasText: "Kaveri" });
  await expect(kaveri).toContainText("…4410");
  await kaveri.click();
  await expect(page.getByText("More than one bank account")).toBeVisible();
});

test("reports: memo download and print view", async ({ page }) => {
  await runDemo(page);
  await page.getByRole("button", { name: "Audit memo" }).click();
  await expect(page.locator(".memo h1")).toBeVisible();
  const dl = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download memo" }).click();
  expect((await dl).suggestedFilename()).toMatch(/parakh-audit-.*\.md/);
});

test("command palette jumps to pages and invoices", async ({ page }) => {
  await runDemo(page);
  await page.keyboard.press("Control+k");
  const pal = page.getByRole("dialog", { name: "Search and commands" });
  await pal.getByRole("textbox", { name: "Search" }).fill("settings");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#\/settings/);
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
});

test("no serious accessibility problems", async ({ page }) => {
  await runDemo(page);
  for (const path of ["/#/audit", "/", "/#/inbox", "/#/approvals", "/#/reports", "/#/settings"]) {
    await page.goto(path);
    await page.waitForTimeout(500);
    const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).exclude(".doc-view").analyze();
    expect(r.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${path} ${v.id} ${v.nodes[0]?.target}`)).toEqual([]);
  }
  await page.goto("/#/settings");
  await page.getByRole("radio", { name: "Dark" }).click();
  for (const path of ["/#/settings", "/", "/#/inbox", "/#/approvals", "/#/audit"]) {
    await page.goto(path);
    await page.waitForTimeout(500);
    const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).exclude(".doc-view").analyze();
    expect(r.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `dark ${path} ${v.id} ${v.nodes.map((n) => n.target).join(" | ")}`)).toEqual([]);
  }
});

test("phone layout has no sideways scroll on any page", async ({ page }) => {
  await runDemo(page);
  for (const path of ["/", "/#/inbox", "/#/approvals", "/#/suppliers", "/#/reports", "/#/settings", "/#/audit"]) {
    await page.goto(path);
    await page.waitForTimeout(300);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, path).toBeLessThanOrEqual(1);
  }
});

test("settings change the look and the audit rules", async ({ page }) => {
  await page.goto("/#/settings");
  await page.getByRole("radio", { name: "Dark" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.getByRole("radio", { name: "Large" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-text", "large");
  await page.getByRole("switch", { name: /Duplicate invoices/ }).uncheck();
  await page.getByRole("radio", { name: "₹109,830" }).click();
  const dl = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download backup" }).click();
  expect((await dl).suggestedFilename()).toMatch(/parakh-backup-.*\.json/);
  await runDemo(page);
  await page.goto("/#/inbox");
  await expect(page.locator(".itable")).toContainText("₹109,830");
  await page.locator(".itable tbody tr", { hasText: "KPI/26-27/0418" }).last().click();
  await expect(page.getByText("Duplicate invoice")).toHaveCount(0);
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});
