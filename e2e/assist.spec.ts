import { expect, test } from "./fixture";

test("typed command: Clerk proposes, nothing happens until you confirm", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("textbox", { name: "Command" }).fill("load the samples and audit them");
  await page.getByRole("button", { name: "Send" }).click();
  const card = page.getByRole("dialog", { name: "Confirm what Munim understood" });
  await expect(card).toContainText("load the sample invoices");
  await expect(card).toContainText("run the audit");
  await expect(page.locator(".doc-list li")).toHaveCount(0);
  await card.getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByLabel("Verdict: HOLD")).toBeVisible({ timeout: 30_000 });
});

test("spoken invoice is shown as editable fields, then joins the batch", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Invoice from Kaveri Packaging/ }).click();
  const card = page.getByRole("dialog", { name: "Confirm what Munim understood" });
  await expect(card.getByLabel("Supplier")).toHaveValue("Kaveri Packaging");
  await card.getByLabel("Qty").fill("350");
  await card.getByRole("button", { name: "Confirm" }).click();
  await expect(page.locator(".doc-list li")).toContainText("Voice — Kaveri Packaging");
});

test("decisions need confirmation; paying a held invoice needs a reason; all logged", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Load the 9 sample invoices/ }).click();
  await page.getByRole("button", { name: /Audit 9 invoices/ }).click();
  await expect(page.getByLabel("Verdict: HOLD")).toBeVisible({ timeout: 30_000 });
  const deccan = page.locator(".row", { hasText: "Deccan Steel" });
  await deccan.getByRole("button", { name: "Approve to pay" }).click();
  const dlg = page.getByRole("dialog", { name: /Approve Deccan/ });
  const ok = dlg.getByRole("button", { name: "Approve to pay" });
  await expect(ok).toBeDisabled();
  await dlg.getByLabel(/Why are you approving/).fill("Supplier confirmed revised invoice by phone");
  await expect(ok).toBeDisabled();
  await dlg.getByLabel(/input tax credit may be lost/).check();
  await ok.click();
  await expect(deccan).toContainText("Approved to pay");
  await expect(page.locator(".log-table")).toContainText("Supplier confirmed revised invoice by phone");
  // Ask a supplier to fix: the Drafter writes the message
  const ganga = page.locator(".row", { hasText: "GE-2026-3391" });
  await ganga.getByRole("button", { name: "Ask supplier to fix" }).click();
  const draft = page.getByRole("dialog", { name: /Ask Ganga/ });
  await expect(draft.getByLabel("Message")).toHaveValue(/Supplier GSTIN is invalid/);
  await draft.getByRole("button", { name: "Mark as queried" }).click();
  await expect(ganga).toContainText("Queried with supplier");
  const dl = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export CSV" }).click();
  expect((await dl).suggestedFilename()).toBe("munim-decisions.csv");
});

test("a changed bank account is only learned after you confirm the phone check", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Load the 9 sample invoices/ }).click();
  await page.getByRole("button", { name: /Audit 9 invoices/ }).click();
  await expect(page.getByLabel("Verdict: HOLD")).toBeVisible({ timeout: 30_000 });
  const row = page.locator(".row", { hasText: "KPI/26-27/0431" });
  await row.getByRole("button", { name: "I've verified the new bank account" }).click();
  const dlg = page.getByRole("dialog", { name: "Save the new bank account?" });
  await expect(dlg.getByRole("button", { name: "Save new account" })).toBeDisabled();
  await dlg.getByRole("checkbox").check();
  await dlg.getByRole("button", { name: "Save new account" }).click();
  await expect(row).toContainText("You verified the new bank account");
  await page.getByRole("button", { name: /Your business|Settings/ }).click();
  await expect(page.locator(".memory li", { hasText: "Kaveri" })).toContainText("…7735");
});

test("voice-style decision opens the right confirmation", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Load the 9 sample invoices/ }).click();
  await page.getByRole("button", { name: /Audit 9 invoices/ }).click();
  await expect(page.getByLabel("Verdict: HOLD")).toBeVisible({ timeout: 30_000 });
  await page.getByRole("textbox", { name: "Command" }).fill("hold Vista Facility invoice");
  await page.getByRole("button", { name: "Send" }).click();
  await page.getByRole("dialog", { name: "Confirm what Munim understood" }).getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByRole("dialog", { name: "Put this invoice on hold?" })).toBeVisible();
});
