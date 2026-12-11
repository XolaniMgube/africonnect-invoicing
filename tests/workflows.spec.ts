import { test, expect, type Locator, type Page } from "@playwright/test";
import fs from "node:fs/promises";
import { createFixtures } from "../src/data/fixtures";
// These tests use the fictional fixtures of the browser-only demo backend.
test.skip(
  process.env.E2E_SUPABASE === "1",
  "Runs against the browser-only demo (NEXT_PUBLIC_DATA_BACKEND=local).",
);
async function login(page: Page) {
  await page.goto("/login");
  await page
    .getByLabel("Email address")
    .fill("user@africonnectsolutions.co.za");
  await page.getByLabel("Password", { exact: true }).fill("User@2026");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Workspace overview" }),
  ).toBeVisible();
}
/** "2099-12-31" → "31/12/2099", as date fields are typed. */
const dmy = (iso: string) => iso.split("-").reverse().join("/");
/** Picks an option, by value, in one of the app's Select dropdowns. */
async function choose(trigger: Locator, value: string) {
  await trigger.click();
  await trigger
    .page()
    .locator(`.select-menu [role="option"][data-value="${value}"]`)
    .click();
}
async function storage(page: Page) {
  return page.evaluate(() =>
    JSON.parse(localStorage.getItem("africonnect-invoicing:v1") || "{}"),
  );
}
/** Opens the customer dropdown, searches it and picks the customer. */
async function pickCustomer(page: Page, name: string) {
  const customer = page.getByRole("combobox", {
    name: "Customer",
    exact: true,
  });
  await customer.click();
  await customer.fill(name);
  await page.getByRole("option", { name: new RegExp(name) }).click();
  await expect(customer).toHaveValue(name);
}
test("login validation, protected direct routes, filters, session refresh and logout", async ({
  page,
}) => {
  await page.goto("/businesses/glen/customers");
  await expect(page).toHaveURL(/\/login/);
  await page.getByLabel("Email address").fill("wrong@example.com");
  await page.getByLabel("Password", { exact: true }).fill("wrong");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(
    page
      .locator("[role=alert]:visible")
      .filter({ hasText: /incorrect|not saved|not been changed/ }),
  ).toContainText("incorrect");
  await page.getByRole("button", { name: "Show password" }).click();
  await expect(page.getByLabel("Password", { exact: true })).toHaveAttribute(
    "type",
    "text",
  );
  await page
    .getByLabel("Email address")
    .fill("user@africonnectsolutions.co.za");
  await page.getByLabel("Password", { exact: true }).fill("User@2026");
  await page.getByLabel("Password", { exact: true }).press("Enter");
  await expect(
    page.getByRole("heading", { name: "Workspace overview" }),
  ).toBeVisible();
  // The overview has no document table; each business lists its own.
  await expect(
    page.getByRole("heading", { name: "All documents" }),
  ).toHaveCount(0);
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Workspace overview" }),
  ).toBeVisible();
  await page.goto("/businesses/green");
  await choose(page.getByLabel("Filter by status"), "issued");
  await expect(page.locator("tbody:visible tr")).toHaveCount(2);
  await expect(page.locator("tbody:visible")).not.toContainText("Glen Zamba");
  await page.getByRole("tab", { name: /Quotations/ }).click();
  await expect(page.locator("tbody:visible tr")).toHaveCount(1);
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.goto("/documents/glen-doc-0");
  await expect(page).toHaveURL(/\/login/);
});
test("business creation, editing, customers, catalogue, context switch and archive restoration", async ({
  page,
}) => {
  await login(page);
  await page.getByRole("button", { name: "Add business", exact: true }).click();
  await page.getByLabel("Trading / company name").fill("Test Plumbing Co");
  await page.getByLabel("Contact email").fill("hello@plumbing.example");
  await page
    .getByLabel("Business address", { exact: true })
    .fill("1 Example Street");
  // Adding a business is four steps; the rest keep their defaults.
  for (let step = 0; step < 3; step++)
    await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page
    .getByRole("button", { name: "Save business", exact: true })
    .click();
  // Saving a new business opens its workspace so customers can be added next.
  await expect(page).toHaveURL(/\/businesses\/[0-9a-f-]{36}$/);
  await expect(
    page.getByRole("heading", { name: "Test Plumbing Co" }),
  ).toBeVisible();
  await expect(page.locator(".context-bar")).toContainText(
    "Working on: Test Plumbing Co",
  );
  const businessId = page.url().split("/").pop()!;
  await page
    .getByRole("link", { name: "Business settings", exact: true })
    .last()
    .click();
  await page.getByLabel("Phone", { exact: true }).fill("+27 00 000 0300");
  await page
    .getByRole("button", { name: "Save business", exact: true })
    .click();
  await page.getByRole("link", { name: "Customers", exact: true }).click();
  await page
    .getByRole("button", { name: "Add customer", exact: true })
    .first()
    .click();
  await page.getByLabel("Person / company name").fill("Test Recipient");
  await page.getByLabel("Email", { exact: true }).fill("recipient@example.com");
  await page.getByLabel("Billing address").fill("42 Sample Street");
  await page.getByRole("button", { name: "Save customer" }).click();
  await expect(page.locator("tbody:visible")).toContainText("Test Recipient");
  await page
    .getByRole("link", { name: "Items & services", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Add item", exact: true })
    .first()
    .click();
  await page.getByLabel("Item / service name").fill("Leak repair");
  await page.getByLabel("Category", { exact: true }).fill("Repairs");
  await page.getByLabel("Default unit price (R)").fill("950");
  await page.getByRole("button", { name: "Save item" }).click();
  await expect(page.locator("tbody:visible")).toContainText("Leak repair");
  await page.getByRole("button", { name: "Switch business" }).click();
  await page.getByPlaceholder("Find a client business…").fill("Greenleaf");
  await page.getByRole("dialog").getByRole("link").click();
  await expect(page).toHaveURL(/businesses\/green$/);
  await page.getByRole("link", { name: "Customers", exact: true }).click();
  await expect(page.locator("tbody:visible")).not.toContainText(
    "Test Recipient",
  );
  await page.goto("/businesses");
  await page.getByRole("button", { name: "Archive Test Plumbing Co" }).click();
  await page
    .getByRole("button", { name: "Archive business", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Test Plumbing Co" }),
  ).toHaveCount(0);
  await choose(page.getByLabel("Business status"), "archived");
  await page.getByRole("button", { name: "Restore Test Plumbing Co" }).click();
  await page
    .getByRole("button", { name: "Restore business", exact: true })
    .click();
  await page.goto(`/businesses/${businessId}/customers`);
  await expect(page.locator("tbody:visible")).toContainText("Test Recipient");
  await page.reload();
  await expect(page.locator("tbody:visible")).toContainText("Test Recipient");
  // A positive VAT rate is allowed without a registration number.
  await page.goto(`/businesses/${businessId}/settings`);
  await page.getByLabel("Default VAT rate (%)").fill("15");
  await page
    .getByRole("button", { name: "Save business", exact: true })
    .click();
  await expect(page.getByText("Business profile saved.")).toBeVisible();
  expect(
    (await storage(page)).businesses.find(
      (b: { id: string }) => b.id === businessId,
    ).taxRate,
  ).toBe(15);
  await page.reload();
  await expect(page.getByLabel("VAT registration number")).toHaveValue("");
  await expect(page.getByLabel("Default VAT rate (%)")).toHaveValue("15");
});
test("invoice draft, scoped selectors, calculations, persistence, unsaved warning, issue and immutable snapshot", async ({
  page,
}) => {
  await login(page);
  await page.getByRole("button", { name: "Create document" }).click();
  await choose(page.getByLabel("Issuing client business"), "glen");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  // The customer dropdown lists this business's customers and searches them.
  const customer = page.getByRole("combobox", {
    name: "Customer",
    exact: true,
  });
  await customer.click();
  await expect(page.getByRole("option")).toHaveCount(2);
  await customer.fill("eastwood");
  await expect(page.getByRole("option")).toHaveCount(1);
  await customer.fill("no such customer");
  await expect(page.getByRole("option")).toHaveCount(0);
  await expect(page.getByRole("listbox")).toContainText("No customers match");
  await customer.fill("mahlangu");
  await customer.press("Enter");
  await expect(customer).toHaveValue("Mahlangu Property Group");
  await expect(page.locator(".customer-summary:visible")).toContainText(
    "Mahlangu Property Group",
  );
  await page.getByRole("button", { name: "From catalogue" }).click();
  await expect(page.getByRole("dialog")).not.toContainText(
    "Garden maintenance",
  );
  await page.getByRole("button", { name: /Site preparation/ }).click();
  await page.getByLabel("Quantity", { exact: true }).fill("2");
  await page.getByLabel("Unit price (R)").fill("100.25");
  await expect(page.locator(".summary-total:visible")).toContainText("230,58");
  // Lines have no description box; the item total and unit price fill each other.
  await expect(page.getByLabel("Description", { exact: true })).toHaveCount(0);
  const unitPrice = page.getByLabel("Unit price (R)");
  const itemTotal = page.getByLabel("Item total (R)");
  await expect(itemTotal).toHaveValue("200.5");
  await itemTotal.fill("301");
  await expect(unitPrice).toHaveValue("150.5");
  // The typed total stays fixed when the quantity changes, even when it
  // does not divide into whole cents.
  await page.getByLabel("Quantity", { exact: true }).fill("3");
  await expect(unitPrice).toHaveValue("100.33");
  await expect(itemTotal).toHaveValue("301");
  await expect(page.locator(".summary-total:visible")).toContainText("346,15");
  // Typing a unit price makes it the fixed one again.
  await unitPrice.fill("100.25");
  await page.getByLabel("Quantity", { exact: true }).fill("2");
  await expect(itemTotal).toHaveValue("200.5");
  await expect(page.locator(".summary-total:visible")).toContainText("230,58");
  page.once("dialog", (dialog) => dialog.dismiss());
  await page.getByRole("link", { name: "Overview", exact: true }).click();
  await expect(page).toHaveURL(/documents\/new/);
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page).toHaveURL(/\/documents\/[0-9a-f-]{36}$/);
  const url = page.url();
  await page.reload();
  await expect(page.getByLabel("Quantity", { exact: true })).toHaveValue("2");
  await page.getByLabel("Quantity", { exact: true }).fill("3");
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await page
    .getByRole("button", { name: "Issue invoice", exact: true })
    .click();
  await page.getByRole("button", { name: "Confirm & issue" }).click();
  await expect(page.getByText("Issued invoice", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Save draft", exact: true }),
  ).toHaveCount(0);
  const before = await storage(page);
  const saved = before.documents.find((d: { id: string }) =>
    url.endsWith(d.id),
  );
  await page.goto("/businesses/glen/settings");
  await page
    .getByLabel("Trading / company name")
    .fill("Updated Construction Identity");
  await page.getByLabel("Bank name", { exact: true }).fill("Changed Demo Bank");
  await page
    .getByRole("button", { name: "Save business", exact: true })
    .click();
  await page.goto(url);
  await expect(page.locator(".document-paper:visible")).toContainText(
    "Glen Zamba Construction",
  );
  await expect(page.locator(".document-paper:visible")).not.toContainText(
    "Changed Demo Bank",
  );
  const after = await storage(page);
  expect(
    after.documents.find((d: { id: string }) => url.endsWith(d.id)),
  ).toEqual(saved);
  await page.getByRole("button", { name: "Log out" }).click();
  await login(page);
  await page.goto(url);
  await expect(page.getByText("Issued invoice", { exact: true })).toBeVisible();
});
test("quotation creation, preview, issue, linked conversion and duplicate prevention", async ({
  page,
}) => {
  await login(page);
  await page.goto("/businesses/green/documents/new?kind=quotation");
  await pickCustomer(page, "Willow Ridge Estate");
  await page.getByRole("button", { name: "Add custom line" }).click();
  await page.getByLabel("Line 1 name").fill("Seasonal planting");
  await page.getByLabel("Unit price (R)").fill("500");
  await page.getByLabel("Quantity", { exact: true }).fill("2");
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  await expect(page.getByRole("dialog").locator(".paper-title")).toContainText(
    "QUOTATION",
  );
  await expect(page.getByRole("dialog")).toContainText("No VAT charged.");
  await page.getByRole("button", { name: "Close dialog" }).click();
  await page
    .getByRole("button", { name: "Issue quotation", exact: true })
    .click();
  await page.getByRole("button", { name: "Confirm & issue" }).click();
  // The previous route stays mounted (hidden), so match the visible copy.
  await expect(
    page
      .getByText("Issued quotation", { exact: true })
      .filter({ visible: true }),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/documents\/[0-9a-f-]{36}$/);
  const quoteUrl = page.url();
  await page.getByRole("button", { name: "Convert to invoice" }).click();
  await expect(
    page.getByLabel("Invoice date", { exact: true }).filter({ visible: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Created from quotation", { exact: false }).first(),
  ).toBeVisible();
  await expect(page).not.toHaveURL(quoteUrl);
  const invoiceUrl = page.url();
  const count = (await storage(page)).documents.length;
  await page.goto(quoteUrl);
  await page.getByRole("link", { name: "Open linked invoice" }).click();
  await expect(page).toHaveURL(invoiceUrl);
  expect((await storage(page)).documents.length).toBe(count);
});
test("empty business: inline customer, business-switch warning and a fresh editor after saving", async ({
  page,
}) => {
  await login(page);
  await page
    .getByRole("link", { name: /Moya Event Styling/ })
    .first()
    .click();
  await expect(page.locator(".context-bar")).toContainText(
    "Working on: Moya Event Styling",
  );
  await expect(page.getByText("No invoices found")).toBeVisible();
  await page.getByRole("button", { name: "Create document" }).click();
  await choose(
    page.getByRole("dialog").getByLabel("Document type"),
    "quotation",
  );
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page).toHaveURL(/moya\/documents\/new\?kind=quotation/);
  await expect(page.getByText("has no customers yet")).toBeVisible();
  await page.getByRole("button", { name: "Add a new customer" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Person / company name").fill("Lindiwe Events Trust");
  await dialog
    .getByLabel("Email", { exact: true })
    .fill("events@lindiwe.example");
  await dialog
    .getByLabel("Billing address")
    .fill("7 Sample Lane\nDurban, 0000");
  await dialog.getByRole("button", { name: "Save customer" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(".customer-summary:visible")).toContainText(
    "Lindiwe Events Trust",
  );
  await page.getByRole("button", { name: "Add custom line" }).click();
  await page.getByLabel("Line 1 name").fill("Table styling");
  await page.getByLabel("Quantity", { exact: true }).fill("12");
  await page.getByLabel("Unit price (R)").fill("185.5");
  await expect(page.locator(".summary-total:visible")).toContainText("226,00");
  // Switching business with unsaved work asks first; dismissing keeps the draft.
  await page.getByRole("button", { name: "Switch business" }).click();
  page.once("dialog", (d) => d.dismiss());
  await page
    .getByRole("dialog")
    .getByRole("link", { name: /Glen Zamba/ })
    .click();
  await expect(page).toHaveURL(/moya\/documents\/new/);
  await page.keyboard.press("Escape");
  await expect(page.getByLabel("Line 1 name")).toHaveValue("Table styling");
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page).toHaveURL(/\/documents\/[0-9a-f-]{36}$/);
  await expect(
    page.getByRole("heading", { name: "Draft quotation" }),
  ).toBeVisible();
  // The new customer belongs to Moya only.
  const data = await storage(page);
  const created = data.customers.find(
    (c: { name: string }) => c.name === "Lindiwe Events Trust",
  );
  expect(created.businessId).toBe("moya");
  // Starting another quotation opens a blank editor, not the saved one.
  await page.getByRole("link", { name: "Business documents" }).click();
  await page.getByRole("tab", { name: /Quotations/ }).click();
  await expect(page.locator("tbody:visible")).toContainText("Unnumbered draft");
  await page.getByRole("button", { name: "Create document" }).click();
  await choose(
    page.getByRole("dialog").getByLabel("Document type"),
    "quotation",
  );
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Draft quotation" }),
  ).toBeVisible();
  await expect(
    page.getByRole("combobox", { name: "Customer", exact: true }),
  ).toHaveValue("");
  await page.goto("/businesses/glen/documents/new?kind=invoice");
  await page.getByRole("combobox", { name: "Customer", exact: true }).click();
  await expect(page.getByRole("option")).toHaveCount(2);
  await expect(page.getByRole("option", { name: /Lindiwe/ })).toHaveCount(0);
});
test("editing issued invoices and quotations keeps one document with suffixed numbers", async ({
  page,
}) => {
  await login(page);
  for (const [kind, id, number] of [
    ["invoice", "green-doc-0", "GG-INV-0001"],
    ["quotation", "green-doc-3", "GG-QUO-0001"],
  ]) {
    await page.goto(`/documents/${id}`);
    const count = (
      (await storage(page)).documents || createFixtures().documents
    ).length;
    const heading = (name: string) =>
      page
        .getByRole("heading", { name, exact: true })
        .filter({ visible: true });
    await expect(heading(number)).toBeVisible();
    await page
      .getByRole("button", { name: `Edit ${kind}`, exact: true })
      .click();
    await expect(page).toHaveURL(new RegExp(`/documents/${id}$`));
    await expect(
      page.getByText(`Saving changes gives it the number ${number}-1;`),
    ).toBeVisible();
    await page.getByLabel("Quantity", { exact: true }).first().fill("10");
    await page
      .getByRole("button", { name: "Save changes", exact: true })
      .click();
    await expect(
      page.getByText(`Changes saved. The ${kind} is now ${number}-1.`),
    ).toBeVisible();
    await expect(heading(`${number}-1`)).toBeVisible();
    await expect(page.locator(".document-paper:visible")).toContainText(
      `${number}-1`,
    );
    let saved = (await storage(page)).documents.find(
      (d: { id: string }) => d.id === id,
    );
    expect(saved.number).toBe(number);
    expect(saved.edits).toBe(1);
    expect((await storage(page)).documents.length).toBe(count);
    // Edited again before it's given out: it keeps -1.
    await page
      .getByRole("button", { name: `Edit ${kind}`, exact: true })
      .click();
    await page.getByLabel("Quantity", { exact: true }).first().fill("11");
    await page
      .getByRole("button", { name: "Save changes", exact: true })
      .click();
    await expect(heading(`${number}-1`)).toBeVisible();
    // Downloading gives it out: the next edit is -2.
    const download = page.waitForEvent("download");
    await page
      .getByRole("button", { name: "Download PDF", exact: true })
      .click();
    expect((await download).suggestedFilename()).toBe(`${number}-1.pdf`);
    await expect(page.locator(".version-history")).toContainText(
      `${number}-1 (given out`,
    );
    await page
      .getByRole("button", { name: `Edit ${kind}`, exact: true })
      .click();
    await page.getByLabel("Quantity", { exact: true }).first().fill("12");
    await page
      .getByRole("button", { name: "Save changes", exact: true })
      .click();
    await expect(heading(`${number}-2`)).toBeVisible();
    saved = (await storage(page)).documents.find(
      (d: { id: string }) => d.id === id,
    );
    expect(saved.edits).toBe(3);
    // Cancelling an edit leaves it unchanged.
    await page
      .getByRole("button", { name: `Edit ${kind}`, exact: true })
      .click();
    await page.getByLabel("Quantity", { exact: true }).first().fill("99");
    await page
      .getByRole("button", { name: "Cancel editing", exact: true })
      .click();
    await expect(heading(`${number}-2`)).toBeVisible();
    // The list shows the document once, with its current number.
    await page.goto(`/businesses/green`);
    if (kind === "quotation")
      await page
        .getByRole("tab", { name: /Quotations/ })
        .filter({ visible: true })
        .click();
    await expect(
      page
        .getByRole("link", { name: `Open ${number}-2` })
        .filter({ visible: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: `Open ${number}`, exact: true }),
    ).toHaveCount(0);
  }
});
test("drafts without prefixes receive numbers only when issued", async ({
  page,
}) => {
  await login(page);
  await page.goto("/businesses/glen/settings");
  await page.getByLabel("Invoice prefix").fill("");
  await page.getByLabel("Quotation prefix").fill("");
  await page
    .getByRole("button", { name: "Save business", exact: true })
    .click();
  await expect(page.getByText("Business profile saved.")).toBeVisible();
  for (let i = 0; i < 2; i++) {
    await page.goto("/businesses/glen/documents/new?kind=invoice");
    // The field shows the next number.
    await expect(
      page
        .getByLabel("Invoice number", { exact: true })
        .filter({ visible: true }),
    ).toHaveValue("0004");
    await pickCustomer(page, "Mahlangu Property Group");
    await page.getByRole("button", { name: "Add custom line" }).click();
    await page.getByLabel("Line 1 name").fill("Work");
    await page.getByLabel("Unit price (R)").fill("100");
    await page.getByRole("button", { name: "Save draft", exact: true }).click();
    await expect(page).toHaveURL(/\/documents\/[0-9a-f-]{36}$/);
    await expect(
      page.getByRole("heading", { name: "Draft invoice", exact: true }),
    ).toBeVisible();
  }
  await page
    .getByRole("button", { name: "Issue invoice", exact: true })
    .click();
  await page.getByRole("button", { name: "Confirm & issue" }).click();
  await expect(
    page.getByRole("heading", { name: "0004", exact: true }),
  ).toBeVisible();
});
test("short and multipage PDF downloads contain real PDF data", async ({
  page,
}) => {
  await login(page);
  for (const id of ["green-doc-0", "glen-doc-2"]) {
    await page.goto(`/documents/${id}`);
    const event = page.waitForEvent("download");
    await page
      .getByRole("button", { name: "Download PDF", exact: true })
      .click();
    const download = await event;
    const path = await download.path();
    const data = await fs.readFile(path!);
    await download.saveAs(`test-results/${id}.pdf`);
    expect(data.subarray(0, 4).toString()).toBe("%PDF");
    expect(data.length).toBeGreaterThan(2000);
    const pages = [...data.toString("latin1").matchAll(/\/Type \/Page\b/g)]
      .length;
    if (id === "glen-doc-2") expect(pages).toBeGreaterThan(1);
    else expect(pages).toBe(1);
  }
});
test("failed saves and malformed records preserve data; responsive layouts have no page overflow", async ({
  page,
}) => {
  await login(page);
  await page.goto("/businesses/glen/settings");
  await page.getByLabel("Trading / company name").fill("Cannot save this");
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException("Quota exceeded", "QuotaExceededError");
    };
  });
  await page
    .getByRole("button", { name: "Save business", exact: true })
    .click();
  await expect(
    page
      .locator("[role=alert]:visible")
      .filter({ hasText: /incorrect|not saved|not been changed/ }),
  ).toContainText("not saved");
  await expect(
    page.getByText("You have unsaved changes", { exact: true }),
  ).toBeVisible();
  page.once("dialog", (dialog) => dialog.accept());
  await page.reload();
  await expect(page.getByLabel("Trading / company name")).toHaveValue(
    "Glen Zamba Construction",
  );
  for (const width of [1440, 820, 390]) {
    await page.setViewportSize({ width, height: 950 });
    await page.goto("/overview");
    await expect(
      page.getByRole("heading", { name: "Workspace overview" }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: `test-results/overview-${width}.png`,
      fullPage: true,
    });
  }
  // Phone layouts: lists become cards and documents stack without page overflow.
  for (const path of [
    "/businesses/glen",
    "/businesses/glen/customers",
    "/businesses/glen/items",
    "/businesses/glen/documents/new?kind=invoice",
    "/documents/glen-doc-2",
  ]) {
    await page.goto(path);
    await expect(page.locator(".context-bar")).toContainText("Working on:");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: `test-results/mobile-${path.replace(/[^a-z0-9]+/gi, "-")}.png`,
      fullPage: true,
    });
  }
  await page.getByRole("button", { name: "Open navigation" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "Close dialog" }).click();
  await page.evaluate(() =>
    localStorage.setItem("africonnect-invoicing:v1", "{malformed"),
  );
  await page.reload();
  await expect(
    page
      .locator("[role=alert]:visible")
      .filter({ hasText: /incorrect|not saved|not been changed/ }),
  ).toContainText("not been changed");
  expect(
    await page.evaluate(() => localStorage.getItem("africonnect-invoicing:v1")),
  ).toBe("{malformed");
});

test("discounts balance on new and edited invoices/quotations, previews, PDFs and conversion", async ({
  page,
}) => {
  // Previous routes stay mounted (hidden), so match only the visible field.
  const discount = () =>
    page.getByRole("spinbutton", { name: "Discount amount (R)" });
  await login(page);
  for (const kind of ["invoice", "quotation"]) {
    await page.goto(`/businesses/glen/documents/new?kind=${kind}`);
    await pickCustomer(page, "Mahlangu Property Group");
    await page.getByRole("button", { name: "Add custom line" }).click();
    await page.getByLabel("Line 1 name").fill("Discounted project");
    await page.getByLabel("Unit price (R)").fill("1000");
    await discount().fill("100");
    await expect(page.locator(".summary-total:visible")).toContainText(
      "1 035,00",
    );
    await page.getByRole("button", { name: "Save draft", exact: true }).click();
    await expect(page).toHaveURL(/\/documents\/[0-9a-f-]{36}$/);
    const url = page.url();
    await page.reload();
    await expect(discount()).toHaveValue("100");
    await discount().fill("1001");
    await page.getByRole("button", { name: "Save draft", exact: true }).click();
    await expect(page.locator(".form-error:visible")).toContainText(
      "cannot exceed the subtotal",
    );
    await discount().fill("200");
    await page
      .getByRole("button", { name: `Issue ${kind}`, exact: true })
      .click();
    await page.getByRole("button", { name: "Confirm & issue" }).click();
    await expect(
      page.locator(".document-paper:visible .paper-totals"),
    ).toContainText("920,00");
    const issuedUrl = page.url();
    await page
      .getByRole("button", { name: `Edit ${kind}`, exact: true })
      .click();
    // Editing an issued document keeps it in place.
    await expect(page).toHaveURL(issuedUrl);
    await discount().fill("250");
    await page
      .getByRole("button", { name: "Save changes", exact: true })
      .click();
    const totals = page.locator(".document-paper:visible .paper-totals");
    await expect(totals).toContainText("Discount");
    await expect(totals).toContainText("250,00");
    await expect(totals).toContainText("112,50");
    await expect(totals).toContainText("862,50");
    const downloadEvent = page.waitForEvent("download");
    await page
      .getByRole("button", { name: "Download PDF", exact: true })
      .click();
    await (await downloadEvent).saveAs(`test-results/discount-${kind}.pdf`);
    await page.reload();
    await expect(totals).toContainText("862,50");
    if (kind === "quotation") {
      await page
        .getByRole("button", { name: "Convert to invoice", exact: true })
        .click();
      await expect(page).not.toHaveURL(url);
      await expect(discount()).toHaveValue("250");
      await expect(page.locator(".summary-total:visible")).toContainText(
        "862,50",
      );
    }
  }
});
test("customers and items can be deleted; customers used by documents are kept", async ({
  page,
}) => {
  await login(page);
  await page.goto("/businesses/glen/items");
  await expect(page.getByText("Include archived")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Archive / })).toHaveCount(0);
  await page.getByRole("button", { name: "Delete Site preparation" }).click();
  await expect(
    page.getByRole("dialog").getByText(/keep their lines unchanged/),
  ).toBeVisible();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Delete", exact: true })
    .click();
  await expect(page.getByText("Item deleted.")).toBeVisible();
  await page.reload();
  await expect(page.locator("tbody:visible")).toContainText("Brickwork");
  await expect(page.locator("tbody:visible")).not.toContainText(
    "Site preparation",
  );
  // An issued invoice that used the item keeps its line.
  await page.goto("/documents/glen-doc-0");
  await expect(page.locator(".document-paper:visible")).toContainText(
    "Site preparation",
  );

  await page.goto("/businesses/glen/customers");
  await page
    .getByRole("button", { name: "Delete Mahlangu Property Group" })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("can’t be deleted");
  await expect(
    dialog.getByRole("button", { name: "Delete", exact: true }),
  ).toHaveCount(0);
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await page
    .getByRole("button", { name: "Add customer", exact: true })
    .first()
    .click();
  await page.getByLabel("Person / company name").fill("Short-lived Customer");
  await page.getByRole("button", { name: "Save customer" }).click();
  await expect(page.locator("tbody:visible")).toContainText(
    "Short-lived Customer",
  );
  await page
    .getByRole("button", { name: "Delete Short-lived Customer" })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Delete", exact: true })
    .click();
  await expect(page.getByText("Customer deleted.")).toBeVisible();
  await page.reload();
  await expect(page.locator("tbody:visible")).toContainText(
    "Mahlangu Property Group",
  );
  await expect(page.locator("tbody:visible")).not.toContainText(
    "Short-lived Customer",
  );
  const saved = await storage(page);
  expect(
    saved.customers.some(
      (c: { name: string }) => c.name === "Short-lived Customer",
    ),
  ).toBe(false);
});
test("businesses choose a document template; issued documents keep theirs", async ({
  page,
}) => {
  await login(page);
  await page.goto("/businesses/glen/settings");
  await page.locator(".template-option", { hasText: "Executive" }).click();
  await expect(page.getByRole("radio", { name: /Executive/ })).toBeChecked();
  await page.getByLabel("Primary colour").fill("#0f2340");
  await page.getByLabel("Signatory name").fill("T. Example");
  await page.getByLabel("Signatory title").fill("Director");
  await page.getByRole("button", { name: "Preview design" }).click();
  const sample = page.getByRole("dialog", { name: "Sample invoice" });
  await expect(sample.locator(".exec-paper")).toContainText("Invoice to :");
  // Executive leaves out the closing line; the payment terms are printed.
  await expect(sample.locator(".exec-paper")).not.toContainText(
    /thank you for your service/i,
  );
  await expect(sample.locator(".exec-paper")).toContainText(
    "Payment within 30 days.",
  );
  await page.keyboard.press("Escape");
  await page
    .getByRole("button", { name: "Save business", exact: true })
    .click();
  await expect(page.getByText("Business profile saved.")).toBeVisible();

  // A draft shows the business's current template.
  await page.goto("/documents/glen-doc-1");
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  const paper = page.getByRole("dialog").locator(".exec-paper");
  await expect(paper).toContainText("Invoice to :");
  await expect(paper).toContainText("CONTACT US");
  await expect(paper).toContainText("PAYMENT DETAILS");
  await expect(paper.locator(".exec-signature")).toContainText("Director");
  await paper.screenshot({ path: "test-results/executive-preview.png" });
  const download = page.waitForEvent("download");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Download PDF", exact: true })
    .click();
  const file = "test-results/executive-invoice.pdf";
  await (await download).saveAs(file);
  const pdf = await fs.readFile(file);
  expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
  expect(pdf.includes("Poppins")).toBe(true);

  // An already-issued invoice keeps the Classic look it was issued with.
  await page.goto("/documents/glen-doc-0");
  await expect(page.locator(".document-paper:visible")).toBeVisible();
  await expect(page.locator(".exec-paper:visible")).toHaveCount(0);

  // Issuing the draft preserves Executive, even after switching back.
  await page.goto("/documents/glen-doc-1");
  await page
    .getByRole("button", { name: "Issue invoice", exact: true })
    .click();
  await page.getByRole("button", { name: "Confirm & issue" }).click();
  await expect(
    page.getByRole("button", { name: "Edit invoice" }),
  ).toBeVisible();
  const issuedUrl = page.url();
  await page.goto("/businesses/glen/settings");
  await page.locator(".template-option", { hasText: "Classic" }).click();
  await expect(page.getByRole("radio", { name: /Classic/ })).toBeChecked();
  await page
    .getByRole("button", { name: "Save business", exact: true })
    .click();
  await expect(page.getByText("Business profile saved.")).toBeVisible();
  await page.goto(issuedUrl);
  await expect(page.locator(".exec-paper:visible")).toContainText("Director");
  await page
    .locator(".exec-paper:visible")
    .screenshot({ path: "test-results/executive-issued.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator(".exec-paper:visible")).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page
    .locator(".exec-paper:visible")
    .screenshot({ path: "test-results/executive-phone.png" });
});
test("business default terms and notes pre-fill new documents and print in every template", async ({
  page,
}) => {
  await login(page);
  await page.goto("/businesses/glen/settings");
  await page
    .getByLabel("Default payment terms")
    .fill("EFT only. Pay within 14 days.");
  await page.getByLabel("Default quotation terms").fill("");
  await page
    .getByLabel("Default document notes")
    .fill("Thanks for your business.");
  await page
    .getByRole("button", { name: "Save business", exact: true })
    .click();
  await expect(page.getByText("Business profile saved.")).toBeVisible();

  // Filled-in defaults are pre-filled and stay editable.
  await page.goto("/businesses/glen/documents/new?kind=invoice");
  const terms = page.getByLabel("Payment terms", { exact: true });
  await expect(terms).toHaveValue("EFT only. Pay within 14 days.");
  await expect(page.getByLabel("Document notes")).toHaveValue(
    "Thanks for your business.",
  );
  await terms.fill("EFT only. Pay within 7 days.");
  await expect(terms).toHaveValue("EFT only. Pay within 7 days.");
  // An empty default leaves the field empty.
  await page.goto("/businesses/glen/documents/new?kind=quotation");
  await expect(page.getByLabel("Quotation terms", { exact: true })).toHaveValue(
    "",
  );

  // Every template prints both, under their own headings.
  await page.goto("/businesses/glen/settings");
  for (const [template, paper] of [
    ["Classic", ".document-paper"],
    ["Executive", ".exec-paper"],
    ["Modern", ".mod-paper"],
  ]) {
    await page.locator(".template-option", { hasText: template }).click();
    await page.getByRole("button", { name: "Preview design" }).click();
    const sample = page.getByRole("dialog", { name: "Sample invoice" });
    await expect(sample.locator(paper)).toContainText(/payment terms/i);
    await expect(sample.locator(paper)).toContainText(
      "EFT only. Pay within 14 days.",
    );
    await expect(sample.locator(paper)).toContainText(
      "Thanks for your business.",
    );
    await page.keyboard.press("Escape");
  }
});
test("the Modern template shows the ring, tinted total and contact bar", async ({
  page,
}) => {
  await login(page);
  await page.goto("/businesses/glen/settings");
  await page.locator(".template-option", { hasText: "Modern" }).click();
  await expect(page.getByRole("radio", { name: /Modern/ })).toBeChecked();
  await page.getByLabel("Primary colour").fill("#f97316");
  await page.getByLabel("Secondary colour").fill("#0b2a3b");
  await page.getByLabel("Website").fill("www.glen.example");
  // Executive's signature fields don't apply to Modern.
  await expect(page.getByLabel("Signatory name")).toHaveCount(0);
  await page
    .getByRole("button", { name: "Save business", exact: true })
    .click();
  await expect(page.getByText("Business profile saved.")).toBeVisible();
  const saved = await storage(page);
  expect(
    saved.businesses.find((b: { id: string }) => b.id === "glen"),
  ).toMatchObject({ template: "modern", website: "www.glen.example" });

  await page.goto("/documents/glen-doc-1");
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  const paper = page.getByRole("dialog").locator(".mod-paper");
  await expect(paper).toContainText("INVOICE TO:");
  await expect(paper).toContainText("GRAND TOTAL");
  await expect(paper).toContainText("BANKING DETAILS:");
  await expect(paper.locator(".mod-bar")).toContainText("www.glen.example");
  // Ring and title lines, with the business registration above the number.
  await expect(paper.locator(".mod-crown")).toBeVisible();
  await expect(paper.locator(".mod-crown")).toContainText(
    /Reg No : .+Invoice No : Assigned on issue/,
  );
  await paper.screenshot({ path: "test-results/modern-preview.png" });
  const download = page.waitForEvent("download");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Download PDF", exact: true })
    .click();
  const file = "test-results/modern-invoice.pdf";
  await (await download).saveAs(file);
  const pdf = await fs.readFile(file);
  expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
  expect(pdf.includes("Poppins")).toBe(true);

  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  await expect(paper).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await paper.screenshot({ path: "test-results/modern-phone.png" });
});
test("the Templates page previews each template with sample details", async ({
  page,
}) => {
  await login(page);
  await page
    .getByRole("link", { name: "Templates", exact: true })
    .first()
    .click();
  await expect(page).toHaveURL(/\/templates$/);
  await expect(page.getByRole("heading", { name: "Templates" })).toBeVisible();
  // Only the sample preview: no business list or business selector.
  await expect(page.getByLabel("Preview with")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Businesses" })).toHaveCount(
    0,
  );
  const preview = page.locator(".templates-preview .document-paper");
  await expect(preview).toContainText("Invoice to :");
  await expect(preview).toContainText("Sample Trading Co");
  await choose(page.getByLabel("Document"), "quotation");
  await expect(preview).toContainText("Quotation to :");
  await expect(preview).not.toContainText("PAYMENT DETAILS");
  await page
    .locator(".templates-preview")
    .screenshot({ path: "test-results/templates-page.png" });
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download sample PDF" }).click();
  const file = "test-results/template-sample.pdf";
  await (await download).saveAs(file);
  expect((await fs.readFile(file)).subarray(0, 5).toString()).toBe("%PDF-");

  const classic = page.locator(".template-option", { hasText: "Classic" });
  await classic.click();
  await expect(preview).toContainText("PREPARED FOR");
  await expect(preview).toContainText("Sample Trading Co");
  await expect(classic).toContainText(/Used by [1-9]\d* businesses/);
  await expect(
    page.locator(".template-option", { hasText: "Executive" }),
  ).toContainText("Used by 0 businesses");

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(preview).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "test-results/templates-phone.png",
    fullPage: true,
  });
});
test("item prices can be hidden on a document, in both templates", async ({
  page,
}) => {
  await login(page);
  await page.goto("/businesses/glen/documents/new?kind=invoice");
  await pickCustomer(page, "Mahlangu Property Group");
  await page.getByRole("button", { name: "Add custom line" }).click();
  await page.getByLabel("Line 1 name").fill("Hidden-price work");
  await page.getByLabel("Unit price (R)").fill("750");
  await page.getByLabel("Quantity", { exact: true }).fill("2");
  const toggle = page.getByRole("checkbox", {
    name: "Show item prices on the document",
  });
  await expect(toggle).toBeChecked();
  await toggle.uncheck();
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator("thead")).not.toContainText("Unit price");
  await expect(dialog.locator("tbody")).not.toContainText("750,00");
  await expect(dialog.locator("tbody")).toContainText("1 500,00");
  await page.getByRole("button", { name: "Close dialog" }).click();
  await page
    .getByRole("button", { name: "Issue invoice", exact: true })
    .click();
  await page.getByRole("button", { name: "Confirm & issue" }).click();
  await expect(page).toHaveURL(/\/documents\/[0-9a-f-]{36}$/);
  await page.reload();
  const paper = page.locator(".document-paper:visible");
  await expect(paper.locator("thead")).toContainText("Qty / unit");
  await expect(paper.locator("thead")).not.toContainText("Unit price");
  await expect(paper).toContainText("1 500,00");
  let download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download PDF", exact: true }).click();
  await (await download).saveAs("test-results/hidden-prices-classic.pdf");

  // A new document in the Executive template.
  await page.goto("/businesses/glen/settings");
  await page.locator(".template-option", { hasText: "Executive" }).click();
  await page
    .getByRole("button", { name: "Save business", exact: true })
    .click();
  await expect(page.getByText("Business profile saved.")).toBeVisible();
  await page.goto("/businesses/glen/documents/new?kind=invoice");
  await pickCustomer(page, "Mahlangu Property Group");
  await page.getByRole("button", { name: "Add custom line" }).click();
  await page.getByLabel("Line 1 name").fill("Hidden-price work");
  await page.getByLabel("Unit price (R)").fill("750");
  await page.getByLabel("Quantity", { exact: true }).fill("2");
  await page
    .getByRole("checkbox", { name: "Show item prices on the document" })
    .uncheck();
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  const exec = page.getByRole("dialog").locator(".exec-paper");
  await expect(exec.locator("thead")).toContainText("Qty");
  await expect(exec.locator("thead")).not.toContainText("Price");
  await expect(exec.locator("tbody")).not.toContainText("750,00");
  download = page.waitForEvent("download");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Download PDF", exact: true })
    .click();
  await (await download).saveAs("test-results/hidden-prices-executive.pdf");
});
test("admins manage roles, super businesses and access", async ({ page }) => {
  await login(page);
  await page
    .getByRole("link", { name: "Users & access", exact: true })
    .first()
    .click();
  await expect(page).toHaveURL(/\/admin$/);
  await expect(
    page.getByRole("heading", { name: "Users & access" }),
  ).toBeVisible();
  const myRole = page.getByLabel("Role for Demo employee");
  await expect(myRole).toHaveText("Admin");
  await expect(page.getByLabel("Role for Thandi Example")).toHaveText("Staff");

  // The last admin can't be demoted.
  await choose(myRole, "staff");
  await expect(page.getByText("Keep at least one admin.")).toBeVisible();
  await expect(myRole).toHaveText("Admin");

  const superGlen = page.getByLabel("Super business: Glen Zamba Construction");
  await superGlen.check();
  await expect(
    page.getByText("Glen Zamba Construction is now a super business."),
  ).toBeVisible();
  const access = page.getByLabel(
    "Thandi Example can see Glen Zamba Construction",
  );
  await expect(access).not.toBeChecked();
  await access.check();
  await expect(
    page.getByText("Thandi Example can now see Glen Zamba Construction."),
  ).toBeVisible();

  await choose(page.getByLabel("Role for Thandi Example"), "admin");
  await expect(page.getByText("Thandi Example is now an admin.")).toBeVisible();

  await page.reload();
  await expect(superGlen).toBeChecked();
  await expect(page.getByLabel("Role for Thandi Example")).toHaveText("Admin");
  // Admins see every business, so the access list is for staff only.
  await expect(access).toHaveCount(0);

  await page.goto("/businesses");
  const card = page.locator(".business-card", {
    hasText: "Glen Zamba Construction",
  });
  await expect(card.locator(".badge.super")).toBeVisible();
  await page.goto("/businesses/glen");
  await expect(page.getByText(/SUPER BUSINESS/)).toBeVisible();

  // Editing the profile keeps the super-business flag.
  await page.goto("/businesses/glen/settings");
  await page.getByLabel("Phone", { exact: true }).fill("+27 00 000 0999");
  await page
    .getByRole("button", { name: "Save business", exact: true })
    .click();
  await expect(page.getByText("Business profile saved.")).toBeVisible();
  await page.goto("/admin");
  await expect(superGlen).toBeChecked();

  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});
test("super businesses record payments, due dates and cancellations; edits keep payments", async ({
  page,
}) => {
  page.on("dialog", (dialog) => void dialog.accept());
  await login(page);
  // Ordinary business: no payments panel.
  await page.goto("/documents/glen-doc-0");
  await expect(page.getByRole("region", { name: "Payments" })).toHaveCount(0);

  await page.goto("/admin");
  await page.getByLabel("Super business: Glen Zamba Construction").check();
  await expect(page.getByText("is now a super business.")).toBeVisible();
  await page.goto("/businesses/glen/settings");
  await expect(page.getByLabel("Payment period (days)")).toHaveValue("30");

  await page.goto("/documents/glen-doc-0");
  const panel = page.getByRole("region", { name: "Payments" });
  await expect(panel).toBeVisible();
  // The due date has its own card; the date field opens from "Change due date".
  const dueCard = page.getByRole("region", { name: "Due date" });
  const due = dueCard.getByLabel("New due date");
  await expect(panel.getByText("Due date")).toHaveCount(0);
  await expect(due).toHaveCount(0);
  await dueCard.getByRole("button", { name: "Change due date" }).click();
  await expect(due).toBeFocused();
  await due.fill("31/12/2099");
  await dueCard.getByRole("button", { name: "Save due date" }).click();
  await expect(page.getByText("Due date updated.")).toBeVisible();
  await expect(dueCard).toContainText("31 Dec 2099");
  await expect(due).toHaveCount(0);
  // Not emailed yet: still "Issued".
  await expect(panel.locator(".badge")).toHaveText("Issued");

  // Recorded in a dialog; the amount starts empty.
  await panel.getByRole("button", { name: "Record payment" }).click();
  const payDialog = page.getByRole("dialog", { name: "Record a payment" });
  await expect(payDialog.getByLabel("Amount (R)")).toHaveValue("");
  await expect(
    payDialog.getByRole("button", { name: "Record payment" }),
  ).toBeDisabled();
  await payDialog.getByLabel("Amount (R)").fill("500");
  await payDialog.getByLabel("Reference (optional)").fill("EFT-123");
  await payDialog.getByRole("button", { name: "Record R 500,00" }).click();
  await expect(payDialog).toHaveCount(0);
  await expect(page.getByText("Payment recorded.")).toBeVisible();
  await expect(panel.locator(".badge")).toHaveText("Partially paid");
  await expect(panel).toContainText("EFT-123");
  await expect(panel).toContainText("R 500,00");

  // An invoice with payments can't be cancelled; it can be edited, but not
  // below what was paid.
  await expect(
    panel.getByRole("button", { name: "Cancel invoice" }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Edit invoice", exact: true }).click();
  for (const price of await page
    .getByLabel("Unit price (R)")
    .filter({ visible: true })
    .all())
    await price.fill("1");
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(page.getByText(/less than the .* already paid/)).toBeVisible();
  await page
    .getByRole("button", { name: "Cancel editing", exact: true })
    .click();

  // Paying the rest with "Full balance".
  await panel.getByRole("button", { name: "Record payment" }).click();
  await payDialog.getByRole("button", { name: /^Full balance/ }).click();
  await payDialog.getByRole("button", { name: /^Record R/ }).click();
  await expect(panel.locator(".badge")).toHaveText("Paid");
  await expect(
    panel.getByRole("button", { name: "Record payment" }),
  ).toHaveCount(0);
  await page.reload();
  await expect(panel.locator(".badge")).toHaveText("Paid");

  // Deleting a payment (to fix a mistake), then overdue via the due date.
  await panel
    .getByRole("button", { name: /Delete payment of R 500,00/ })
    .click();
  await expect(page.getByText("Payment deleted.")).toBeVisible();
  await expect(panel.locator(".badge")).toHaveText("Partially paid");
  const issuedOn = await page.evaluate(
    () =>
      JSON.parse(
        localStorage.getItem("africonnect-invoicing:v1")!,
      ).documents.find((d: { id: string }) => d.id === "glen-doc-0").date,
  );
  // Only an emailed invoice turns overdue: record it as emailed.
  await page.evaluate(() => {
    const key = "africonnect-invoicing:v1";
    const db = JSON.parse(localStorage.getItem(key)!);
    db.emails.push({
      id: "sent-1",
      documentId: "glen-doc-0",
      businessId: "glen",
      kind: "invoice",
      recipients: ["a@b.co"],
      cc: [],
      subject: "Invoice",
      status: "demo",
      error: "",
      invoiceNumber: "GZ-INV-0001",
      sentCopy: "",
      sentCopyError: "",
      createdAt: new Date().toISOString(),
    });
    localStorage.setItem(key, JSON.stringify(db));
  });
  await page.reload();
  await dueCard.getByRole("button", { name: "Change due date" }).click();
  await due.fill(dmy(issuedOn));
  await dueCard.getByRole("button", { name: "Save due date" }).click();
  await expect(panel.locator(".badge")).toHaveText("Overdue");

  // Documents list shows the status and filters by it.
  await page.goto("/businesses/glen");
  await choose(page.getByLabel("Filter by status"), "overdue");
  await expect(page.locator("tbody:visible tr")).toHaveCount(1);
  await expect(page.locator("tbody:visible")).toContainText("GZ-INV-0001");

  // Cancel and restore an unpaid invoice.
  await page.goto("/documents/glen-doc-2");
  await panel.getByRole("button", { name: "Cancel invoice" }).click();
  await page
    .getByRole("dialog")
    .getByLabel("Reason (optional)")
    .fill("Duplicate");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Cancel invoice" })
    .click();
  await expect(page.getByText("Invoice cancelled.")).toBeVisible();
  await expect(panel).toContainText("Duplicate");
  await expect(panel.locator(".badge")).toHaveText("Cancelled");
  await panel.getByRole("button", { name: "Restore" }).click();
  await expect(page.getByText("Invoice restored.")).toBeVisible();
  await expect(panel.locator(".badge")).not.toHaveText("Cancelled");

  // Editing it keeps its payments panel and gives it a suffixed number.
  await page.getByRole("button", { name: "Edit invoice", exact: true }).click();
  await expect(
    page.getByLabel("Due date").filter({ visible: true }),
  ).toBeVisible();
  await page.getByLabel("Quantity", { exact: true }).first().fill("3");
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "GZ-INV-0003-1", exact: true }),
  ).toBeVisible();
  await expect(panel).toBeVisible();
});
test("super businesses email issued invoices (recorded as demo in the browser-only app)", async ({
  page,
}) => {
  await login(page);
  await page.goto("/admin");
  await page.getByLabel("Super business: Glen Zamba Construction").check();
  await expect(page.getByText("is now a super business.")).toBeVisible();

  // Without a sender address the invoice can't be sent yet.
  await page.goto("/documents/glen-doc-0");
  const card = page.getByRole("region", { name: "Email" });
  await expect(
    card.getByRole("button", { name: "Send invoice" }),
  ).toBeDisabled();
  await card.getByRole("link", { name: "business settings" }).click();
  const sender = page.getByLabel("Send invoices from");
  await sender.fill("not-an-email");
  // The browser refuses an invalid address before saving.
  expect(
    await sender.evaluate((el) => (el as HTMLInputElement).validity.valid),
  ).toBe(false);
  await page
    .getByLabel("Send invoices from")
    .fill("info@africonnectsolutions.co.za");
  // Two default CC addresses, copied on every email unless removed.
  await page.getByLabel("Default CC 1 (optional)").fill("boss@example.com");
  await page.getByLabel("Default CC 2 (optional)").fill("books@example.com");
  await page
    .getByRole("button", { name: "Save business", exact: true })
    .click();
  await expect(page.getByText("Business profile saved.")).toBeVisible();
  expect(
    (await storage(page)).businesses.find(
      (b: { id: string }) => b.id === "glen",
    ).defaultCc,
  ).toEqual(["boss@example.com", "books@example.com"]);

  await page.goto("/documents/glen-doc-0");
  await expect(card).toContainText("Not emailed yet.");
  await card.getByRole("button", { name: "Send invoice" }).click();
  const dialog = page.getByRole("dialog", {
    name: /Email invoice GZ-INV-0001/,
  });
  await expect(dialog).toContainText(
    "Glen Zamba Construction <info@africonnectsolutions.co.za>",
  );
  await expect(dialog.getByLabel("To")).toHaveValue(
    "accounts0@glen-customer.example",
  );
  await expect(dialog.getByLabel("Subject")).toHaveValue(
    "Invoice GZ-INV-0001 from Glen Zamba Construction",
  );
  await expect(dialog.getByLabel("Message")).toHaveValue(
    /Good day Sipho Example/,
  );
  // The defaults are pre-filled; one is removed for this email only.
  await expect(dialog.locator(".cc-chip")).toHaveText([
    "boss@example.com",
    "books@example.com",
  ]);
  await dialog
    .getByRole("button", { name: "Remove books@example.com" })
    .click();
  await expect(dialog.locator(".cc-chip")).toHaveText(["boss@example.com"]);
  await dialog.getByLabel("CC (optional)").fill("not valid");
  await dialog.getByRole("button", { name: "Send", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("not");
  await dialog.getByLabel("CC (optional)").fill("finance@example.com");
  await dialog.getByRole("button", { name: "Send", exact: true }).click();
  await expect(
    page.getByText("Demo only: recorded, but nothing was emailed."),
  ).toBeVisible();
  await expect(dialog).toHaveCount(0);
  await expect(card).toContainText(
    "Invoice GZ-INV-0001 from Glen Zamba Construction",
  );
  await expect(card).toContainText("cc boss@example.com, finance@example.com");
  await expect(card).not.toContainText("books@example.com");
  await expect(card.locator(".badge")).toHaveText("Demo");
  await page.reload();
  await expect(card.locator(".badge")).toHaveText("Demo");
  // Emailed to the client: it can no longer be edited.
  await expect(
    page.getByText("It was emailed to the client, so it can’t be edited."),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Edit invoice", exact: true }),
  ).toHaveCount(0);
});
test("super businesses email issued quotations with the default CC; no reminders", async ({
  page,
}) => {
  await login(page);
  await page.goto("/admin");
  await page.getByLabel("Super business: Glen Zamba Construction").check();
  await expect(page.getByText("is now a super business.")).toBeVisible();
  await page.goto("/businesses/glen/settings");
  await page
    .getByLabel("Send invoices from")
    .fill("info@africonnectsolutions.co.za");
  await page.getByLabel("Default CC 1 (optional)").fill("boss@example.com");
  await page
    .getByRole("button", { name: "Save business", exact: true })
    .click();
  await expect(page.getByText("Business profile saved.")).toBeVisible();

  await page.goto("/documents/glen-doc-3");
  const card = page.getByRole("region", { name: "Email" });
  await expect(card).toContainText("Not emailed yet.");
  await expect(page.locator(".badge.issued")).toHaveText("Issued");
  await card.getByRole("button", { name: "Send quotation" }).click();
  const dialog = page.getByRole("dialog", { name: /Email quotation / });
  await expect(dialog.getByLabel("Subject")).toHaveValue(
    /^Quotation .+ from Glen Zamba Construction$/,
  );
  await expect(dialog.getByLabel("Message")).toHaveValue(
    /Please find attached quotation /,
  );
  // The default CC is pre-filled, and more addresses can be added.
  await expect(dialog.locator(".cc-chip")).toHaveText(["boss@example.com"]);
  await dialog.getByLabel("CC (optional)").fill("sales@example.com");
  await dialog.getByRole("button", { name: "Send", exact: true }).click();
  await expect(
    page.getByText("Demo only: recorded, but nothing was emailed."),
  ).toBeVisible();
  await expect(card).toContainText("cc boss@example.com, sales@example.com");
  await expect(page.locator(".badge.emailed")).toHaveText("Emailed");
  // Quotations are only sent: no reminders or payments.
  await expect(page.getByRole("region", { name: "Reminders" })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Payments" })).toHaveCount(0);
  // And they stay editable after being emailed.
  await expect(
    page.getByRole("button", { name: "Edit quotation", exact: true }),
  ).toBeVisible();
});
test("admins save a super business's own mailbox settings", async ({
  page,
}) => {
  await login(page);
  // Ordinary business: no email sending section.
  await page.goto("/businesses/glen/settings");
  await expect(page.getByRole("region", { name: "Email sending" })).toHaveCount(
    0,
  );

  await page.goto("/admin");
  await page.getByLabel("Super business: Glen Zamba Construction").check();
  await expect(page.getByText("is now a super business.")).toBeVisible();
  await page.goto("/businesses/glen/settings");
  await page
    .getByLabel("Send invoices from")
    .fill("info@africonnectsolutions.co.za");
  await page
    .getByRole("button", { name: "Save business", exact: true })
    .click();
  await expect(page.getByText("Business profile saved.")).toBeVisible();
  await page.reload();

  const card = page.getByRole("region", { name: "Email sending" });
  await expect(card).toContainText("Not set up yet");
  await expect(card).toContainText("Save the mail settings first.");
  await expect(card.getByLabel("Send test email to")).toHaveValue(
    "user@africonnectsolutions.co.za",
  );
  await expect(
    card.getByRole("button", { name: "Send test email" }),
  ).toBeDisabled();
  // Suggested from the sender address.
  await expect(card.getByLabel("Outgoing mail server")).toHaveValue(
    "mail.africonnectsolutions.co.za",
  );
  await expect(card.getByLabel("Username (mailbox address)")).toHaveValue(
    "info@africonnectsolutions.co.za",
  );
  await expect(card.getByLabel("Port")).toHaveText("465 (SSL)");
  await card.getByRole("button", { name: "Save mail settings" }).click();
  await expect(card.getByRole("alert")).toContainText(
    "Enter the mailbox password.",
  );
  await card.getByLabel("Mailbox password").fill("secret");
  await card.getByRole("button", { name: "Save mail settings" }).click();
  await expect(page.getByText("Mail settings saved.")).toBeVisible();
  await expect(card.getByLabel("Mailbox password")).toHaveValue("");
  await expect(card).toContainText("Saved.");
  await expect(card).not.toContainText("Save the mail settings first.");
  await card.getByLabel("Send test email to").fill("someone@example.com");
  // The browser-only demo can't send.
  await card.getByRole("button", { name: "Send test email" }).click();
  await expect(
    page.getByText(/browser-only demo can’t send email/),
  ).toBeVisible();
  // Once saved, the password can be left empty.
  await choose(card.getByLabel("Port"), "587");
  await card.getByRole("button", { name: "Save mail settings" }).click();
  await expect(page.getByText("Mail settings saved.")).toBeVisible();
  await page.reload();
  await expect(card.getByLabel("Port")).toHaveText("587 (STARTTLS)");
});
/** Glen as a super business that can email (demo), with the invoice emailed once. */
async function emailedSuperInvoice(page: Page, send = true) {
  page.on("dialog", (dialog) => void dialog.accept());
  await login(page);
  await page.goto("/admin");
  await page.getByLabel("Super business: Glen Zamba Construction").check();
  await expect(page.getByText("is now a super business.")).toBeVisible();
  await page.goto("/businesses/glen/settings");
  await page
    .getByLabel("Send invoices from")
    .fill("accounts@africonnectsolutions.co.za");
  await page
    .getByRole("button", { name: "Save business", exact: true })
    .click();
  await expect(page.getByText("Business profile saved.")).toBeVisible();
  await page.goto("/documents/glen-doc-0");
  if (send) {
    await page
      .getByRole("region", { name: "Email" })
      .getByRole("button", { name: "Send invoice" })
      .click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Send", exact: true })
      .click();
    await expect(
      page.getByText("Demo only: recorded, but nothing was emailed."),
    ).toBeVisible();
  }
}
test("reminders: after emailing, one at a time; edit, pause, resume, send now, cancel", async ({
  page,
}) => {
  await emailedSuperInvoice(page, false);
  const panel = page.getByRole("region", { name: "Reminders" });
  // Not emailed yet: no reminders.
  await expect(panel).toHaveCount(0);
  await page
    .getByRole("region", { name: "Email" })
    .getByRole("button", { name: "Send invoice" })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Send", exact: true })
    .click();
  await expect(panel).toContainText("No reminder set.");
  await expect(panel).toContainText("08:00");

  await panel.getByRole("button", { name: "Set reminder" }).click();
  let dialog = page.getByRole("dialog", { name: /Set a reminder/ });
  await expect(dialog.getByLabel("To")).toHaveValue(
    "accounts0@glen-customer.example",
  );
  await expect(dialog.getByLabel("Subject")).toHaveValue(
    "Reminder: invoice GZ-INV-0001 from Glen Zamba Construction",
  );
  await dialog.getByLabel("Repeat").click();
  await expect(page.locator(".select-menu [role=option]")).toHaveText([
    "No repeat",
    "Every 5 minutes (testing)",
    "Every 3 working days",
    "Every 5 working days",
    "Every 7 working days",
  ]);
  // Escape closes the menu, not the dialog.
  await page.keyboard.press("Escape");
  await expect(page.locator(".select-menu")).toHaveCount(0);
  await expect(dialog).toBeVisible();
  // Starts 7 days from today by default (changeable).
  const inAWeek = new Date(Date.now() + 2 * 3_600_000 + 7 * 86_400_000)
    .toISOString()
    .slice(0, 10);
  await expect(dialog.getByLabel("Start date")).toHaveValue(dmy(inAWeek));
  await dialog.getByLabel("Start date").fill("20/11/2099"); // a Friday
  await choose(dialog.getByLabel("Repeat"), "working_days:3");
  await dialog.getByRole("button", { name: "Set reminder" }).click();
  await expect(
    page.getByText("Reminder set for 20 Nov 2099 at 08:00."),
  ).toBeVisible();
  const current = panel.getByLabel("Current reminder");
  await expect(current).toContainText("Next: 20 Nov 2099 at 08:00");
  await expect(current).toContainText(
    "Repeats every 3 working days until paid",
  );
  await expect(current.locator(".badge")).toHaveText("Scheduled");
  // One at a time.
  await expect(panel.getByRole("button", { name: "Set reminder" })).toHaveCount(
    0,
  );

  // Edit it.
  await current.getByRole("button", { name: "Edit" }).click();
  dialog = page.getByRole("dialog", { name: /Edit the reminder/ });
  await expect(dialog.getByLabel("Next reminder on")).toHaveValue("20/11/2099");
  await expect(dialog.getByLabel("Repeat")).toHaveText("Every 3 working days");
  await dialog.getByLabel("Subject").fill("Please settle GZ-INV-0001");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(
    page.getByText("Reminder updated: 20 Nov 2099 at 08:00."),
  ).toBeVisible();
  await expect(current).toContainText("Please settle GZ-INV-0001");

  // Pause and resume (still ahead: same time).
  await current.getByRole("button", { name: "Pause" }).click();
  await expect(page.getByText("Reminder paused.")).toBeVisible();
  await expect(current.locator(".badge")).toHaveText("Paused");
  await expect(current.getByRole("button", { name: "Send now" })).toHaveCount(
    0,
  );
  await current.getByRole("button", { name: "Resume" }).click();
  await expect(
    page.getByText("Reminder resumed: next on 20 Nov 2099 at 08:00."),
  ).toBeVisible();
  await expect(current.locator(".badge")).toHaveText("Scheduled");

  // Send now: the next one follows, 3 working days later (Wednesday).
  await current.getByRole("button", { name: "Send now" }).click();
  await expect(
    page.getByText("Demo only: recorded, but nothing was emailed."),
  ).toBeVisible();
  await expect(current).toContainText("Next: 25 Nov 2099 at 08:00");
  const earlier = panel.getByLabel("Earlier reminders");
  await expect(earlier.locator(".badge")).toHaveText(["Sent"]);
  await expect(page.getByRole("region", { name: "Email" })).toContainText(
    "Please settle GZ-INV-0001",
  );
  await page.reload();
  await expect(current).toContainText("Next: 25 Nov 2099 at 08:00");

  // Cancel stops the repeat; a new one can then be set.
  await current.getByRole("button", { name: "Cancel reminder" }).click();
  await expect(page.getByText("Reminder cancelled.")).toBeVisible();
  await expect(panel).toContainText("No reminder set.");
  await expect(earlier).toContainText("Cancelled by an admin.");

  // Paying in full cancels a reminder, even a paused one.
  await panel.getByRole("button", { name: "Set reminder" }).click();
  dialog = page.getByRole("dialog", { name: /Set a reminder/ });
  await dialog.getByLabel("Start date").fill("01/12/2099");
  await dialog.getByRole("button", { name: "Set reminder" }).click();
  await expect(dialog).toHaveCount(0);
  await current.getByRole("button", { name: "Pause" }).click();
  await expect(current.locator(".badge")).toHaveText("Paused");
  const payments = page.getByRole("region", { name: "Payments" });
  await payments.getByRole("button", { name: "Record payment" }).click();
  const payDialog = page.getByRole("dialog", { name: "Record a payment" });
  await payDialog.getByRole("button", { name: /^Full balance/ }).click();
  await payDialog.getByRole("button", { name: /^Record R/ }).click();
  await expect(payments.locator(".badge")).toHaveText("Paid");
  await expect(panel).toContainText("Not sent: the invoice was paid.");
  await expect(panel.getByRole("button", { name: "Set reminder" })).toHaveCount(
    0,
  );
  await page.reload();
  await expect(panel).toContainText("No reminder set.");
});
test("payments update the invoice: listed with the balance, renumbered -1 when sent, then -2", async ({
  page,
}) => {
  await emailedSuperInvoice(page);
  const payments = page.getByRole("region", { name: "Payments" });
  const pay = async (amount: string) => {
    await payments.getByRole("button", { name: "Record payment" }).click();
    const payDialog = page.getByRole("dialog", { name: "Record a payment" });
    await payDialog.getByLabel("Amount (R)").fill(amount);
    await payDialog.getByRole("button", { name: /^Record R/ }).click();
    await expect(payments.locator(".badge")).toHaveText("Partially paid");
  };
  await pay("1000");
  // Pending: the next email sends it as -1; the official number is unchanged.
  await expect(page.getByRole("note")).toContainText(
    "The next email or reminder sends the updated invoice as GZ-INV-0001-1",
  );
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "GZ-INV-0001",
  );
  const paper = page.locator(".document-paper:visible");
  await expect(paper).toContainText("PAYMENTS RECEIVED");
  await expect(paper).toContainText("Amount paid");
  await expect(paper).toContainText("Balance due");
  await expect(paper).toContainText("GZ-INV-0001-1");
  // Payments still refer to the original number.
  await expect(paper).toContainText("Payment reference: GZ-INV-0001");
  await paper.screenshot({ path: "test-results/updated-invoice.png" });

  // Emailed: it now carries -1, here and in the list.
  const email = page.getByRole("region", { name: "Email" });
  await email.getByRole("button", { name: "Send invoice" }).click();
  const dialog = page.getByRole("dialog", {
    name: "Email invoice GZ-INV-0001-1",
  });
  await expect(dialog.getByLabel("Subject")).toHaveValue(
    "Invoice GZ-INV-0001-1 from Glen Zamba Construction",
  );
  await dialog.getByRole("button", { name: "Send", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(email.locator("li").first()).toContainText("GZ-INV-0001-1");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "GZ-INV-0001-1",
  );
  await expect(page.getByRole("note")).toContainText(
    "Updated invoice GZ-INV-0001-1 (original GZ-INV-0001)",
  );
  await page.goto("/businesses/glen");
  await expect(
    page.getByRole("link", { name: "Open GZ-INV-0001-1" }),
  ).toBeVisible();

  // The next payment starts -2, which a reminder sends.
  await page.goto("/documents/glen-doc-0");
  await pay("500");
  await expect(page.getByRole("note")).toContainText("as GZ-INV-0001-2");
  const panel = page.getByRole("region", { name: "Reminders" });
  await panel.getByRole("button", { name: "Set reminder" }).click();
  const set = page.getByRole("dialog", { name: /Set a reminder/ });
  await expect(set.getByLabel("Subject")).toHaveValue(
    "Reminder: invoice GZ-INV-0001-2 from Glen Zamba Construction",
  );
  await set.getByLabel("Start date").fill("20/11/2099");
  await set.getByRole("button", { name: "Set reminder" }).click();
  await expect(set).toHaveCount(0);
  await panel
    .getByLabel("Current reminder")
    .getByRole("button", { name: "Send now" })
    .click();
  await expect(
    page.getByText("Demo only: recorded, but nothing was emailed."),
  ).toBeVisible();
  await expect(email.locator("li").first()).toContainText(
    "Reminder: invoice GZ-INV-0001-2",
  );
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "GZ-INV-0001-2",
  );
  // Still one document in the list.
  await page.goto("/businesses/glen");
  await expect(
    page
      .getByRole("link", { name: /^Open GZ-INV-0001(-\d+)?$/ })
      .filter({ visible: true }),
  ).toHaveText([""]);
  await expect(
    page.getByRole("link", { name: "Open GZ-INV-0001-2" }),
  ).toBeVisible();
});
test("super businesses copy catalogue descriptions onto quote and invoice lines", async ({
  page,
}) => {
  await login(page);
  await page.goto("/admin");
  await page.getByLabel("Super business: Glen Zamba Construction").check();
  await expect(page.getByText("is now a super business.")).toBeVisible();

  await page.goto("/businesses/glen/documents/new?kind=quotation");
  await pickCustomer(page, "Mahlangu Property Group");
  await page.getByRole("button", { name: "From catalogue" }).click();
  await page.getByRole("button", { name: /Site preparation/ }).click();
  const description = page
    .getByLabel("Description", { exact: true })
    .filter({ visible: true });
  await expect(description).toHaveValue("Ground clearing and preparation");
  // Editable on the line, without changing the catalogue.
  await description.fill("Ground clearing, levelling and preparation");
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  await expect(page.getByRole("dialog").locator("tbody")).toContainText(
    "Ground clearing, levelling and preparation",
  );
  await page.getByRole("button", { name: "Close dialog" }).click();
  await page.goto("/businesses/glen/items");
  await expect(page.locator("tbody:visible")).toContainText(
    "Ground clearing and preparation",
  );

  // Ordinary businesses keep lines without descriptions.
  await page.goto("/businesses/green/documents/new?kind=invoice");
  await pickCustomer(page, "Willow Ridge Estate");
  await page.getByRole("button", { name: "From catalogue" }).click();
  await page.getByRole("button", { name: /Garden maintenance/ }).click();
  await expect(
    page.getByLabel("Description", { exact: true }).filter({ visible: true }),
  ).toHaveCount(0);
});
test("a draft can choose its number; the next continues from it", async ({
  page,
}) => {
  await login(page);
  await page.goto("/businesses/glen/documents/new?kind=quotation");
  await pickCustomer(page, "Mahlangu Property Group");
  await page.getByRole("button", { name: "Add custom line" }).click();
  await page.getByLabel("Line 1 name").fill("Consulting");
  await page.getByLabel("Unit price (R)").fill("500");
  const number = page
    .getByLabel("Quotation number", { exact: true })
    .filter({ visible: true });
  await expect(number).toHaveValue("GZ-QUO-0002");
  await number.fill("GZ-QUO-0015");
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("GZ-QUO-0015");
  await page.getByRole("button", { name: "Close dialog" }).click();
  await page
    .getByRole("button", { name: "Issue quotation", exact: true })
    .click();
  await page.getByRole("button", { name: "Confirm & issue" }).click();
  await expect(
    page.getByRole("heading", { name: "GZ-QUO-0015", exact: true }),
  ).toBeVisible();

  // The next one continues from it; an issued number can't be reused.
  await page.goto("/businesses/glen/documents/new?kind=quotation");
  await pickCustomer(page, "Mahlangu Property Group");
  await page.getByRole("button", { name: "Add custom line" }).click();
  await page.getByLabel("Line 1 name").fill("More consulting");
  await page.getByLabel("Unit price (R)").fill("100");
  await expect(number).toHaveValue("GZ-QUO-0016");
  // A number already used: a dialog says so and puts the next one back.
  await number.fill("GZ-QUO-0015");
  await number.blur();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText(
    "GZ-QUO-0015 is already used by another quotation of Glen Zamba Construction. Use GZ-QUO-0016, the next number.",
  );
  await dialog.getByRole("button", { name: "OK", exact: true }).click();
  await expect(number).toHaveValue("GZ-QUO-0016");
  // Also when saving straight away.
  await number.fill("GZ-QUO-0015");
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(dialog).toContainText("GZ-QUO-0015 is already used");
  await dialog.getByRole("button", { name: "OK", exact: true }).click();
  await expect(number).toHaveValue("GZ-QUO-0016");
  await page
    .getByRole("button", { name: "Issue quotation", exact: true })
    .click();
  await page.getByRole("button", { name: "Confirm & issue" }).click();
  await expect(
    page.getByRole("heading", { name: "GZ-QUO-0016", exact: true }),
  ).toBeVisible();
});
test("business settings: the section list follows the scroll and jumps to a section", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page);
  await page.goto("/businesses/glen/settings");
  const nav = page.getByRole("navigation", { name: "Sections" });
  const item = (name: string) => nav.getByRole("button", { name });
  await expect(item("Business identity")).toHaveAttribute(
    "aria-current",
    "location",
  );
  await item("Document preferences").click();
  await expect(item("Document preferences")).toHaveAttribute(
    "aria-current",
    "location",
  );
  await expect(
    page.getByRole("heading", { name: "Document preferences", level: 2 }),
  ).toBeInViewport();
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(item("Business identity")).toHaveAttribute(
    "aria-current",
    "location",
  );
  await page
    .getByRole("heading", { name: "Banking details", level: 2 })
    .evaluate((h) => h.scrollIntoView({ block: "start" }));
  await expect(item("Banking details")).toHaveAttribute(
    "aria-current",
    "location",
  );
});
test("admins delete documents and businesses", async ({ page }) => {
  await login(page);
  // From the list.
  await page.goto("/businesses/glen");
  await page.getByRole("button", { name: "Delete GZ-INV-0003" }).click();
  const confirmDoc = page.getByRole("dialog");
  await expect(confirmDoc).toContainText(
    "with its payments, emails and reminders",
  );
  const deleteInvoice = confirmDoc.getByRole("button", {
    name: "Delete invoice",
  });
  await expect(deleteInvoice).toBeDisabled();
  await confirmDoc.getByRole("textbox").fill("GZ-INV-0001");
  await expect(deleteInvoice).toBeDisabled();
  await confirmDoc.getByRole("textbox").fill("GZ-INV-0003");
  await deleteInvoice.click();
  await expect(page.getByText("Invoice deleted.")).toBeVisible();
  await expect(page.locator("tbody:visible")).not.toContainText("GZ-INV-0003");
  // From the document itself.
  await page.goto("/documents/glen-doc-3");
  await page.getByRole("button", { name: "Delete GZ-QUO-0001" }).click();
  await page.getByRole("dialog").getByRole("textbox").fill("GZ-QUO-0001");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Delete quotation" })
    .click();
  await expect(page.getByText("Quotation deleted.")).toBeVisible();
  await expect(page).toHaveURL(/\/businesses\/glen$/);
  // A draft has no number yet, so it asks for DELETE.
  await page
    .getByRole("button", { name: "Delete Unnumbered draft" })
    .first()
    .click();
  const confirmDraft = page.getByRole("dialog");
  await expect(confirmDraft).toContainText("Type “DELETE” to confirm");
  await confirmDraft.getByRole("textbox").fill("delete");
  await confirmDraft.getByRole("button", { name: "Delete invoice" }).click();
  await expect(page.getByText("Invoice deleted.")).toBeVisible();
  let saved = await storage(page);
  const ids = saved.documents.map((d: { id: string }) => d.id);
  expect(ids).not.toContain("glen-doc-2");
  expect(ids).not.toContain("glen-doc-3");
  expect(ids).not.toContain("glen-doc-1");
  expect(ids).toContain("glen-doc-0");

  // A business needs its name typed first.
  await page.goto("/businesses");
  await page.getByRole("button", { name: "Delete Moya Event Styling" }).click();
  const dialog = page.getByRole("dialog");
  const confirm = dialog.getByRole("button", { name: "Delete business" });
  await expect(confirm).toBeDisabled();
  await dialog.getByRole("textbox").fill("Moya");
  await expect(confirm).toBeDisabled();
  await dialog.getByRole("textbox").fill("Moya Event Styling");
  await confirm.click();
  await expect(page.getByText("Business deleted.")).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Moya Event Styling" }),
  ).toHaveCount(0);
  saved = await storage(page);
  expect(saved.businesses.some((b: { id: string }) => b.id === "moya")).toBe(
    false,
  );
  expect(
    saved.customers.some(
      (c: { businessId: string }) => c.businessId === "moya",
    ),
  ).toBe(false);
});
test("a business can be added and saved without a contact email or address", async ({
  page,
}) => {
  await login(page);
  await page.getByRole("button", { name: "Add business", exact: true }).click();
  await page.getByLabel("Trading / company name").fill("No Contact Trading");
  for (let step = 0; step < 3; step++)
    await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page
    .getByRole("button", { name: "Save business", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "No Contact Trading" }),
  ).toBeVisible();
  // Clearing them on an existing business saves too.
  await page.goto("/businesses/glen/settings");
  await page.getByLabel("Contact email").fill("");
  await page.getByLabel("Business address", { exact: true }).fill("");
  await page
    .getByRole("button", { name: "Save business", exact: true })
    .click();
  await expect(page.getByText("Business profile saved.")).toBeVisible();
});

test("document colours: hex only, pasting, grey defaults and logo colours", async ({
  page,
}) => {
  await login(page);
  await page.goto("/businesses/glen/settings");
  await page.locator(".template-option", { hasText: "Classic" }).click();
  // Classic uses one colour.
  await expect(page.getByLabel("Primary colour")).toBeVisible();
  await expect(page.getByLabel("Secondary colour")).toHaveCount(0);
  await page.locator(".template-option", { hasText: "Executive" }).click();
  const primary = page.getByLabel("Primary colour");
  const secondary = page.getByLabel("Secondary colour");
  // Typing keeps one # and hex digits only.
  await primary.fill("##1a2b3c");
  await expect(primary).toHaveValue("#1A2B3C");
  // Pasting a code without # (or inside other text) adds it.
  for (const pasted of ["0b2a3b", "color: #0b2a3b;"]) {
    await secondary.fill("");
    await secondary.evaluate((input, text) => {
      const data = new DataTransfer();
      data.setData("text/plain", text);
      input.dispatchEvent(
        new ClipboardEvent("paste", { clipboardData: data, bubbles: true }),
      );
    }, pasted);
    await expect(secondary).toHaveValue("#0B2A3B");
  }
  // The swatch opens a hex-only picker.
  await page.getByRole("button", { name: "Pick a colour" }).first().click();
  const picker = page.getByRole("dialog", { name: "Pick a colour" });
  await expect(picker.getByRole("slider", { name: "Hue" })).toBeVisible();
  await picker.getByRole("button", { name: "#1F3A5F" }).click();
  await expect(primary).toHaveValue("#1F3A5F");
  await page.keyboard.press("Escape");
  await expect(picker).toHaveCount(0);

  await page.getByRole("button", { name: "Use default greys" }).click();
  await expect(primary).toHaveValue("#2E3A46");
  await expect(secondary).toHaveValue("#6B7785");
  await expect(
    page.getByRole("button", { name: "Use default greys" }),
  ).toHaveCount(0);

  // Colours read from the business's logo, toned down.
  await page.getByRole("button", { name: "Match logo colours" }).click();
  await expect(primary).not.toHaveValue("#2E3A46");
  await expect(primary).toHaveValue(/^#[0-9A-F]{6}$/);
  await page
    .getByRole("button", { name: "Save business", exact: true })
    .click();
  await expect(page.getByText("Business profile saved.")).toBeVisible();
  const saved = await storage(page);
  const glen = saved.businesses.find((b: { id: string }) => b.id === "glen");
  expect(glen.accent).toBe(await primary.inputValue());
  expect(glen.secondaryAccent).toBe(await secondary.inputValue());
});

test("new businesses start with the grey document colours", async ({
  page,
}) => {
  await login(page);
  await page.getByRole("button", { name: "Add business", exact: true }).click();
  await page.getByLabel("Trading / company name").fill("Grey Default Co");
  for (let step = 0; step < 3; step++)
    await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.locator(".template-option", { hasText: "Modern" }).click();
  await expect(page.getByLabel("Primary colour")).toHaveValue("#2E3A46");
  await expect(page.getByLabel("Secondary colour")).toHaveValue("#6B7785");
});

test("the Wave template: waves, a colour table with the totals, payment details and a signature", async ({
  page,
}) => {
  await login(page);
  await page.goto("/businesses/glen/settings");
  await page.locator(".template-option", { hasText: "Wave" }).click();
  await expect(page.getByRole("radio", { name: /Wave/ })).toBeChecked();
  // Two colours and the signature, like Executive.
  await expect(page.getByLabel("Secondary colour")).toBeVisible();
  await page.getByLabel("Signatory name").fill("T. Example");
  await page.getByLabel("Signatory title").fill("Director");
  await page
    .getByRole("button", { name: "Save business", exact: true })
    .click();
  await expect(page.getByText("Business profile saved.")).toBeVisible();
  const saved = await storage(page);
  expect(
    saved.businesses.find((b: { id: string }) => b.id === "glen").template,
  ).toBe("wave");

  await page.goto("/documents/glen-doc-1");
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  const paper = page.getByRole("dialog").locator(".wave-paper");
  await expect(paper.locator(".wave-band")).toHaveCount(2);
  await expect(paper).toContainText("ISSUED TO:");
  await expect(paper).toContainText("Eastwood Community Centre");
  await expect(paper.locator(".wave-title")).toHaveText("INVOICE");
  await expect(paper).toContainText(/DUE DATE:/);
  // The business's contact details, which the design leaves out.
  await expect(paper.locator(".wave-brand")).toContainText(
    "hello@glen.example",
  );
  await expect(paper.locator(".wave-table tbody tr").first()).toContainText(
    "01.",
  );
  await expect(paper.locator(".wave-grand")).toContainText("GRAND TOTAL");
  await expect(paper).toContainText("Payment Information");
  // The signature, underlined, with the title; no printed name or THANK YOU.
  await expect(paper.locator(".wave-sign")).toHaveText("T. Example");
  await expect(paper.locator(".wave-signature")).toHaveText(
    "T. ExampleDirector",
  );
  await expect(paper).not.toContainText("THANK YOU");
  await page.keyboard.press("Escape");

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download PDF" }).click();
  const file = "test-results/wave-invoice.pdf";
  await (await download).saveAs(file);
  expect((await fs.readFile(file)).subarray(0, 5).toString()).toBe("%PDF-");

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  await expect(paper).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});
