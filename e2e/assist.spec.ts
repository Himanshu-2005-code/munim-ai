import { expect, runDemo, test } from "./fixture";

const openVoice = async (page: import("@playwright/test").Page) => {
  await page.getByRole("button", { name: "Talk to Parakh" }).click();
};

test("typed command: Clerk proposes, nothing happens until you confirm", async ({ page }) => {
  await page.goto("/");
  await openVoice(page);
  await page.getByRole("textbox", { name: "Command" }).fill("load the samples and audit them");
  await page.getByRole("button", { name: "Send" }).click();
  const card = page.getByRole("dialog", { name: "Confirm what Parakh understood" });
  await expect(card).toContainText("load the sample invoices");
  await expect(card).toContainText("run the audit");
  await card.getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByLabel("Verdict: HOLD").first()).toBeVisible({ timeout: 30_000 });
});

test("spoken invoice is shown as editable fields, then joins the batch", async ({ page }) => {
  await page.goto("/");
  await openVoice(page);
  await page.getByRole("button", { name: /Invoice from Kaveri Packaging/ }).click();
  const card = page.getByRole("dialog", { name: "Confirm what Parakh understood" });
  await expect(card.getByLabel("Supplier")).toHaveValue("Kaveri Packaging");
  await card.getByLabel("Qty").fill("350");
  await card.getByRole("button", { name: "Confirm" }).click();
  await expect(page.locator(".doc-list li")).toContainText("Voice — Kaveri Packaging");
});

test("approvals: paying a held invoice needs a reason; queries draft a message; all logged", async ({ page }) => {
  await runDemo(page);
  await page.goto("/#/approvals");
  const deccan = page.locator(".qcard", { hasText: "Deccan Steel" });
  await deccan.getByRole("button", { name: "Approve to pay" }).click();
  const dlg = page.getByRole("dialog", { name: /Approve Deccan/ });
  const ok = dlg.getByRole("button", { name: "Approve to pay" });
  await expect(ok).toBeDisabled();
  await dlg.getByLabel(/Why are you approving/).fill("Supplier confirmed revised invoice by phone");
  await expect(ok).toBeDisabled();
  await dlg.getByLabel(/input tax credit may be lost/).check();
  await ok.click();
  await expect(page.locator(".qcard", { hasText: "Deccan Steel" })).toHaveCount(0);
  const ganga = page.locator(".qcard", { hasText: "GE-2026-3391" });
  await ganga.getByRole("button", { name: "Ask supplier to fix" }).click();
  const draft = page.getByRole("dialog", { name: /Ask Ganga/ });
  await expect(draft.getByLabel("Message")).toHaveValue(/Supplier GSTIN is invalid/);
  await draft.getByRole("button", { name: "Mark as queried" }).click();
  await page.goto("/#/reports");
  await expect(page.locator(".log-table")).toContainText("Supplier confirmed revised invoice by phone");
  await expect(page.locator(".log-table")).toContainText("Queried");
  const dl = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export CSV" }).click();
  expect((await dl).suggestedFilename()).toBe("parakh-decisions.csv");
});

test("a changed bank account is only learned after you confirm the phone check", async ({ page }) => {
  await runDemo(page);
  await page.goto("/#/inbox");
  await page.locator(".itable tbody tr", { hasText: "KPI/26-27/0431" }).click();
  await page.getByRole("button", { name: "I've verified the new bank account" }).click();
  const dlg = page.getByRole("dialog", { name: "Save the new bank account?" });
  await expect(dlg.getByRole("button", { name: "Save new account" })).toBeDisabled();
  await dlg.getByRole("checkbox").check();
  await dlg.getByRole("button", { name: "Save new account" }).click();
  await expect(page.getByText("You verified the new bank account")).toBeVisible();
  await page.goto("/#/suppliers");
  await expect(page.locator("tr", { hasText: "Kaveri" })).toContainText("…7735");
});

test("voice-style decision opens the invoice with the right confirmation", async ({ page }) => {
  await runDemo(page);
  await openVoice(page);
  await page.getByRole("textbox", { name: "Command" }).fill("hold Vista Facility invoice");
  await page.getByRole("button", { name: "Send" }).click();
  await page.getByRole("dialog", { name: "Confirm what Parakh understood" }).getByRole("button", { name: "Confirm" }).click();
  await expect(page).toHaveURL(/#\/inbox\//);
  await expect(page.getByRole("dialog", { name: "Put this invoice on hold?" })).toBeVisible();
});

test("Hindi: a Devanagari command is understood, answered in Hindi, and opens the invoice", async ({ page }) => {
  await runDemo(page);
  await page.getByRole("button", { name: "Talk to Parakh" }).click();
  await page.getByRole("textbox", { name: "Command" }).fill("विस्टा का बिल होल्ड करो");
  await page.getByRole("button", { name: "Send" }).click();
  const card = page.getByRole("dialog", { name: "Confirm what Parakh understood" });
  await expect(card).toContainText("मैंने समझा");
  await expect(card).toContainText("Vista का बिल होल्ड करना");
  await card.getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByRole("dialog", { name: "Put this invoice on hold?" })).toBeVisible();
});

test("Hindi: a spoken invoice with Hindi numbers becomes editable fields", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Talk to Parakh" }).click();
  await page.getByRole("button", { name: /कावेरी का बिल/ }).click();
  const card = page.getByRole("dialog", { name: "Confirm what Parakh understood" });
  await expect(card.getByLabel("Supplier")).toHaveValue("Kaveri");
  await expect(card.getByLabel("Qty")).toHaveValue("300");
});
