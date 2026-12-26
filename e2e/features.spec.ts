import { readFileSync } from "node:fs";
import { expect, runDemo, test } from "./fixture";

test("supplier risk: riskiest first, with each point explained", async ({ page }) => {
  await runDemo(page);
  await page.goto("/#/suppliers");
  const first = page.locator(".itable tbody tr").first();
  await expect(first.locator(".risk-badge")).toHaveClass(/risk-high/);
  await page.locator("tr", { hasText: "Kaveri" }).click();
  await expect(page.getByRole("region", { name: "Supplier risk" })).toContainText("Bank account changed and not verified");
});

test("ask your invoices: the plan comes from the Analyst, the numbers from code", async ({ page }) => {
  await runDemo(page);
  await page.goto("/#/ask");
  await page.getByRole("button", { name: "How much tax is at risk?" }).click();
  await expect(page.locator(".ask-answer").first()).toContainText("of tax is at risk on");
  await expect(page.locator(".ask-how").first()).toContainText("numbers computed by code");
  await expect(page.locator(".ask-a .srows li").first()).toBeVisible();
  await page.getByLabel("Your question").fill("How many invoices from Germany?");
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await expect(page.locator(".ask-answer").first()).toHaveText(/^\d+ invoices?\.$/);
});

test("e-mail import: the invoice PDF comes out and the bank-change e-mail puts it on hold", async ({ page }) => {
  const pdf = readFileSync("public/samples/" + readFileSync("lib/samples.ts", "utf8").match(/file: "([^"]+\.pdf)"/)![1]).toString("base64");
  const eml = [
    'From: "Billing" <billing@example-supplies.com>',
    "Reply-To: payments.example@gmail.com",
    "Subject: Invoice attached",
    'Content-Type: multipart/mixed; boundary="B"',
    "",
    "--B",
    "Content-Type: text/plain",
    "",
    "Please note our bank details have changed. Pay the attached invoice to the new account.",
    "--B",
    'Content-Type: application/pdf; name="invoice.pdf"',
    "Content-Transfer-Encoding: base64",
    'Content-Disposition: attachment; filename="invoice.pdf"',
    "",
    pdf.replace(/(.{76})/g, "$1\n"),
    "--B--",
  ].join("\r\n");
  await page.goto("/#/audit");
  await page.locator(".drop input[type=file]").setInputFiles({ name: "invoice.eml", mimeType: "message/rfc822", buffer: Buffer.from(eml) });
  await expect(page.locator(".doc-list li")).toHaveCount(1);
  await expect(page.locator(".eml-note")).toContainText("Asks you to pay a new bank account");
  await page.getByRole("button", { name: /Run audit \(1\)/ }).click();
  await expect(page.locator(".room-done")).toBeVisible({ timeout: 30_000 });
  await page.goto("/#/inbox");
  await expect(page.locator(".itable tbody tr").first()).toContainText(/Hold/i);
});

test("audit trail PDF downloads", async ({ page }) => {
  await runDemo(page);
  await page.goto("/#/reports");
  const dl = page.waitForEvent("download");
  await page.getByRole("button", { name: /Audit trail \(PDF\)/ }).click();
  const file = await dl;
  expect(file.suggestedFilename()).toMatch(/^vouch-audit-trail-\d{4}-\d{2}-\d{2}\.pdf$/);
  const buf = readFileSync((await file.path())!);
  expect(buf.subarray(0, 5).toString()).toBe("%PDF-");
  expect(buf.length).toBeGreaterThan(4000);
});
