import test from "node:test";
import assert from "node:assert/strict";
import { createFixtures } from "../src/data/fixtures";
import {
  blankDocument,
  calculate,
  clone,
  convertQuotation,
  dateLabel,
  endDateFor,
  money,
  nextNumber,
  numberTaken,
  saveDocument,
  emailedLock,
  scoped,
  validateDocument,
} from "../src/domain/documents";
import {
  loadDatabase,
  parseDatabase,
  persistDatabase,
  removeBusiness,
  removeDocument,
  removeRecord,
  setAccess,
  setRole,
  setSuper,
  STORAGE_KEY,
  upsertBusiness,
  upsertRecord,
} from "../src/data/repository";
import { validateBusiness } from "../src/domain/businesses";
import {
  DEFAULT_COLOURS,
  hexFromPaste,
  hexText,
  logoPalette,
  toHex,
} from "../src/domain/colors";
import {
  modernAmounts,
  modernHeading,
  splitDescription,
  tint,
} from "../src/pdf/layout";
import {
  businessToRow,
  customerToRow,
  documentToRow,
  itemToRow,
  linkConversions,
  rowToBusiness,
  rowToDocument,
  rowToEmployee,
  rowsToDatabase,
} from "../src/data/rows";
import { DESIGN_DEFAULTS, templateOf } from "../src/domain/templates";
import {
  amounts,
  cancelInvoice,
  deletePayment,
  dueDateOf,
  invoiceStatus,
  recordPayment,
  restoreInvoice,
  setDueDate,
  checkSend,
  checkMailSettings,
  cancelReminder,
  scheduleReminder,
  updateReminder,
  setReminderPaused,
  nextInSeries,
  REPEAT_CHOICES,
  applyVersion,
  currentInvoice,
  markVersionSent,
  planVersion,
  shownNumber,
} from "../src/domain/receivables";
import {
  sendTimeOn,
  saDateOf,
} from "../supabase/functions/_shared/working-days";
import {
  defaultMessage,
  defaultSubject,
  defaultReminderMessage,
  emailBody,
  parseRecipients,
  paymentsKey,
  pdfName,
  validateSendRequest,
  withNumber,
} from "../supabase/functions/_shared/invoice-email";
import { merge } from "../src/data/store";
import {
  databaseMessage,
  signInMessage,
  storageMessage,
  OFFLINE,
} from "../src/data/errors";
import type { BusinessDocument, EmailLog, LineItem } from "../src/domain/types";
const item = (price: number, quantity = 1): LineItem => ({
  id: "line",
  name: "Service",
  description: "",
  unit: "Hour",
  price,
  quantity,
});
test("round each line to cents, sum cents, then round VAT once", () => {
  assert.deepEqual(calculate([item(0.335), item(0.335)], 15), {
    subtotal: 0.68,
    tax: 0.1,
    total: 0.78,
  });
  assert.deepEqual(calculate([item(199.99, 3), item(850, 2)], 15), {
    subtotal: 2299.97,
    tax: 345,
    total: 2644.97,
  });
  assert.deepEqual(calculate([item(1.005)], 0), {
    subtotal: 1.01,
    tax: 0,
    total: 1.01,
  });
});
test("stable fixtures, valid storage, separate business contexts and no accidental shared identities", () => {
  const db = createFixtures();
  assert.deepEqual(db, createFixtures());
  assert.deepEqual(parseDatabase(JSON.stringify(db)), db);
  assert.equal(scoped(db.customers, "glen").length, 2);
  assert.ok(scoped(db.items, "green").every((i) => i.businessId === "green"));
  const doc = blankDocument(db.businesses[0], "invoice", db.customers[2]);
  doc.lines = [item(100)];
  assert.throws(() => saveDocument(db, doc), /belonging/);
});
test("numbering is per business and per type; duplicate display numbers are safe", () => {
  let db = createFixtures();
  db.businesses[1].invoicePrefix = "GZ-INV";
  for (const business of db.businesses.slice(0, 2)) {
    const invoice = blankDocument(
      business,
      "invoice",
      db.customers.find((c) => c.businessId === business.id),
    );
    invoice.lines = [item(100)];
    db = saveDocument(db, invoice, true);
    assert.equal(
      db.documents.find((d) => d.id === invoice.id)?.number,
      "GZ-INV-0004",
    );
    const quote = blankDocument(
      business,
      "quotation",
      db.customers.find((c) => c.businessId === business.id),
    );
    quote.lines = [item(100)];
    db = saveDocument(db, quote, true);
    assert.ok(
      db.documents.find((d) => d.id === quote.id)?.number.endsWith("-0002"),
    );
  }
  assert.equal(
    new Set(db.documents.map((d) => d.id)).size,
    db.documents.length,
  );
});
test("issuing snapshots all identities and prices; later profile, customer and item edits cannot rewrite them", () => {
  let db = createFixtures();
  const draft = clone(db.documents.find((d) => d.status === "draft")!);
  db = saveDocument(db, draft, true);
  const issued = clone(db.documents.find((d) => d.id === draft.id)!);
  db = upsertBusiness(db, {
    ...db.businesses[0],
    name: "Changed business",
    logo: "",
    bank: "New bank",
    accent: "#112233",
  });
  db = upsertRecord(db, "customers", {
    ...db.customers[0],
    name: "Changed customer",
  });
  db = upsertRecord(db, "items", { ...db.items[0], price: 1 });
  assert.deepEqual(
    db.documents.find((d) => d.id === issued.id),
    issued,
  );
  // An edit keeps the business and customer details it was issued with.
  const edited = saveDocument(db, {
    ...issued,
    notes: "edited",
  }).documents.find((d) => d.id === issued.id)!;
  assert.deepEqual(edited.snapshot, issued.snapshot);
  assert.equal(edited.number, issued.number);
});
/** A draft revision as older versions of the app made them (still loads). */
const legacyRevision = (original: BusinessDocument): BusinessDocument => ({
  ...clone(original),
  id: crypto.randomUUID(),
  number: "",
  status: "draft",
  revisionOfId: original.id,
  requestedNumber: undefined,
  sourceQuotationId: undefined,
  sourceQuotationNumber: undefined,
  linkedInvoiceId: undefined,
});
test("issued documents are edited in place and go out as suffixed versions", () => {
  let db = createFixtures();
  for (const kind of ["invoice", "quotation"] as const) {
    const original = clone(
      db.documents.find((d) => d.kind === kind && d.status === "issued")!,
    );
    const next = nextNumber(db.documents, db.businesses[0], kind);
    const count = db.documents.length;
    // Saving without a change counts nothing.
    db = saveDocument(db, original, true);
    assert.equal(db.documents.find((d) => d.id === original.id)!.edits, 0);
    db = saveDocument(db, { ...original, lines: [item(50, 2)], number: "X" });
    let doc = db.documents.find((d) => d.id === original.id)!;
    assert.equal(db.documents.length, count, "still one document");
    assert.equal(doc.number, original.number);
    assert.equal(doc.status, "issued");
    assert.equal(doc.edits, 1);
    assert.equal(doc.totals.subtotal, 100);
    assert.deepEqual(doc.snapshot.issuer, original.snapshot.issuer);
    assert.equal(nextNumber(db.documents, db.businesses[0], kind), next);
    // The edit gets its number straight away.
    let plan = planVersion(db, doc);
    assert.deepEqual(
      [plan.action, "number" in plan && plan.number],
      ["add", `${original.number}-1`],
    );
    assert.equal(currentInvoice(db, doc).number, `${original.number}-1`);
    assert.equal(currentInvoice(db, doc).originalNumber, original.number);
    assert.equal(currentInvoice(db, doc).statement, undefined);
    assert.equal(shownNumber(db, doc), `${original.number}-1`);
    db = applyVersion(db, doc, plan);
    // Edited again before it's given out: still -1.
    db = saveDocument(db, { ...doc, notes: "Second change" });
    doc = db.documents.find((d) => d.id === original.id)!;
    plan = planVersion(db, doc);
    assert.deepEqual(
      [plan.action, "number" in plan && plan.number],
      ["update", `${original.number}-1`],
    );
    db = applyVersion(db, doc, plan);
    // Downloaded or emailed: the next edit is -2.
    db = markVersionSent(db, doc, "2026-12-08T08:00:00.000Z");
    assert.equal(shownNumber(db, doc), `${original.number}-1`);
    db = saveDocument(db, { ...doc, notes: "Third change" });
    doc = db.documents.find((d) => d.id === original.id)!;
    assert.equal(shownNumber(db, doc), `${original.number}-2`);
    plan = planVersion(db, doc);
    assert.deepEqual(
      [plan.action, "number" in plan && plan.number],
      ["add", `${original.number}-2`],
    );
    db = applyVersion(db, doc, plan);
    // A version's number can't be chosen for a new document.
    assert.match(
      numberTaken(
        db.documents,
        {
          id: "new",
          businessId: doc.businessId,
          kind,
          number: `${original.number}-2`,
        },
        db.versions,
      ),
      /already used/,
    );
    assert.equal(
      parseDatabase(JSON.stringify(db)).documents.find((d) => d.id === doc.id)!
        .edits,
      3,
    );
  }
});
test("edits of issued invoices respect payments, cancelling and revisions", () => {
  let db = createFixtures();
  const inv = db.documents.find(
    (d) =>
      d.businessId === "glen" && d.kind === "invoice" && d.status === "issued",
  )!;
  db.businesses = db.businesses.map((b) =>
    b.id === inv.businessId ? { ...b, isSuper: true } : b,
  );
  db = recordPayment(db, {
    id: "p1",
    documentId: inv.id,
    amount: 100,
    paidOn: "2026-11-10",
    method: "eft",
    reference: "",
  });
  assert.throws(
    () => saveDocument(db, { ...inv, lines: [item(50)] }),
    /less than the .* already paid/,
  );
  db = saveDocument(db, { ...inv, notes: "Paid in part" });
  const edited = db.documents.find((d) => d.id === inv.id)!;
  const current = currentInvoice(db, edited);
  assert.equal(current.number, `${inv.number}-1`);
  assert.equal(current.statement!.paid, 100);
  db = { ...db, payments: [] };
  db = cancelInvoice(db, inv.id, "Wrong customer");
  assert.throws(() => saveDocument(db, { ...edited, notes: "x" }), /cancelled/);
});
/** A successful email of a document (tests change the status). */
const emailTo = (doc: BusinessDocument): EmailLog => ({
  id: `e-${doc.id}`,
  documentId: doc.id,
  businessId: doc.businessId,
  kind: "invoice",
  recipients: ["a@b.co"],
  cc: [],
  subject: "Sent",
  status: "sent",
  error: "",
  invoiceNumber: doc.number,
  sentCopy: "",
  sentCopyError: "",
  createdAt: "2026-11-10T08:00:00Z",
});
test("quotations are Issued until emailed, then Emailed", () => {
  const db = createFixtures();
  const quote = db.documents.find(
    (d) => d.kind === "quotation" && d.status === "issued",
  )!;
  assert.equal(invoiceStatus(db, quote), "issued");
  assert.equal(
    invoiceStatus({ ...db, emails: [emailTo(quote)] }, quote),
    "emailed",
  );
  assert.equal(
    invoiceStatus(db, { ...quote, emailedAt: "2026-11-10T08:00:00Z" }),
    "emailed",
  );
});
test("super business invoices can't be edited once emailed", () => {
  let db = createFixtures();
  const inv = db.documents.find(
    (d) =>
      d.businessId === "glen" && d.kind === "invoice" && d.status === "issued",
  )!;
  const email = (status: EmailLog["status"]): EmailLog => ({
    id: `e-${status}`,
    documentId: inv.id,
    businessId: inv.businessId,
    kind: "invoice",
    recipients: ["a@b.co"],
    cc: [],
    subject: "Invoice",
    status,
    error: "",
    invoiceNumber: inv.number,
    sentCopy: "",
    sentCopyError: "",
    createdAt: "2026-11-10T08:00:00Z",
  });
  db = { ...db, emails: [email("sent")] };
  // Not a super business: still editable.
  assert.equal(emailedLock(db, inv), false);
  db = saveDocument(db, { ...inv, notes: "Normal business edit" });
  db.businesses = db.businesses.map((b) =>
    b.id === inv.businessId ? { ...b, isSuper: true } : b,
  );
  const stored = db.documents.find((d) => d.id === inv.id)!;
  assert.equal(emailedLock(db, stored), true);
  assert.throws(
    () => saveDocument(db, { ...stored, notes: "More work" }),
    /already emailed/,
  );
  // Saving without changes is harmless.
  saveDocument(db, stored);
  // A failed email doesn't lock it; the server's mark does; quotations never lock.
  assert.equal(
    emailedLock({ ...db, emails: [email("failed")] }, stored),
    false,
  );
  assert.equal(
    emailedLock({ ...db, emails: [] }, { ...stored, emailedAt: "2026-11-10" }),
    true,
  );
  assert.equal(
    emailedLock(db, { ...stored, kind: "quotation", emailedAt: "2026-11-10" }),
    false,
  );
});
test("quoted identities survive conversion and issue; duplicate conversion opens the same invoice", () => {
  const db = createFixtures();
  const quote = clone(
    db.documents.find((d) => d.kind === "quotation" && d.status === "issued")!,
  );
  db.businesses[0].name = "New name";
  db.businesses[0].bank = "Different bank";
  db.customers.find((c) => c.id === quote.customerId)!.name =
    "New customer name";
  const first = convertQuotation(db, quote.id);
  const invoice = first.db.documents.find((d) => d.id === first.invoiceId)!;
  assert.equal(invoice.kind, "invoice");
  assert.equal(invoice.status, "draft");
  assert.equal(invoice.sourceQuotationId, quote.id);
  assert.deepEqual(invoice.snapshot, quote.snapshot);
  assert.deepEqual(invoice.lines, quote.lines);
  assert.equal(invoice.taxRate, quote.taxRate);
  assert.notEqual(invoice.number, quote.number);
  assert.doesNotMatch(invoice.terms, /valid/i);
  const again = convertQuotation(first.db, quote.id);
  assert.equal(again.invoiceId, first.invoiceId);
  assert.equal(again.db.documents.length, first.db.documents.length);
  const issuedDb = saveDocument(first.db, invoice, true);
  assert.deepEqual(
    issuedDb.documents.find((d) => d.id === invoice.id)!.snapshot,
    quote.snapshot,
  );
  assert.deepEqual(
    {
      ...first.db.documents.find((d) => d.id === quote.id),
      linkedInvoiceId: undefined,
    },
    { ...quote, linkedInvoiceId: undefined },
  );
});
test("archives preserve history and block new or edited work until restored", () => {
  let db = createFixtures();
  const draft = db.documents.find((d) => d.status === "draft")!;
  const count = db.documents.length;
  db = upsertBusiness(db, { ...db.businesses[0], archived: true });
  assert.equal(db.documents.length, count);
  assert.throws(() => saveDocument(db, draft), /Restore/);
  assert.throws(() => convertQuotation(db, "glen-doc-3"), /Restore/);
  assert.throws(() => upsertRecord(db, "items", db.items[0]), /Restore/);
  db = upsertBusiness(db, { ...db.businesses[0], archived: false });
  assert.doesNotThrow(() => saveDocument(db, draft));
});
test("customers and items can be deleted; customers used by documents are kept", () => {
  const db = createFixtures();
  const item = db.items.find((i) => i.businessId === "glen")!;
  const usedLine = db.documents.find((d) =>
    d.lines.some((l) => l.referenceId === item.id),
  )!;
  const withoutItem = removeRecord(db, "items", item.id);
  assert.equal(withoutItem.items.length, db.items.length - 1);
  // Lines copy item details, so documents are unchanged and still load.
  assert.deepEqual(withoutItem.documents, db.documents);
  assert.ok(usedLine);
  assert.doesNotThrow(() => parseDatabase(JSON.stringify(withoutItem)));
  // A customer with documents (draft or issued) cannot be deleted.
  const used = db.customers.find((c) =>
    db.documents.some((d) => d.customerId === c.id),
  )!;
  assert.throws(
    () => removeRecord(db, "customers", used.id),
    /can’t be deleted because .* invoices or quotations use this customer/,
  );
  const unused = { ...used, id: "unused-customer", name: "Unused" };
  const added = upsertRecord(db, "customers", unused);
  const withoutCustomer = removeRecord(added, "customers", unused.id);
  assert.deepEqual(withoutCustomer.customers, db.customers);
  assert.throws(() => removeRecord(db, "items", "missing"), /no longer exists/);
  const archived = upsertBusiness(db, { ...db.businesses[0], archived: true });
  assert.throws(() => removeRecord(archived, "items", item.id), /Restore/);
});
test("items saved before archiving was removed still load", () => {
  const db = createFixtures();
  const legacy = JSON.parse(JSON.stringify(db));
  legacy.items[0].archived = true;
  const loaded = parseDatabase(JSON.stringify(legacy));
  assert.deepEqual(loaded.items, db.items);
});
test("document templates: defaults for older records, validation and snapshots", () => {
  const db = createFixtures();
  const legacy = JSON.parse(JSON.stringify(db));
  for (const b of legacy.businesses)
    for (const key of Object.keys(DESIGN_DEFAULTS)) delete b[key];
  for (const d of legacy.documents)
    for (const key of Object.keys(DESIGN_DEFAULTS))
      delete d.snapshot.issuer[key];
  const loaded = parseDatabase(JSON.stringify(legacy));
  assert.equal(loaded.businesses[0].template, "classic");
  assert.equal(loaded.businesses[0].secondaryAccent, DEFAULT_COLOURS.secondary);
  assert.equal(
    loaded.businesses[0].closingMessage,
    "Thank you for your service!",
  );
  assert.equal(loaded.documents[0].snapshot.issuer.template, "classic");
  // Supabase rows and snapshots saved before the templates migration.
  const row = businessToRow(db.businesses[0]) as Record<string, unknown>;
  for (const key of [
    "template",
    "secondary_accent",
    "signatory_name",
    "signatory_title",
    "closing_message",
    "website",
  ])
    delete row[key];
  assert.deepEqual(rowToBusiness(row as never), {
    ...db.businesses[0],
    ...DESIGN_DEFAULTS,
  });
  const docRow = documentToRow(db.documents[0]);
  const issuer = docRow.snapshot.issuer as Partial<
    typeof docRow.snapshot.issuer
  >;
  delete issuer.template;
  delete issuer.secondaryAccent;
  assert.equal(rowToDocument(docRow).snapshot.issuer.template, "classic");
  assert.equal(templateOf({ template: "unknown" as never }), "classic");

  const executive = {
    ...db.businesses[0],
    template: "executive" as const,
    signatoryName: "T. Example",
  };
  assert.deepEqual(validateBusiness(executive), []);
  assert.deepEqual(
    validateBusiness({
      ...executive,
      template: "fancy" as never,
      secondaryAccent: "gold",
      closingMessage: "x".repeat(81),
      signatoryTitle: "y".repeat(61),
      website: "w".repeat(101),
    }),
    [
      "Choose a document template.",
      "Choose a valid second document colour.",
      "Keep the closing message to 80 characters or fewer.",
      "Signatory title: use 60 characters or fewer.",
      "Website: use 100 characters or fewer.",
    ],
  );
  assert.deepEqual(
    validateBusiness({
      ...db.businesses[0],
      template: "modern",
      website: "www.example.co.za",
    }),
    [],
  );
  assert.equal(loaded.businesses[0].website, "");
  assert.equal(templateOf({ template: "modern" }), "modern");
  // Issuing copies the template; changing the business later doesn't alter it.
  let next = upsertBusiness(db, executive);
  const draft = next.documents.find(
    (d) => d.status === "draft" && d.businessId === executive.id,
  )!;
  next = saveDocument(next, draft, true);
  next = upsertBusiness(next, { ...executive, template: "classic" });
  assert.equal(
    next.documents.find((d) => d.id === draft.id)!.snapshot.issuer.template,
    "executive",
  );
});
test("hiding item prices is saved, defaults to shown and carries into revisions and conversions", () => {
  let db = createFixtures();
  // Records saved before the option existed show prices.
  const legacy = JSON.parse(JSON.stringify(db));
  for (const d of legacy.documents) delete d.showItemPrices;
  assert.ok(
    parseDatabase(JSON.stringify(legacy)).documents.every(
      (d) => d.showItemPrices,
    ),
  );
  const row = documentToRow(db.documents[0]) as Record<string, unknown>;
  delete row.show_item_prices;
  assert.equal(rowToDocument(row as never).showItemPrices, true);

  const quote = db.documents.find(
    (d) => d.kind === "quotation" && d.status === "draft",
  )!;
  const before = calculate(quote.lines, quote.taxRate, quote.discountAmount);
  db = saveDocument(db, { ...quote, showItemPrices: false }, true);
  const issued = db.documents.find((d) => d.id === quote.id)!;
  assert.equal(issued.showItemPrices, false);
  assert.deepEqual(issued.totals, before);
  assert.equal(documentToRow(issued).show_item_prices, false);
  const { db: converted, invoiceId } = convertQuotation(db, quote.id);
  assert.equal(
    converted.documents.find((d) => d.id === invoiceId)!.showItemPrices,
    false,
  );
});
test("roles, super businesses and access", () => {
  let db = createFixtures();
  assert.deepEqual(
    db.employees.map((e) => e.role),
    ["admin", "staff"],
  );
  // Older browser data gets the demo users and no access rows.
  const legacy = JSON.parse(JSON.stringify(db));
  delete legacy.employees;
  delete legacy.access;
  for (const b of legacy.businesses) delete b.isSuper;
  const loaded = parseDatabase(JSON.stringify(legacy));
  assert.equal(loaded.employees.length, 2);
  assert.deepEqual(loaded.access, []);
  assert.equal(loaded.businesses[0].isSuper, false);

  db = setSuper(db, "glen", true);
  assert.equal(db.businesses.find((b) => b.id === "glen")!.isSuper, true);
  assert.equal(businessToRow(db.businesses[0]).is_super, true);
  // Profile edits keep the flag; it only changes through setSuper.
  db = upsertBusiness(db, { ...db.businesses[0], phone: "+27 00 000 0999" });
  assert.equal(db.businesses[0].isSuper, true);

  db = setAccess(db, "glen", "demo-staff", true);
  db = setAccess(db, "glen", "demo-staff", true);
  assert.deepEqual(db.access, [{ businessId: "glen", userId: "demo-staff" }]);
  assert.doesNotThrow(() => parseDatabase(JSON.stringify(db)));
  db = setAccess(db, "glen", "demo-staff", false);
  assert.deepEqual(db.access, []);
  assert.throws(
    () => setAccess(db, "glen", "nobody", true),
    /no longer exists/,
  );

  assert.throws(
    () => setRole(db, "demo-employee", "staff"),
    /Keep at least one admin/,
  );
  db = setRole(db, "demo-staff", "admin");
  db = setRole(db, "demo-employee", "staff");
  assert.deepEqual(
    db.employees.map((e) => e.role),
    ["staff", "admin"],
  );
  // Supabase rows saved before the roles update count as Staff.
  assert.equal(
    rowToEmployee({ user_id: "u1", full_name: "Old row" }).role,
    "staff",
  );
});
test("payments, due dates, cancelling and superseded invoices", () => {
  let db = createFixtures();
  const draft = db.documents.find(
    (d) =>
      d.businessId === "glen" && d.kind === "invoice" && d.status === "draft",
  )!;
  db = saveDocument(
    db,
    { ...draft, date: "2026-11-01", endDate: "2026-12-01" },
    true,
  );
  const inv = db.documents.find((d) => d.id === draft.id)!;
  const total = inv.totals.total;
  const pay = (amount: number, id = crypto.randomUUID()) => ({
    id,
    documentId: inv.id,
    amount,
    paidOn: "2026-11-10",
    method: "eft" as const,
    reference: "",
  });

  // Ordinary businesses: no payments, status stays "issued".
  assert.equal(invoiceStatus(db, inv, "2026-11-15"), "issued");
  assert.throws(() => recordPayment(db, pay(10)), /super businesses/);

  db = setSuper(db, "glen", true);
  // Not emailed yet: "issued", even past the due date.
  assert.equal(invoiceStatus(db, inv, "2026-11-15"), "issued");
  assert.equal(invoiceStatus(db, inv, "2026-12-02"), "issued");
  // A payment before it was emailed still shows.
  assert.equal(
    invoiceStatus(recordPayment(db, pay(100)), inv, "2026-12-02"),
    "partial",
  );
  // Emailed: unpaid, then overdue after the due date.
  db = { ...db, emails: [{ ...emailTo(inv), status: "sent" }] };
  assert.equal(invoiceStatus(db, inv, "2026-11-15"), "unpaid");
  assert.equal(invoiceStatus(db, inv, "2026-12-02"), "overdue");
  // A failed email doesn't count.
  assert.equal(
    invoiceStatus(
      { ...db, emails: [{ ...emailTo(inv), status: "failed" }] },
      inv,
      "2026-11-15",
    ),
    "issued",
  );

  db = recordPayment(db, pay(100, "p1"));
  assert.equal(invoiceStatus(db, inv, "2026-11-15"), "partial");
  assert.deepEqual(amounts(db, inv), {
    paid: 100,
    balance: (Math.round(total * 100) - 10000) / 100,
  });
  assert.throws(() => recordPayment(db, pay(total)), /more than the balance/);
  assert.throws(() => recordPayment(db, pay(0)), /greater than zero/);
  assert.throws(() => recordPayment(db, pay(1.234)), /two decimal places/);
  assert.throws(
    () => recordPayment(db, { ...pay(1), paidOn: "2999-01-01" }),
    /future/,
  );
  // Can't cancel (or make an old-style revision) while payments exist.
  assert.throws(() => cancelInvoice(db, inv.id, ""), /payments recorded/);
  assert.throws(
    () => saveDocument(db, legacyRevision(inv)),
    /payments recorded/,
  );
  db = recordPayment(db, pay(amounts(db, inv).balance));
  assert.equal(invoiceStatus(db, inv, "2027-01-01"), "paid");
  assert.equal(amounts(db, inv).balance, 0);

  db = deletePayment(db, "p1");
  assert.equal(invoiceStatus(db, inv, "2026-11-15"), "partial");

  // Due date: changed separately; the invoice itself stays unchanged.
  db = setDueDate(db, inv.id, "2026-12-31");
  assert.equal(dueDateOf(db, inv), "2026-12-31");
  assert.equal(
    db.documents.find((d) => d.id === inv.id)!.endDate,
    "2026-12-01",
  );
  assert.throws(
    () => setDueDate(db, inv.id, "2026-10-01"),
    /before the invoice date/,
  );
  assert.doesNotThrow(() => parseDatabase(JSON.stringify(db)));

  // Cancel and restore an unpaid invoice.
  db = { ...db, payments: [] };
  db = cancelInvoice(db, inv.id, "Duplicate");
  assert.equal(invoiceStatus(db, inv), "cancelled");
  assert.throws(() => recordPayment(db, pay(1)), /Restore this invoice/);
  db = restoreInvoice(db, inv.id);
  assert.notEqual(invoiceStatus(db, inv), "cancelled");

  // Issuing an old-style revision supersedes the original (any business).
  const revision = legacyRevision(inv);
  db = saveDocument(db, revision);
  db = saveDocument(
    db,
    db.documents.find((d) => d.id === revision.id)!,
    true,
  );
  assert.equal(invoiceStatus(db, inv), "superseded");
  assert.throws(() => recordPayment(db, pay(1)), /replaced by a revision/);
  // Older data without payments loads.
  const legacy = JSON.parse(JSON.stringify(db));
  delete legacy.payments;
  delete legacy.tracking;
  assert.deepEqual(parseDatabase(JSON.stringify(legacy)).payments, []);
});
test("invoice emails: recipients, wording, escaping and send checks", () => {
  assert.deepEqual(parseRecipients(" a@x.co.za, b@y.com;A@x.co.za  c@z.org "), [
    "a@x.co.za",
    "b@y.com",
    "c@z.org",
  ]);
  const ok = {
    documentId: "d",
    to: ["a@x.co.za"],
    cc: [],
    subject: "Invoice",
    message: "Hi",
  };
  assert.deepEqual(validateSendRequest(ok), []);
  assert.deepEqual(validateSendRequest({ ...ok, to: [] }), [
    "Add at least one recipient.",
  ]);
  assert.match(
    validateSendRequest({ ...ok, cc: ["not-an-email"] }).join(),
    /not-an-email/,
  );
  assert.match(
    validateSendRequest({
      ...ok,
      to: Array.from({ length: 11 }, (_, i) => `p${i}@x.co.za`),
    }).join(),
    /at most 10/,
  );
  const message = defaultMessage({
    number: "INV-0001",
    customerName: "Phelang",
    contact: "",
    businessName: "Neno Kweli",
    total: 3000,
    balance: 1500,
  });
  assert.match(message, /Good day Phelang/);
  assert.match(message, /R\s?3\s?000,00, of which R\s?1\s?500,00 is still due/);
  const body = emailBody({
    message: "Hello <b>you</b>\n\nSecond & last",
    number: "INV-0001",
    businessName: "Neno Kweli",
    balance: 1500,
    dueDate: "2026-12-01",
  });
  assert.match(body.html, /Hello &lt;b&gt;you&lt;\/b&gt;/);
  assert.match(body.html, /Second &amp; last/);
  assert.match(body.text, /Balance due R\s?1\s?500,00 · Due 2026-12-01/);
  assert.equal(pdfName("INV/0001 a"), "Invoice-INV-0001-a.pdf");
  // Quotations: their own wording, the total instead of a balance.
  assert.equal(
    defaultSubject("QUO-0001", "Neno Kweli", "quotation"),
    "Quotation QUO-0001 from Neno Kweli",
  );
  assert.match(
    defaultMessage({
      number: "QUO-0001",
      customerName: "Phelang",
      contact: "",
      businessName: "Neno Kweli",
      total: 3000,
      balance: 3000,
      kind: "quotation",
    }),
    /attached quotation QUO-0001 for R\s?3\s?000,00\./,
  );
  const quoteBody = emailBody({
    message: "Hi",
    number: "QUO-0001",
    businessName: "Neno Kweli",
    balance: 3000,
    dueDate: "",
    kind: "quotation",
    total: 3000,
  });
  assert.match(quoteBody.text, /Quotation QUO-0001 · Total R\s?3\s?000,00/);
  assert.match(quoteBody.text, /The quotation is attached/);
  assert.doesNotMatch(quoteBody.text, /Balance due/);
  assert.equal(pdfName("QUO-0001", "quotation"), "Quotation-QUO-0001.pdf");

  // The app checks before calling the email service.
  let db = setSuper(createFixtures(), "glen", true);
  const inv = db.documents.find(
    (d) =>
      d.businessId === "glen" && d.kind === "invoice" && d.status === "issued",
  )!;
  const request = { ...ok, documentId: inv.id };
  assert.throws(() => checkSend(db, request), /Send invoices from/);
  db = upsertBusiness(db, {
    ...db.businesses.find((b) => b.id === "glen")!,
    emailFrom: "info@africonnectsolutions.co.za",
  });
  assert.equal(checkSend(db, request).id, inv.id);
  // Issued quotations are emailed too; drafts aren't.
  const quote = db.documents.find(
    (d) =>
      d.businessId === "glen" &&
      d.kind === "quotation" &&
      d.status === "issued",
  )!;
  assert.equal(checkSend(db, { ...ok, documentId: quote.id }).id, quote.id);
  const draft = db.documents.find(
    (d) => d.businessId === "glen" && d.status === "draft",
  );
  if (draft)
    assert.throws(
      () => checkSend(db, { ...ok, documentId: draft.id }),
      /super businesses/,
    );
  assert.throws(
    () => upsertBusiness(db, { ...db.businesses[0], emailFrom: "nope" }),
    /must be an email address/,
  );
  db = cancelInvoice(db, inv.id, "");
  assert.throws(() => checkSend(db, request), /cancelled/);
  assert.throws(
    () => checkSend(setSuper(db, "glen", false), request),
    /super businesses/,
  );
});
test("own-mailbox settings: super businesses only, password kept once saved", () => {
  let db = createFixtures();
  const settings = {
    businessId: "glen",
    host: "mail.africonnectsolutions.co.za",
    port: 465,
    username: "info@africonnectsolutions.co.za",
    password: "secret",
  };
  assert.throws(() => checkMailSettings(db, settings), /super businesses/);
  db = setSuper(db, "glen", true);
  assert.equal(checkMailSettings(db, settings).id, "glen");
  assert.throws(
    () => checkMailSettings(db, { ...settings, password: "" }),
    /Enter the mailbox password/,
  );
  assert.throws(
    () => checkMailSettings(db, { ...settings, port: 25 }),
    /Use port 465/,
  );
  assert.throws(
    () => checkMailSettings(db, { ...settings, host: "not a host" }),
    /outgoing mail server/,
  );
  assert.throws(
    () => checkMailSettings(db, { ...settings, username: "info" }),
    /full email address/,
  );
  // Once saved, an empty password means "keep it".
  db = {
    ...db,
    mailSettings: [
      {
        businessId: "glen",
        host: settings.host,
        port: 465,
        username: settings.username,
        updatedAt: "2026-11-14T08:00:00Z",
      },
    ],
  };
  assert.doesNotThrow(() =>
    checkMailSettings(db, { ...settings, password: "" }),
  );
  assert.doesNotThrow(() => parseDatabase(JSON.stringify(db)));
});
test("reminders: one per invoice; edit, pause, resume, cancel; settled by payment", () => {
  let db = setSuper(createFixtures(), "glen", true);
  const inv = db.documents.find(
    (d) =>
      d.businessId === "glen" && d.kind === "invoice" && d.status === "issued",
  )!;
  const input = (id: string, sendAt = sendTimeOn("2099-11-20")) => ({
    id,
    documentId: inv.id,
    sendAt,
    repeatKind: "none" as const,
    recipients: ["client@customer.example"],
    cc: [],
    subject: "Reminder",
    message: defaultReminderMessage({
      number: inv.number,
      customerName: "Mahlangu",
      contact: "",
      businessName: "Glen",
    }),
  });
  const find = (id: string) => db.reminders.find((r) => r.id === id)!;
  assert.throws(() => scheduleReminder(db, input("r1")), /Send invoices from/);
  db = upsertBusiness(db, {
    ...db.businesses.find((b) => b.id === "glen")!,
    emailFrom: "accounts@africonnectsolutions.co.za",
  });
  assert.throws(
    () => scheduleReminder(db, input("r1", sendTimeOn("2020-01-01"))),
    /today or a later/,
  );
  assert.throws(
    () => scheduleReminder(db, { ...input("r1"), recipients: [] }),
    /at least one recipient/,
  );
  db = scheduleReminder(db, input("r1"));
  assert.deepEqual(
    [find("r1").status, find("r1").sendOn, find("r1").businessId],
    ["scheduled", "2099-11-20", "glen"],
  );
  // One reminder at a time: edit that one instead.
  assert.throws(
    () => scheduleReminder(db, input("r2")),
    /already has a reminder/,
  );
  db = updateReminder(db, "r1", {
    ...input("r1"),
    subject: " Changed ",
    repeatKind: "working_days",
    repeatEvery: 3,
  });
  assert.deepEqual(
    [find("r1").subject, find("r1").repeatKind, find("r1").repeatEvery],
    ["Changed", "working_days", 3],
  );
  // Paused, then resumed after its time passed: the next 08:00 on a
  // working day (Saturday 21 Nov 2099 → Monday 23 Nov).
  db = setReminderPaused(db, "r1", true);
  assert.equal(find("r1").status, "paused");
  assert.throws(() => setReminderPaused(db, "r1", true), /already paused/);
  db = updateReminder(db, "r1", {
    ...find("r1"),
    subject: "Edited while paused",
  });
  assert.equal(find("r1").status, "paused");
  db = setReminderPaused(db, "r1", false, "2099-11-21T13:00:00.000Z");
  assert.deepEqual(
    [find("r1").status, find("r1").sendAt, find("r1").sendOn],
    ["scheduled", "2099-11-23T06:00:00.000Z", "2099-11-23"],
  );
  db = cancelReminder(db, "r1");
  assert.equal(find("r1").error, "Cancelled by an admin.");
  assert.throws(
    () => cancelReminder(db, "r1"),
    /Only a scheduled or paused reminder/,
  );
  assert.throws(
    () => updateReminder(db, "r1", input("r1")),
    /Only a scheduled or paused reminder/,
  );

  // A new one once it's finished; part-payment keeps it, paying in full
  // cancels it even while paused.
  db = scheduleReminder(db, input("r2"));
  db = setReminderPaused(db, "r2", true);
  db = recordPayment(db, {
    id: "p1",
    documentId: inv.id,
    amount: 100,
    paidOn: "2026-11-10",
    method: "eft",
    reference: "",
  });
  assert.equal(find("r2").status, "paused");
  db = recordPayment(db, {
    id: "p2",
    documentId: inv.id,
    amount: amounts(db, inv).balance,
    paidOn: "2026-11-10",
    method: "eft",
    reference: "",
  });
  assert.deepEqual(
    [find("r2").status, find("r2").error],
    ["cancelled", "Not sent: the invoice was paid."],
  );
  assert.throws(() => scheduleReminder(db, input("r3")), /already paid/);

  // Cancelling the invoice cancels its reminder.
  db = { ...db, payments: [] };
  db = scheduleReminder(db, input("r4"));
  db = cancelInvoice(db, inv.id, "");
  assert.equal(find("r4").error, "Not sent: the invoice was cancelled.");
  // The default message has no amounts: the balance is added when it's sent.
  assert.doesNotMatch(input("x").message, /R\s?\d/);
  assert.doesNotThrow(() => parseDatabase(JSON.stringify(db)));
  // Older data: no reminders, or reminders with only a date (08:00 that day).
  const legacy = JSON.parse(JSON.stringify(db));
  delete legacy.reminders[0].sendAt;
  assert.equal(
    parseDatabase(JSON.stringify(legacy)).reminders[0].sendAt,
    sendTimeOn(legacy.reminders[0].sendOn),
  );
  delete legacy.reminders;
  delete legacy.versions;
  const loaded = parseDatabase(JSON.stringify(legacy));
  assert.deepEqual([loaded.reminders, loaded.versions], [[], []]);
});
test("repeating reminders: every 3/5/7 working days, or 5 minutes for testing", () => {
  let db = setSuper(createFixtures(), "glen", true);
  db = upsertBusiness(db, {
    ...db.businesses.find((b) => b.id === "glen")!,
    emailFrom: "accounts@africonnectsolutions.co.za",
  });
  const inv = db.documents.find(
    (d) =>
      d.businessId === "glen" && d.kind === "invoice" && d.status === "issued",
  )!;
  assert.deepEqual(
    REPEAT_CHOICES.map((c) => c.label),
    [
      "No repeat",
      "Every 5 minutes (testing)",
      "Every 3 working days",
      "Every 5 working days",
      "Every 7 working days",
    ],
  );
  const base = {
    id: "s1",
    documentId: inv.id,
    sendAt: sendTimeOn("2099-11-20"),
    recipients: ["client@customer.example"],
    cc: [],
    subject: "Reminder",
    message: "",
  };
  assert.throws(
    () =>
      scheduleReminder(db, {
        ...base,
        repeatKind: "working_days",
        repeatEvery: 0,
      }),
    /Repeat every 1 to 30/,
  );
  db = scheduleReminder(db, {
    ...base,
    repeatKind: "working_days",
    repeatEvery: 3,
  });
  const first = db.reminders[0];
  // 20 Nov 2099 is a Friday: 3 working days later is Wednesday 25 Nov, 08:00.
  const next = nextInSeries(
    { ...first, status: "sent" },
    "2099-11-20T10:00:30.000Z",
  )!;
  assert.deepEqual(
    [next.sendAt, next.sendOn, next.status, next.seriesId, next.repeatEvery],
    ["2099-11-25T06:00:00.000Z", "2099-11-25", "scheduled", "s1", 3],
  );
  assert.notEqual(next.id, "s1");
  assert.equal(nextInSeries(next, next.sendAt)!.seriesId, "s1");
  // Every 5 minutes: 5 minutes after it went out.
  const quick = nextInSeries(
    { ...first, repeatKind: "minutes", repeatEvery: 5 },
    "2099-11-20T08:31:00.000Z",
  )!;
  assert.equal(quick.sendAt, "2099-11-20T08:36:00.000Z");
  assert.equal(saDateOf(quick.sendAt), "2099-11-20");
  // One-off reminders don't repeat.
  const oneOff = scheduleReminder(
    { ...db, reminders: [] },
    { ...base, id: "o1", repeatKind: "none", repeatEvery: 5 },
  ).reminders[0];
  assert.equal(oneOff.repeatEvery, undefined);
  assert.equal(nextInSeries(oneOff), null);
});
test("updated invoices: payments listed, -1/-2 numbers, renumbered only once sent", () => {
  let db = setSuper(createFixtures(), "glen", true);
  const inv = db.documents.find(
    (d) =>
      d.businessId === "glen" && d.kind === "invoice" && d.status === "issued",
  )!;
  const pay = (id: string, amount: number) =>
    (db = recordPayment(db, {
      id,
      documentId: inv.id,
      amount,
      paidOn: "2026-11-10",
      method: "eft",
      reference: "",
    }));
  const sync = () => (db = applyVersion(db, inv, planVersion(db, inv)));
  // No payments: the issued invoice itself.
  assert.deepEqual(planVersion(db, inv), { action: "none" });
  assert.equal(currentInvoice(db, inv), inv);

  pay("p1", 100);
  let plan = planVersion(db, inv);
  assert.equal(plan.action, "add");
  const current = currentInvoice(db, inv);
  assert.equal(current.number, `${inv.number}-1`);
  assert.equal(current.originalNumber, inv.number);
  assert.deepEqual(current.statement, {
    payments: [{ paidOn: "2026-11-10", amount: 100 }],
    paid: 100,
    balance: amounts(db, inv).balance,
  });
  // Not sent yet: the list still shows the issued number.
  assert.equal(shownNumber(db, inv), inv.number);
  sync();
  assert.deepEqual(planVersion(db, inv), { action: "none" });

  // Another payment before sending updates the same pending version.
  pay("p2", 50);
  plan = planVersion(db, inv);
  assert.deepEqual(
    [plan.action, "number" in plan && plan.number],
    ["update", `${inv.number}-1`],
  );
  sync();
  assert.equal(db.versions.length, 1);
  assert.equal(db.versions[0].paid, 150);

  // Sent: it's now the official number; the next payment starts -2.
  db = markVersionSent(db, inv, "2026-11-12T10:00:00.000Z");
  assert.equal(shownNumber(db, inv), `${inv.number}-1`);
  pay("p3", 25);
  plan = planVersion(db, inv);
  assert.deepEqual(
    [plan.action, "number" in plan && plan.number],
    ["add", `${inv.number}-2`],
  );
  sync();
  assert.equal(currentInvoice(db, inv).statement!.payments.length, 3);
  // All payments deleted: the unsent -2 goes; the sent -1 stays.
  db = { ...db, payments: [] };
  plan = planVersion(db, inv);
  assert.equal(plan.action, "remove");
  sync();
  assert.deepEqual(
    db.versions.map((v) => v.number),
    [`${inv.number}-1`],
  );
  assert.doesNotThrow(() => parseDatabase(JSON.stringify(db)));

  // The number being sent replaces the original (or an earlier) one.
  assert.equal(
    withNumber("Invoice LCI-0006 from X", "LCI-0006", "LCI-0006-2"),
    "Invoice LCI-0006-2 from X",
  );
  assert.equal(
    withNumber("Re: LCI-0006-1", "LCI-0006", "LCI-0006-2"),
    "Re: LCI-0006-2",
  );
  assert.equal(withNumber("LCI-00061", "LCI-0006", "LCI-0006-2"), "LCI-00061");
  // The payments fingerprint ignores order and number formatting.
  const a = { id: "a", paidOn: "2026-11-10", amount: 100 };
  const b = { id: "b", paidOn: "2026-11-11", amount: "25.50" };
  assert.equal(
    paymentsKey([a, b]),
    paymentsKey([b, { ...a, amount: "100.00" }]),
  );
  assert.match(paymentsKey([a]), /^[0-9a-f]{8}$/);
  assert.notEqual(paymentsKey([a]), paymentsKey([{ ...a, amount: 101 }]));
});
test("a draft can choose its number; later ones continue from it", () => {
  let db = createFixtures();
  const drafts = db.documents.filter(
    (d) =>
      d.businessId === "glen" && d.kind === "invoice" && d.status === "draft",
  );
  const draft = drafts[0];
  // Saved as a draft, the chosen number is kept (and sent to the database).
  db = saveDocument(db, { ...draft, requestedNumber: " GZ-INV-0015 " });
  let saved = db.documents.find((d) => d.id === draft.id)!;
  assert.equal(saved.number, "");
  assert.equal(saved.requestedNumber, "GZ-INV-0015");
  assert.equal(documentToRow(saved).requested_number, "GZ-INV-0015");
  assert.equal(
    rowToDocument(documentToRow(saved)).requestedNumber,
    "GZ-INV-0015",
  );
  // Issued: the chosen number, then the next automatic one continues from it.
  db = saveDocument(db, saved, true);
  saved = db.documents.find((d) => d.id === draft.id)!;
  assert.equal(saved.number, "GZ-INV-0015");
  assert.equal(saved.requestedNumber, undefined);
  assert.equal(
    nextNumber(db.documents, db.businesses[0], "invoice"),
    "GZ-INV-0016",
  );
  // A number already issued can't be chosen again.
  const other = {
    ...blankDocument(db.businesses[0], "invoice", db.customers[0]),
    lines: draft.lines,
  };
  assert.throws(
    () => saveDocument(db, { ...other, requestedNumber: "GZ-INV-0015" }),
    /already used/,
  );
  assert.throws(
    () => saveDocument(db, { ...other, requestedNumber: "x".repeat(41) }),
    /at most 40 characters/,
  );
});
test("invalid dates, prices, quantities, tax and missing issuer details are rejected", () => {
  const db = createFixtures();
  const doc = clone(db.documents[0]);
  doc.lines = [item(-1, 0)];
  doc.taxRate = 101;
  doc.date = "2026-02-30";
  doc.endDate = "2026-01-01";
  doc.snapshot.issuer.name = "";
  doc.customerId = "";
  assert.ok(validateDocument(doc).length >= 6);
  const noVat = clone(db.documents.find((d) => d.businessId === "green")!);
  noVat.taxRate = 15;
  assert.deepEqual(validateDocument(noVat), []);
  for (const kind of ["invoice", "quotation"] as const) {
    const draft = blankDocument(
      db.businesses.find((b) => b.id === "green")!,
      kind,
      db.customers.find((c) => c.businessId === "green"),
    );
    draft.taxRate = 15;
    draft.lines = [item(100)];
    const saved = saveDocument(db, draft, true).documents.find(
      (d) => d.id === draft.id,
    )!;
    assert.equal(saved.snapshot.issuer.vat, "");
    assert.equal(saved.status, "issued");
    assert.equal(saved.totals.tax, 15);
    assert.equal(saved.totals.total, 115);
  }
});
test("storage failures do not report success, mutate prior state or erase malformed data", () => {
  const db = createFixtures();
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, val: string) => {
      values.set(key, val);
    },
  };
  const loaded = loadDatabase(storage);
  persistDatabase(storage, loaded);
  assert.deepEqual(loadDatabase(storage), db);
  const before = values.get(STORAGE_KEY);
  const broken = {
    ...storage,
    setItem: () => {
      throw new Error("QuotaExceededError");
    },
  };
  assert.throws(() => persistDatabase(broken, db), /not saved/);
  assert.equal(values.get(STORAGE_KEY), before);
  values.set(STORAGE_KEY, "{bad");
  assert.throws(() => loadDatabase(storage), /not been changed/);
  assert.equal(values.get(STORAGE_KEY), "{bad");
  assert.throws(
    () =>
      loadDatabase({
        ...storage,
        getItem: () => {
          throw new Error("SecurityError");
        },
      }),
    /not been changed/,
  );
  assert.throws(() => parseDatabase(JSON.stringify({ ...db, version: 2 })));
  assert.throws(() =>
    parseDatabase(JSON.stringify({ ...db, businesses: [{ id: "broken" }] })),
  );
});
test("business profiles allow optional VAT numbers and require distinct, valid prefixes", () => {
  const db = createFixtures();
  const green = db.businesses.find((b) => b.id === "green")!;
  assert.deepEqual(validateBusiness(green), []);
  // Contact email and address are optional.
  assert.deepEqual(validateBusiness({ ...green, email: "", address: "" }), []);
  for (const vat of ["", "   ", "DEMO-VAT-123"]) {
    const business = { ...green, taxRate: 15, vat };
    assert.deepEqual(validateBusiness(business), []);
    assert.doesNotThrow(() => upsertBusiness(db, business));
    assert.doesNotThrow(() =>
      upsertBusiness(db, { ...business, id: `new-${vat}` }),
    );
  }
  for (const taxRate of [-1, 101, NaN, Infinity]) {
    assert.match(validateBusiness({ ...green, taxRate }).join(" "), /VAT rate/);
  }
  assert.match(
    validateBusiness({ ...green, quotationPrefix: "gg-inv" }).join(" "),
    /different invoice and quotation prefixes/,
  );
  assert.match(
    validateBusiness({ ...green, invoicePrefix: "GG INV/" }).join(" "),
    /Invoice prefix/,
  );
  assert.match(
    validateBusiness({ ...green, paymentDays: 1.5 }).join(" "),
    /whole number of days/,
  );
});
test("long PDF descriptions split at word boundaries without losing text", () => {
  assert.deepEqual(splitDescription("Short description"), [
    "Short description",
  ]);
  assert.deepEqual(splitDescription(""), [""]);
  const words = Array.from({ length: 400 }, (_, i) => `word${i}`).join(" ");
  const parts = splitDescription(words, 120);
  assert.ok(parts.length > 1);
  assert.ok(parts.every((part) => part.length <= 120));
  assert.ok(parts.every((part) => /^word\d+( word\d+)*$/.test(part)));
  assert.equal(parts.join(" "), words);
  // Prefer a paragraph break when it is past the halfway point of a chunk.
  const first = "Phase one covers site measurement and the agreed scope.";
  const paragraphs = `${first}\n${"x ".repeat(80)}`;
  assert.equal(splitDescription(paragraphs, 100)[0], first);
  const unbroken = "y".repeat(250);
  assert.equal(splitDescription(unbroken, 100).join(""), unbroken);
});
test("Supabase rows round-trip every record, and conversions stay linked both ways", () => {
  const db = createFixtures();
  const quote = db.documents.find(
    (d) => d.kind === "quotation" && d.status === "issued",
  )!;
  const { db: converted, invoiceId } = convertQuotation(db, quote.id);
  const back = rowsToDatabase({
    businesses: converted.businesses.map(businessToRow),
    customers: converted.customers.map(customerToRow),
    items: converted.items.map(itemToRow),
    // The database stores the link on the invoice only.
    documents: converted.documents.map((d) =>
      documentToRow({ ...d, linkedInvoiceId: undefined }),
    ),
  });
  assert.deepEqual(back.businesses, converted.businesses);
  assert.deepEqual(back.customers, converted.customers);
  assert.deepEqual(back.items, converted.items);
  const byId = new Map(back.documents.map((d) => [d.id, d]));
  for (const doc of converted.documents)
    assert.deepEqual(
      JSON.parse(JSON.stringify(byId.get(doc.id))),
      JSON.parse(JSON.stringify(doc)),
    );
  assert.equal(byId.get(quote.id)!.linkedInvoiceId, invoiceId);
  assert.equal(byId.get(invoiceId)!.sourceQuotationNumber, quote.number);
  // Newest first, and valid by the same rules as browser storage.
  assert.ok(
    back.documents.every(
      (d, i, all) => i === 0 || all[i - 1].updatedAt >= d.updatedAt,
    ),
  );
  assert.doesNotThrow(() => parseDatabase(JSON.stringify(back)));
  assert.deepEqual(linkConversions(back.documents), back.documents);
});
test("saved records merge into what is on screen without touching other records", () => {
  const db = createFixtures();
  const quote = db.documents.find(
    (d) => d.kind === "quotation" && d.status === "issued",
  )!;
  const { db: converted, invoiceId } = convertQuotation(db, quote.id);
  const invoice = converted.documents.find((d) => d.id === invoiceId)!;
  const merged = merge(db, "documents", invoice);
  assert.equal(merged.documents[0].id, invoiceId, "new documents come first");
  assert.equal(
    merged.documents.find((d) => d.id === quote.id)!.linkedInvoiceId,
    invoiceId,
  );
  assert.equal(db.documents.length + 1, merged.documents.length);
  assert.equal(merged.businesses, db.businesses);
  const renamed = { ...db.customers[0], name: "Renamed customer" };
  const withCustomer = merge(db, "customers", renamed);
  assert.equal(withCustomer.customers[0].name, "Renamed customer");
  assert.equal(withCustomer.customers.length, db.customers.length);
  assert.equal(db.customers[0].name, "Mahlangu Property Group");
});
test("database and sign-in failures become messages an employee can act on", () => {
  assert.equal(
    databaseMessage({
      code: "P0001",
      message: "Issued documents are read-only.",
    }),
    "Issued documents are read-only.",
  );
  assert.match(databaseMessage({ code: "42501" }), /administrator/);
  assert.match(databaseMessage({ code: "23505" }), /another employee/);
  assert.equal(
    databaseMessage({ message: "TypeError: Failed to fetch" }),
    OFFLINE,
  );
  assert.match(
    databaseMessage({ code: "XX000", message: "boom" }),
    /could not complete.*boom/,
  );
  assert.equal(
    signInMessage({ code: "invalid_credentials", status: 400 }),
    "Email or password is incorrect.",
  );
  assert.match(signInMessage({ status: 429 }), /Too many/);
  assert.match(
    signInMessage({ name: "AuthRetryableFetchError", status: 0 }),
    /internet connection/,
  );
});

test("a logo the app allows but storage refuses says the storage limit needs raising", () => {
  const tooLarge = { statusCode: "413", message: "Payload too large" };
  assert.match(
    storageMessage(tooLarge, 732_800),
    /storage limit hasn’t been raised/,
  );
  assert.match(storageMessage(tooLarge, 4 * 1024 * 1024), /smaller than 3 MB/);
  assert.match(storageMessage(tooLarge), /smaller than 3 MB/);
});

test("the hidden due / expiry date follows the document date and never blocks a save", () => {
  const business = { paymentDays: 30, validityDays: 14 };
  assert.equal(endDateFor("2026-11-08", business, "invoice"), "2026-12-08");
  assert.equal(endDateFor("2026-12-25", business, "quotation"), "2027-01-08");
  assert.equal(endDateFor("", business, "invoice"), "");
  const doc = clone(createFixtures().documents[0]);
  doc.date = "2027-03-01";
  doc.endDate = endDateFor(doc.date, business, doc.kind);
  assert.ok(!validateDocument(doc).some((e) => /date/i.test(e)));
});

test("drafts never reserve numbers, including legacy drafts; issuing uses the current next number", () => {
  let db = createFixtures();
  const business = db.businesses[0];
  const draft = blankDocument(business, "invoice", db.customers[0]);
  draft.lines = [item(100)];
  const number = nextNumber(db.documents, business, "invoice");
  db = saveDocument(db, { ...draft, number: "9999" });
  assert.equal(db.documents.find((d) => d.id === draft.id)!.number, "");
  assert.equal(nextNumber(db.documents, business, "invoice"), number);
  const other = { ...draft, id: crypto.randomUUID() };
  db = saveDocument(db, other, true);
  assert.equal(db.documents.find((d) => d.id === other.id)!.number, number);
  db = saveDocument(db, draft, true);
  assert.equal(
    db.documents.find((d) => d.id === draft.id)!.number,
    "GZ-INV-0005",
  );
  const legacy = { ...draft, id: crypto.randomUUID(), number: "9999" };
  db.documents.push(legacy);
  assert.equal(
    parseDatabase(JSON.stringify(db)).documents.find((d) => d.id === legacy.id)!
      .number,
    "",
  );
  assert.equal(
    nextNumber(db.documents, { ...business, invoicePrefix: "" }, "invoice"),
    "0006",
  );
});

test("fixed discounts reduce the subtotal before VAT with cent rounding", () => {
  assert.deepEqual(calculate([item(15000)], 15, 1000), {
    subtotal: 15000,
    tax: 2100,
    total: 16100,
  });
  assert.deepEqual(calculate([item(333.333333, 3)], 15, 100), {
    subtotal: 1000,
    tax: 135,
    total: 1035,
  });
  assert.deepEqual(calculate([item(100)], 0, 10), {
    subtotal: 100,
    tax: 0,
    total: 90,
  });
  assert.deepEqual(calculate([item(100)], 15, 100), {
    subtotal: 100,
    tax: 0,
    total: 0,
  });
  assert.deepEqual(calculate([item(0.335), item(0.335)], 15, 0.01), {
    subtotal: 0.68,
    tax: 0.1,
    total: 0.77,
  });
});

test("discounts persist through drafts, issued edits, row mapping and quotation conversion", () => {
  let db = createFixtures();
  const quote = blankDocument(db.businesses[0], "quotation", db.customers[0]);
  quote.lines = [item(100)];
  quote.discountAmount = 10;
  db = saveDocument(db, quote);
  let saved = db.documents.find((d) => d.id === quote.id)!;
  assert.equal(
    parseDatabase(JSON.stringify(db)).documents.find((d) => d.id === quote.id)!
      .discountAmount,
    10,
  );
  db = saveDocument(db, saved, true);
  saved = db.documents.find((d) => d.id === quote.id)!;
  const converted = convertQuotation(db, quote.id);
  const invoice = converted.db.documents.find(
    (d) => d.id === converted.invoiceId,
  )!;
  assert.equal(invoice.discountAmount, 10);
  assert.deepEqual(invoice.totals, { subtotal: 100, tax: 13.5, total: 103.5 });
  assert.equal(documentToRow(invoice).discount_amount, 10);
  const roundTrip = rowsToDatabase({
    businesses: db.businesses.map(businessToRow),
    customers: db.customers.map(customerToRow),
    items: db.items.map(itemToRow),
    documents: converted.db.documents.map(documentToRow),
  });
  assert.equal(
    roundTrip.documents.find((d) => d.id === invoice.id)!.discountAmount,
    10,
  );
  const edited = saveDocument(converted.db, { ...saved, discountAmount: 20 });
  assert.equal(edited.documents.find((d) => d.id === saved.id)!.edits, 1);
  assert.deepEqual(edited.documents.find((d) => d.id === saved.id)!.totals, {
    subtotal: 100,
    tax: 12,
    total: 92,
  });
  assert.equal(
    edited.documents.find((d) => d.id === invoice.id)!.discountAmount,
    10,
  );
});

test("invalid discounts are rejected and old records default to zero without changing totals", () => {
  const db = createFixtures();
  const draft = blankDocument(db.businesses[0], "invoice", db.customers[0]);
  draft.lines = [item(100)];
  for (const discountAmount of [-1, 100.01, NaN, Infinity, 0.001]) {
    assert.throws(
      () => saveDocument(db, { ...draft, discountAmount }),
      /Discount amount/,
    );
  }
  const legacy = JSON.parse(JSON.stringify(db));
  for (const doc of legacy.documents) delete doc.discountAmount;
  const loaded = parseDatabase(JSON.stringify(legacy));
  assert.ok(loaded.documents.every((d) => d.discountAmount === 0));
  assert.deepEqual(
    loaded.documents.map((d) => d.totals),
    db.documents.map((d) => d.totals),
  );
});
test("Modern template helpers: tinted colours and free lines", () => {
  assert.equal(tint("#F97316", 1), "#f97316");
  assert.equal(tint("#F97316", 0), "#ffffff");
  assert.equal(tint("#000000", 0.16), "#d6d6d6");
  const line = {
    id: "l",
    name: "Logo cleanup",
    description: "",
    unit: "Item",
    quantity: 1,
    price: 0,
  };
  assert.deepEqual(modernAmounts(line, true), {
    price: "Included",
    total: "*",
  });
  assert.deepEqual(modernAmounts(line, false).total, "Included");
  assert.deepEqual(modernAmounts({ ...line, quantity: 2, price: 100 }, true), {
    price: money(100),
    total: money(200),
  });
});
test("Modern heading: registration above the number, draft stamp last", () => {
  const doc = {
    kind: "invoice" as const,
    number: "LC0025",
    date: "2026-09-30",
    status: "issued",
    snapshot: { issuer: { registration: "2023/123456/07" } },
  };
  assert.deepEqual(
    modernHeading(doc).map((l) => l.text),
    [
      "INVOICE",
      "Reg No : 2023/123456/07",
      "Invoice No : LC0025",
      `Date: ${dateLabel("2026-09-30")}`,
    ],
  );
  const lines = modernHeading({
    ...doc,
    kind: "quotation",
    number: "",
    status: "draft",
    snapshot: { issuer: { registration: " " } },
  });
  assert.deepEqual(
    lines.map((l) => l.text),
    [
      "QUOTATION",
      "Quotation No : Assigned on issue",
      `Date: ${dateLabel("2026-09-30")}`,
      "DRAFT · NOT ISSUED",
    ],
  );
  // Each line sits below the previous one.
  assert.ok(lines.every((l, i) => !i || l.top > lines[i - 1].top));
});
test("default CC: at most two valid addresses; older records have none", () => {
  const db = createFixtures();
  const business = { ...db.businesses[0], isSuper: true };
  assert.deepEqual(
    validateBusiness({
      ...business,
      defaultCc: ["a@example.com", "b@example.com"],
    }),
    [],
  );
  assert.deepEqual(
    validateBusiness({
      ...business,
      defaultCc: ["a@example.com", "b@example.com", "c@example.com"],
    }),
    ["Add at most 2 default CC addresses."],
  );
  assert.deepEqual(validateBusiness({ ...business, defaultCc: ["nope"] }), [
    "Default CC: check nope.",
  ]);
  const legacy = JSON.parse(JSON.stringify(db));
  for (const b of legacy.businesses) delete b.defaultCc;
  assert.deepEqual(
    parseDatabase(JSON.stringify(legacy)).businesses[0].defaultCc,
    [],
  );
  const row = businessToRow(business) as Record<string, unknown>;
  delete row.default_cc;
  assert.deepEqual(rowToBusiness(row as never).defaultCc, []);
});

test("admins delete a document with its records, or a whole business", () => {
  const db = createFixtures();
  const quote = db.documents.find(
    (d) => d.kind === "quotation" && d.status === "issued",
  )!;
  const { db: converted, invoiceId } = convertQuotation(db, quote.id);
  const invoice = converted.documents.find((d) => d.id === invoiceId)!;
  assert.equal(invoice.sourceQuotationId, quote.id);
  const withoutQuote = removeDocument(converted, quote.id);
  assert.ok(!withoutQuote.documents.some((d) => d.id === quote.id));
  // The converted invoice stays and only loses the link.
  const kept = withoutQuote.documents.find((d) => d.id === invoice.id)!;
  assert.equal(kept.sourceQuotationId, undefined);
  assert.doesNotThrow(() => parseDatabase(JSON.stringify(withoutQuote)));
  assert.throws(() => removeDocument(db, "missing"), /no longer exists/);
  const archived = upsertBusiness(db, {
    ...db.businesses.find((b) => b.id === quote.businessId)!,
    archived: true,
  });
  assert.throws(() => removeDocument(archived, quote.id), /Restore/);

  const id = quote.businessId;
  const gone = removeBusiness(db, id);
  assert.ok(!gone.businesses.some((b) => b.id === id));
  for (const rows of [gone.customers, gone.items, gone.documents])
    assert.ok(!rows.some((r) => r.businessId === id));
  // Other businesses are untouched.
  assert.equal(
    gone.documents.length,
    db.documents.filter((d) => d.businessId !== id).length,
  );
  assert.doesNotThrow(() => parseDatabase(JSON.stringify(gone)));
  assert.throws(() => removeBusiness(gone, id), /no longer exists/);
});

test("colours are hex codes: typed, pasted and read from a logo", () => {
  // One leading #, hex digits only, at most six.
  assert.equal(hexText("##1a2b3c"), "#1A2B3C");
  assert.equal(hexText("1a2b3c4d"), "#1A2B3C");
  assert.equal(hexText("#zz12"), "#12");
  assert.equal(hexText(""), "");
  assert.equal(toHex("abc"), "#AABBCC");
  assert.equal(toHex("#1a2b3c"), "#1A2B3C");
  assert.equal(toHex("#12345"), null);
  for (const pasted of ["0b2a3b", "#0B2A3B", "##0b2a3b", " color: #0b2a3b; "])
    assert.equal(hexFromPaste(pasted), "#0B2A3B");
  assert.equal(hexFromPaste("rgb(1, 2, 3)"), null);

  const pixels = (...colours: [number, number, number, number][]) =>
    colours.flatMap(([r, g, b, n]) =>
      Array.from({ length: n }, () => [r, g, b, 255]).flat(),
    );
  // A bright orange and blue logo on white: muted, readable colours.
  const palette = logoPalette(
    pixels([255, 255, 255, 500], [249, 115, 22, 300], [37, 99, 235, 120]),
  )!;
  const hue = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    const max = Math.max(r, g, b);
    const d = max - Math.min(r, g, b);
    const h =
      max === r
        ? ((g - b) / d) % 6
        : max === g
          ? (b - r) / d + 2
          : (r - g) / d + 4;
    return (h * 60 + 360) % 360;
  };
  assert.ok(Math.abs(hue(palette.primary) - 25) < 12, palette.primary); // orange
  assert.ok(Math.abs(hue(palette.secondary) - 221) < 12, palette.secondary); // blue
  // Toned down: less vivid than the logo's orange.
  const chroma = (hex: string) => {
    const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    return Math.max(...c) - Math.min(...c);
  };
  assert.ok(chroma(palette.primary) < chroma("#F97316") / 2);
  // Black, white and grey logos have no colours to use.
  assert.equal(
    logoPalette(
      pixels([0, 0, 0, 200], [255, 255, 255, 200], [128, 128, 128, 50]),
    ),
    null,
  );
  // One colour: the secondary is a softer version of it.
  const single = logoPalette(pixels([22, 163, 74, 200]))!;
  assert.ok(Math.abs(hue(single.primary) - hue(single.secondary)) < 10);
});
