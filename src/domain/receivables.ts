/**
 * Money owed on issued invoices: payments, due dates, cancellation and
 * superseded invoices. Payments, due dates and cancelling are for super
 * businesses; "superseded" applies to every business. The database repeats
 * these rules (supabase/migrations/*_payments.sql).
 */
import type {
  BusinessDocument,
  Database,
  InvoiceTracking,
  InvoiceVersion,
  Payment,
  PaymentMethod,
  Reminder,
} from "./types";
import { cents, today, wasEmailed } from "./documents";
import {
  paymentsKey,
  validateSendRequest,
  type SendRequest,
} from "../../supabase/functions/_shared/invoice-email";
import { validateMailSettings } from "../../supabase/functions/_shared/smtp";
import {
  MAX_REPEAT_EVERY,
  nextSendAt,
  resumeSendAt,
  saDateOf,
  type RepeatKind,
} from "../../supabase/functions/_shared/working-days";

export type InvoiceStatus =
  | "draft"
  | "issued"
  | "superseded"
  | "cancelled"
  | "unpaid"
  | "partial"
  | "paid"
  | "overdue"
  | "emailed";

export const STATUS_LABELS: Record<InvoiceStatus, string> = {
  draft: "Draft",
  issued: "Issued",
  superseded: "Superseded",
  cancelled: "Cancelled",
  unpaid: "Unpaid",
  partial: "Partially paid",
  paid: "Paid",
  overdue: "Overdue",
  emailed: "Emailed",
};

export const PAYMENT_METHODS: { id: PaymentMethod; label: string }[] = [
  { id: "eft", label: "EFT" },
  { id: "cash", label: "Cash" },
  { id: "card", label: "Card" },
  { id: "other", label: "Other" },
];

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const validDate = (value: string) =>
  DATE.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));

/** The issued revision that replaced this document, if any. */
export const supersededBy = (db: Database, doc: BusinessDocument) =>
  doc.status === "issued"
    ? db.documents.find(
        (d) => d.revisionOfId === doc.id && d.status === "issued",
      )
    : undefined;

const trackingOf = (db: Database, id: string) =>
  db.tracking.find((t) => t.documentId === id);

export const paymentsOf = (db: Database, doc: BusinessDocument) =>
  db.payments
    .filter((p) => p.documentId === doc.id)
    .sort((a, b) => a.paidOn.localeCompare(b.paidOn));

export const dueDateOf = (db: Database, doc: BusinessDocument) =>
  trackingOf(db, doc.id)?.dueDate || doc.endDate;

export const isCancelled = (db: Database, doc: BusinessDocument) =>
  !!trackingOf(db, doc.id)?.cancelledAt;

/** Paid so far and still owed, in rand (computed in cents). */
export function amounts(db: Database, doc: BusinessDocument) {
  const paid = paymentsOf(db, doc).reduce((sum, p) => sum + cents(p.amount), 0);
  const total = cents(doc.totals.total);
  return { paid: paid / 100, balance: Math.max(total - paid, 0) / 100 };
}

/** Whether payments, due dates and cancelling apply to this document. */
export function tracksPayments(db: Database, doc: BusinessDocument) {
  return (
    doc.kind === "invoice" &&
    doc.status === "issued" &&
    !!db.businesses.find((b) => b.id === doc.businessId)?.isSuper
  );
}

export function invoiceStatus(
  db: Database,
  doc: BusinessDocument,
  on = today(),
): InvoiceStatus {
  if (doc.status === "draft") return "draft";
  if (supersededBy(db, doc)) return "superseded";
  // "Issued" means not sent to the client yet.
  const emailed = wasEmailed(db, doc);
  if (doc.kind === "quotation") return emailed ? "emailed" : "issued";
  if (!tracksPayments(db, doc)) return "issued";
  if (isCancelled(db, doc)) return "cancelled";
  const { paid, balance } = amounts(db, doc);
  // Money received counts even before the invoice was emailed.
  if (balance === 0 && (paid > 0 || emailed)) return "paid";
  if (!emailed) return paid > 0 ? "partial" : "issued";
  if (dueDateOf(db, doc) < on) return "overdue";
  return paid > 0 ? "partial" : "unpaid";
}

/** Throws unless payments, due dates or cancelling may change. */
function requireOpen(db: Database, doc: BusinessDocument | undefined) {
  if (!doc) throw new Error("This invoice no longer exists.");
  if (!tracksPayments(db, doc))
    throw new Error(
      "Payments can be recorded only on issued invoices of super businesses.",
    );
  if (db.businesses.find((b) => b.id === doc.businessId)?.archived)
    throw new Error("Restore this business before recording changes.");
  if (supersededBy(db, doc))
    throw new Error("This invoice was replaced by a revision.");
  return doc;
}

export function recordPayment(
  db: Database,
  payment: Omit<Payment, "businessId">,
): Database {
  const doc = requireOpen(
    db,
    db.documents.find((d) => d.id === payment.documentId),
  );
  if (isCancelled(db, doc))
    throw new Error("Restore this invoice before recording a payment.");
  const amount = payment.amount;
  if (!Number.isFinite(amount) || amount <= 0)
    throw new Error("Enter a payment amount greater than zero.");
  if (Math.abs(amount - cents(amount) / 100) > 1e-9)
    throw new Error("The payment amount can have at most two decimal places.");
  if (cents(amount) > cents(amounts(db, doc).balance))
    throw new Error("The payment is more than the balance due.");
  if (!validDate(payment.paidOn))
    throw new Error("Enter the date the payment was received.");
  if (payment.paidOn > today())
    throw new Error("The payment date can’t be in the future.");
  if (!PAYMENT_METHODS.some((m) => m.id === payment.method))
    throw new Error("Choose a payment method.");
  if (payment.reference.length > 200)
    throw new Error("Keep the reference to 200 characters or fewer.");
  return settleReminders(
    {
      ...db,
      payments: [
        ...db.payments,
        {
          ...payment,
          amount: cents(amount) / 100,
          reference: payment.reference.trim(),
          businessId: doc.businessId,
        },
      ],
    },
    doc.id,
  );
}

export function deletePayment(db: Database, id: string): Database {
  const payment = db.payments.find((p) => p.id === id);
  if (!payment) throw new Error("This payment no longer exists.");
  if (db.businesses.find((b) => b.id === payment.businessId)?.archived)
    throw new Error("Restore this business before recording changes.");
  return { ...db, payments: db.payments.filter((p) => p.id !== id) };
}

function track(
  db: Database,
  documentId: string,
  change: Partial<InvoiceTracking>,
): Database {
  const current = trackingOf(db, documentId) ?? {
    documentId,
    cancelReason: "",
  };
  const next = { ...current, ...change };
  return {
    ...db,
    tracking: [...db.tracking.filter((t) => t.documentId !== documentId), next],
  };
}

export function setDueDate(
  db: Database,
  documentId: string,
  dueDate: string,
): Database {
  const doc = requireOpen(
    db,
    db.documents.find((d) => d.id === documentId),
  );
  if (!validDate(dueDate)) throw new Error("Enter a valid due date.");
  if (dueDate < doc.date)
    throw new Error("The due date can’t be before the invoice date.");
  return track(db, documentId, { dueDate });
}

export function cancelInvoice(
  db: Database,
  documentId: string,
  reason: string,
  at = new Date().toISOString(),
): Database {
  const doc = requireOpen(
    db,
    db.documents.find((d) => d.id === documentId),
  );
  if (isCancelled(db, doc))
    throw new Error("This invoice is already cancelled.");
  if (paymentsOf(db, doc).length)
    throw new Error(
      "This invoice has payments recorded. Delete them before cancelling it.",
    );
  if (reason.length > 500)
    throw new Error("Keep the reason to 500 characters or fewer.");
  return settleReminders(
    track(db, documentId, { cancelledAt: at, cancelReason: reason.trim() }),
    documentId,
  );
}

export function restoreInvoice(db: Database, documentId: string): Database {
  const doc = requireOpen(
    db,
    db.documents.find((d) => d.id === documentId),
  );
  if (!isCancelled(db, doc)) throw new Error("This invoice isn’t cancelled.");
  return track(db, documentId, { cancelledAt: undefined, cancelReason: "" });
}

/** Throws unless this invoice may be emailed with this request. */
/** Issued invoices and quotations of super businesses can be emailed. */
export function canEmail(db: Database, doc: BusinessDocument) {
  return (
    doc.status === "issued" &&
    !!db.businesses.find((b) => b.id === doc.businessId)?.isSuper &&
    !supersededBy(db, doc)
  );
}

export function checkSend(db: Database, request: SendRequest) {
  const doc = db.documents.find((d) => d.id === request.documentId);
  if (!doc) throw new Error("This document no longer exists.");
  if (!canEmail(db, doc))
    throw new Error(
      "Only issued invoices and quotations of super businesses can be emailed.",
    );
  const business = db.businesses.find((b) => b.id === doc.businessId)!;
  if (business.archived)
    throw new Error("Restore this business before sending.");
  if (isCancelled(db, doc)) throw new Error("This invoice is cancelled.");
  if (!business.emailFrom.trim())
    throw new Error(
      `Set “Send invoices from” in ${business.name}’s business settings first.`,
    );
  const errors = validateSendRequest(request);
  if (errors.length) throw new Error(errors.join(" "));
  return doc;
}

/** Throws unless these mail settings may be saved for this business. */
export function checkMailSettings(
  db: Database,
  settings: {
    businessId: string;
    host: string;
    port: number;
    username: string;
    password: string;
  },
) {
  const business = db.businesses.find((b) => b.id === settings.businessId);
  if (!business?.isSuper)
    throw new Error("Mail settings are for super businesses.");
  const saved = db.mailSettings.some(
    (m) => m.businessId === settings.businessId,
  );
  const errors = validateMailSettings(settings, saved);
  if (errors.length) throw new Error(errors.join(" "));
  return business;
}

/** Today's date in South Africa (reminders are dated in local time). */
export const saToday = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Johannesburg" }).format(
    new Date(),
  );

export const REMINDER_LABELS: Record<Reminder["status"], string> = {
  scheduled: "Scheduled",
  paused: "Paused",
  sending: "Sending",
  sent: "Sent",
  failed: "Failed",
  cancelled: "Cancelled",
};

/** The repeat choices offered when setting a reminder. */
export const REPEAT_CHOICES: {
  value: string;
  label: string;
  kind: RepeatKind;
  every?: number;
}[] = [
  { value: "none", label: "No repeat", kind: "none" },
  {
    value: "minutes:5",
    label: "Every 5 minutes (testing)",
    kind: "minutes",
    every: 5,
  },
  ...[3, 5, 7].map((every) => ({
    value: `working_days:${every}`,
    label: `Every ${every} working days`,
    kind: "working_days" as const,
    every,
  })),
];

export const repeatValue = (kind: RepeatKind, every?: number) =>
  kind === "none" ? "none" : `${kind}:${every}`;

const ACTIVE: Reminder["status"][] = ["scheduled", "paused", "sending"];

/** The invoice's one active reminder (scheduled, paused or being sent). */
export const activeReminder = (db: Database, doc: BusinessDocument) =>
  db.reminders.find(
    (r) => r.documentId === doc.id && ACTIVE.includes(r.status),
  );

/** Whether the invoice has been emailed: reminders are set after that. */
export { wasEmailed };

/**
 * Cancels an invoice's scheduled or paused reminder once it's paid in full
 * or cancelled (the database does the same).
 */
export function settleReminders(db: Database, documentId: string): Database {
  const doc = db.documents.find((d) => d.id === documentId);
  if (!doc) return db;
  const reason = isCancelled(db, doc)
    ? "Not sent: the invoice was cancelled."
    : amounts(db, doc).balance === 0
      ? "Not sent: the invoice was paid."
      : "";
  if (!reason) return db;
  return {
    ...db,
    reminders: db.reminders.map((r) =>
      r.documentId === documentId &&
      (r.status === "scheduled" || r.status === "paused")
        ? { ...r, status: "cancelled", error: reason }
        : r,
    ),
  };
}

export type ReminderInput = Pick<
  Reminder,
  | "id"
  | "documentId"
  | "sendAt"
  | "recipients"
  | "cc"
  | "subject"
  | "message"
  | "repeatKind"
  | "repeatEvery"
>;
export type ReminderChanges = Omit<ReminderInput, "id" | "documentId">;

function checkReminderFields(changes: ReminderChanges, documentId: string) {
  if (Number.isNaN(Date.parse(changes.sendAt)))
    throw new Error("Choose the date to send the reminder.");
  if (saDateOf(changes.sendAt) < saToday())
    throw new Error("Choose today or a later date.");
  if (changes.repeatKind !== "none") {
    const every = changes.repeatEvery ?? NaN;
    if (!Number.isInteger(every) || every < 1 || every > MAX_REPEAT_EVERY)
      throw new Error(`Repeat every 1 to ${MAX_REPEAT_EVERY}.`);
  }
  const errors = validateSendRequest({
    documentId,
    to: changes.recipients,
    cc: changes.cc,
    subject: changes.subject,
    message: changes.message,
  });
  if (errors.length) throw new Error(errors.join(" "));
}

/** Throws unless the invoice may get (or keep) a reminder. */
function reminderInvoice(db: Database, documentId: string) {
  const doc = requireOpen(
    db,
    db.documents.find((d) => d.id === documentId),
  );
  if (isCancelled(db, doc)) throw new Error("This invoice is cancelled.");
  if (amounts(db, doc).balance === 0)
    throw new Error("This invoice is already paid.");
  const business = db.businesses.find((b) => b.id === doc.businessId)!;
  if (!business.emailFrom.trim())
    throw new Error(
      `Set “Send invoices from” in ${business.name}’s business settings first.`,
    );
  return doc;
}

/** Throws unless this reminder may be set (one per invoice). */
export function checkReminder(db: Database, input: ReminderInput) {
  const doc = reminderInvoice(db, input.documentId);
  if (activeReminder(db, doc))
    throw new Error(
      "This invoice already has a reminder. Edit, pause or cancel that one.",
    );
  checkReminderFields(input, doc.id);
  return doc;
}

const cleanRepeat = (changes: ReminderChanges) => ({
  repeatEvery: changes.repeatKind === "none" ? undefined : changes.repeatEvery,
  repeatUntil: undefined,
});

export function scheduleReminder(db: Database, input: ReminderInput): Database {
  const doc = checkReminder(db, input);
  return {
    ...db,
    reminders: [
      ...db.reminders,
      {
        ...input,
        ...cleanRepeat(input),
        sendOn: saDateOf(input.sendAt),
        subject: input.subject.trim(),
        businessId: doc.businessId,
        status: "scheduled",
        error: "",
        createdAt: new Date().toISOString(),
      },
    ],
  };
}

function editable(db: Database, id: string) {
  const reminder = db.reminders.find((r) => r.id === id);
  if (!reminder) throw new Error("This reminder no longer exists.");
  if (reminder.status !== "scheduled" && reminder.status !== "paused")
    throw new Error("Only a scheduled or paused reminder can be changed.");
  return reminder;
}

/** Throws unless these changes may be saved; returns the changed reminder. */
export function checkReminderUpdate(
  db: Database,
  id: string,
  changes: ReminderChanges,
): Reminder {
  const reminder = editable(db, id);
  reminderInvoice(db, reminder.documentId);
  checkReminderFields(changes, reminder.documentId);
  return {
    ...reminder,
    ...changes,
    ...cleanRepeat(changes),
    sendOn: saDateOf(changes.sendAt),
    subject: changes.subject.trim(),
    error: "",
  };
}

const replaceReminder = (db: Database, saved: Reminder): Database => ({
  ...db,
  reminders: db.reminders.map((r) => (r.id === saved.id ? saved : r)),
});

export function updateReminder(
  db: Database,
  id: string,
  changes: ReminderChanges,
): Database {
  return replaceReminder(db, checkReminderUpdate(db, id, changes));
}

/**
 * Pauses or resumes a reminder; returns it changed. A resumed reminder whose
 * time passed goes at the next 08:00 on a working day (see resumeSendAt).
 */
export function checkReminderPause(
  db: Database,
  id: string,
  paused: boolean,
  now = new Date().toISOString(),
): Reminder {
  const reminder = editable(db, id);
  if (paused) {
    if (reminder.status !== "scheduled")
      throw new Error("This reminder is already paused.");
    return { ...reminder, status: "paused" };
  }
  if (reminder.status !== "paused")
    throw new Error("This reminder isn’t paused.");
  reminderInvoice(db, reminder.documentId);
  const sendAt = resumeSendAt(reminder, now);
  return {
    ...reminder,
    status: "scheduled",
    sendAt,
    sendOn: saDateOf(sendAt),
    error: "",
  };
}

export function setReminderPaused(
  db: Database,
  id: string,
  paused: boolean,
  now?: string,
): Database {
  return replaceReminder(db, checkReminderPause(db, id, paused, now));
}

export function cancelReminder(db: Database, id: string): Database {
  const reminder = editable(db, id);
  return replaceReminder(db, {
    ...reminder,
    status: "cancelled",
    error: "Cancelled by an admin.",
  });
}

/** The next reminder of a repeating series after `reminder` was sent. */
export function nextInSeries(
  reminder: Reminder,
  now = new Date().toISOString(),
): Reminder | null {
  const sendAt = nextSendAt(reminder, now);
  if (!sendAt) return null;
  return {
    ...reminder,
    id: crypto.randomUUID(),
    sendAt,
    sendOn: saDateOf(sendAt),
    status: "scheduled",
    error: "",
    sentAt: undefined,
    seriesId: reminder.seriesId ?? reminder.id,
    createdAt: new Date().toISOString(),
  };
}

// ───────────────────────────── Versions ─────────────────────────────
//
// An issued document that was edited, or an invoice with payments, goes out
// as a version numbered with a suffix (INV-0002-1, -2…). A version is pending
// until it's emailed or downloaded; until then later changes update it.

export const versionsOf = (db: Database, doc: BusinessDocument) =>
  db.versions
    .filter((v) => v.documentId === doc.id)
    .sort((a, b) => a.version - b.version);

export const latestVersion = (db: Database, doc: BusinessDocument) =>
  versionsOf(db, doc).at(-1);

/** The payments a version shows (invoices of super businesses only). */
const shownPayments = (db: Database, doc: BusinessDocument) =>
  tracksPayments(db, doc) ? paymentsOf(db, doc) : [];

/** The fingerprint of the payments it shows now. */
export const currentPaymentsKey = (db: Database, doc: BusinessDocument) =>
  paymentsKey(shownPayments(db, doc));

/** Whether this version shows the document exactly as it is now. */
const isCurrent = (db: Database, doc: BusinessDocument, v?: InvoiceVersion) =>
  !!v &&
  v.paymentsKey === currentPaymentsKey(db, doc) &&
  v.edits === (doc.edits ?? 0);

/** What the version needs after an edit or a payment change. */
export type VersionPlan =
  | { action: "none" }
  | { action: "remove"; id: string }
  | {
      action: "add" | "update";
      /** The pending version's id (update only). */
      id?: string;
      version: number;
      number: string;
      paymentsKey: string;
      paid: number;
      balance: number;
      edits: number;
    };

/**
 * Whether the version must change to match the document: a new one (none
 * yet, or the latest was already given out), the pending one updated, or
 * the pending one removed (all payments deleted, never edited).
 */
export function planVersion(db: Database, doc: BusinessDocument): VersionPlan {
  if (doc.status !== "issued") return { action: "none" };
  const latest = latestVersion(db, doc);
  const edits = doc.edits ?? 0;
  if (!shownPayments(db, doc).length && !edits)
    return latest && !latest.sentAt
      ? { action: "remove", id: latest.id }
      : { action: "none" };
  if (isCurrent(db, doc, latest)) return { action: "none" };
  const { paid, balance } = amounts(db, doc);
  const fields = {
    paymentsKey: currentPaymentsKey(db, doc),
    paid,
    balance,
    edits,
  };
  if (latest && !latest.sentAt)
    return {
      action: "update",
      id: latest.id,
      version: latest.version,
      number: latest.number,
      ...fields,
    };
  const version = (latest?.version ?? 0) + 1;
  return {
    action: "add",
    version,
    number: `${doc.number}-${version}`,
    ...fields,
  };
}

/** Applies a plan to the records on screen (`saved`: the row as stored). */
export function applyVersion(
  db: Database,
  doc: BusinessDocument,
  plan: VersionPlan,
  saved?: InvoiceVersion,
): Database {
  if (plan.action === "none") return db;
  if (plan.action === "remove")
    return { ...db, versions: db.versions.filter((v) => v.id !== plan.id) };
  const version: InvoiceVersion = saved ?? {
    id: plan.id ?? crypto.randomUUID(),
    documentId: doc.id,
    businessId: doc.businessId,
    version: plan.version,
    number: plan.number,
    paymentsKey: plan.paymentsKey,
    paid: plan.paid,
    balance: plan.balance,
    edits: plan.edits,
    pdfPath: "",
    createdAt: new Date().toISOString(),
  };
  return {
    ...db,
    versions: [...db.versions.filter((v) => v.id !== version.id), version],
  };
}

/**
 * The document as it goes out now: once edited after issue or once payments
 * are recorded, with the version's number (and the payments and balance
 * due, printed below the totals). Otherwise the issued document itself.
 */
export function currentInvoice(
  db: Database,
  doc: BusinessDocument,
): BusinessDocument {
  if (doc.status !== "issued") return doc;
  const payments = shownPayments(db, doc);
  if (!payments.length && !(doc.edits ?? 0)) return doc;
  const plan = planVersion(db, doc);
  const number =
    plan.action === "add" || plan.action === "update"
      ? plan.number
      : (latestVersion(db, doc)?.number ?? doc.number);
  const current: BusinessDocument = {
    ...doc,
    number,
    originalNumber: doc.number,
  };
  if (payments.length) {
    const { paid, balance } = amounts(db, doc);
    current.statement = {
      payments: payments.map((p) => ({ paidOn: p.paidOn, amount: p.amount })),
      paid,
      balance,
    };
  }
  return current;
}

/**
 * The number lists and headings show: an edit gets its number when saved;
 * payments only change it once that version is emailed or downloaded.
 */
export function shownNumber(db: Database, doc: BusinessDocument) {
  const given = versionsOf(db, doc)
    .filter((v) => v.sentAt)
    .at(-1);
  if (doc.status === "issued" && (doc.edits ?? 0) !== (given?.edits ?? 0))
    return currentInvoice(db, doc).number;
  return given?.number ?? doc.number;
}

/** Marks the pending version emailed or downloaded (the demo). */
export function markVersionSent(
  db: Database,
  doc: BusinessDocument,
  at = new Date().toISOString(),
): Database {
  const latest = latestVersion(db, doc);
  if (!latest || latest.sentAt || !isCurrent(db, doc, latest)) return db;
  return {
    ...db,
    versions: db.versions.map((v) =>
      v.id === latest.id ? { ...v, sentAt: at } : v,
    ),
  };
}
