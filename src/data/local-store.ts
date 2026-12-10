/**
 * Browser-only backend: records in localStorage, demo sign-in in
 * sessionStorage. Behaves exactly like the original prototype. Not secure.
 */
import type { Store } from "./store";
import {
  loadDatabase,
  persistDatabase,
  removeBusiness,
  removeDocument,
  removeRecord,
  setAccess,
  setRole,
  setSuper,
  upsertBusiness,
  upsertRecord,
} from "./repository";
import { convertQuotation, saveDocument } from "../domain/documents";
import {
  applyVersion,
  currentInvoice,
  latestVersion,
  markVersionSent,
  nextInSeries,
  planVersion,
  cancelReminder,
  scheduleReminder,
  setReminderPaused,
  updateReminder,
  checkMailSettings,
  checkSend,
  cancelInvoice,
  deletePayment,
  recordPayment,
  restoreInvoice,
  setDueDate,
} from "../domain/receivables";
import { getSession, login, logout } from "./session";
import type { BusinessDocument, Database, EmailLog } from "../domain/types";
import { withNumber } from "../../supabase/functions/_shared/invoice-email";

/**
 * The demo's "send": records the email as "demo" (nothing is delivered),
 * with the invoice as it goes out now (updated number once payments exist),
 * and marks that version sent, as the Edge Functions do.
 */
function demoSend(
  db: Database,
  doc: BusinessDocument,
  email: Pick<EmailLog, "kind" | "recipients" | "cc" | "subject">,
) {
  const synced = applyVersion(db, doc, planVersion(db, doc));
  const number = currentInvoice(synced, doc).number;
  const log: EmailLog = {
    ...email,
    id: crypto.randomUUID(),
    documentId: doc.id,
    businessId: doc.businessId,
    subject: withNumber(email.subject.trim(), doc.number, number),
    status: "demo",
    error: "",
    invoiceNumber: number,
    // The demo sends nothing, so there's no copy in a Sent folder.
    sentCopy: "",
    sentCopyError: "",
    createdAt: new Date().toISOString(),
  };
  return {
    log,
    db: markVersionSent({ ...synced, emails: [...synced.emails, log] }, doc),
  };
}

const found = <T extends { id: string }>(records: T[], id: string) => {
  const record = records.find((r) => r.id === id);
  if (!record) throw new Error("This record no longer exists.");
  return record;
};

export function createLocalStore(): Store {
  return {
    backend: "local",
    async currentEmployee() {
      return getSession();
    },
    onAuthChange() {
      return () => {};
    },
    async signIn(email, password) {
      return login(email, password);
    },
    async signOut() {
      logout();
    },
    async load() {
      return loadDatabase(localStorage);
    },
    async saveBusiness(db, business) {
      const next = persistDatabase(localStorage, upsertBusiness(db, business));
      return found(next.businesses, business.id);
    },
    async setBusinessArchived(db, id, archived) {
      const current = found(db.businesses, id);
      const next = persistDatabase(
        localStorage,
        upsertBusiness(db, { ...current, archived }),
      );
      return found(next.businesses, id);
    },
    async setBusinessSuper(db, id, isSuper) {
      const next = persistDatabase(localStorage, setSuper(db, id, isSuper));
      return found(next.businesses, id);
    },
    async setEmployeeRole(db, userId, role) {
      const next = persistDatabase(localStorage, setRole(db, userId, role));
      return found(next.employees, userId);
    },
    async setBusinessAccess(db, businessId, userId, granted) {
      persistDatabase(localStorage, setAccess(db, businessId, userId, granted));
    },
    async recordPayment(db, payment) {
      const next = persistDatabase(localStorage, recordPayment(db, payment));
      return found(next.payments, payment.id);
    },
    async deletePayment(db, id) {
      persistDatabase(localStorage, deletePayment(db, id));
    },
    async setDueDate(db, documentId, dueDate) {
      const next = persistDatabase(
        localStorage,
        setDueDate(db, documentId, dueDate),
      );
      return next.tracking.find((t) => t.documentId === documentId)!;
    },
    async setInvoiceCancelled(db, documentId, cancelled, reason) {
      const next = persistDatabase(
        localStorage,
        cancelled
          ? cancelInvoice(db, documentId, reason)
          : restoreInvoice(db, documentId),
      );
      return next.tracking.find((t) => t.documentId === documentId)!;
    },
    async sendInvoice(db, request) {
      // The browser-only demo has no email service: it records the attempt
      // as "demo" and delivers nothing.
      const doc = checkSend(db, request);
      const sent = demoSend(db, doc, {
        kind: "invoice",
        recipients: request.to,
        cc: request.cc,
        subject: request.subject,
      });
      persistDatabase(localStorage, sent.db);
      return sent.log;
    },
    async updateReminder(db, id, changes) {
      const next = persistDatabase(
        localStorage,
        updateReminder(db, id, changes),
      );
      return found(next.reminders, id);
    },
    async setReminderPaused(db, id, paused) {
      const next = persistDatabase(
        localStorage,
        setReminderPaused(db, id, paused),
      );
      return found(next.reminders, id);
    },
    async syncInvoiceVersion(db, documentId) {
      const doc = found(db.documents, documentId);
      const plan = planVersion(db, doc);
      if (plan.action === "none") return {};
      const next = persistDatabase(localStorage, applyVersion(db, doc, plan));
      if (plan.action === "remove") return { removed: plan.id };
      return {
        saved: next.versions.find(
          (v) => v.documentId === doc.id && v.version === plan.version,
        )!,
      };
    },
    async markDownloaded(db, documentId) {
      const doc = found(db.documents, documentId);
      const next = persistDatabase(
        localStorage,
        markVersionSent(applyVersion(db, doc, planVersion(db, doc)), doc),
      );
      const latest = latestVersion(next, doc);
      return latest?.sentAt ? latest : null;
    },
    async versionsFor(_db, documentId) {
      return loadDatabase(localStorage).versions.filter(
        (v) => v.documentId === documentId,
      );
    },
    async scheduleReminder(db, input) {
      const next = persistDatabase(localStorage, scheduleReminder(db, input));
      return found(next.reminders, input.id);
    },
    async cancelReminder(db, id) {
      const next = persistDatabase(localStorage, cancelReminder(db, id));
      return found(next.reminders, id);
    },
    async sendReminderNow(db, id) {
      // The browser-only demo records it as sent ("Demo" in the email
      // history); nothing is emailed.
      const reminder = found(db.reminders, id);
      if (reminder.status !== "scheduled")
        throw new Error("This reminder is no longer scheduled.");
      const result = demoSend(db, found(db.documents, reminder.documentId), {
        kind: "reminder",
        recipients: reminder.recipients,
        cc: reminder.cc,
        subject: reminder.subject,
      });
      const { log } = result;
      const sent = {
        ...reminder,
        status: "sent" as const,
        sentAt: log.createdAt,
      };
      // A repeating reminder schedules its next one (as the send function does).
      const next = nextInSeries(sent);
      persistDatabase(localStorage, {
        ...result.db,
        reminders: [
          ...result.db.reminders.map((r) => (r.id === id ? sent : r)),
          ...(next ? [next] : []),
        ],
      });
      return { reminder: sent, log, next };
    },
    async saveMailSettings(db, settings) {
      checkMailSettings(db, settings);
      // The demo never stores a password: there's nothing to send with.
      const saved = {
        businessId: settings.businessId,
        host: settings.host.trim().toLowerCase(),
        port: settings.port,
        username: settings.username.trim(),
        updatedAt: new Date().toISOString(),
      };
      persistDatabase(localStorage, {
        ...db,
        mailSettings: [
          ...db.mailSettings.filter(
            (m) => m.businessId !== settings.businessId,
          ),
          saved,
        ],
      });
      return saved;
    },
    async sendTestEmail() {
      throw new Error(
        "The browser-only demo can’t send email. Test from the Supabase version of the app.",
      );
    },
    async saveCustomer(db, customer) {
      const next = persistDatabase(
        localStorage,
        upsertRecord(db, "customers", customer),
      );
      return found(next.customers, customer.id);
    },
    async saveItem(db, item) {
      const next = persistDatabase(
        localStorage,
        upsertRecord(db, "items", item),
      );
      return found(next.items, item.id);
    },
    async deleteCustomer(db, id) {
      persistDatabase(localStorage, removeRecord(db, "customers", id));
    },
    async deleteItem(db, id) {
      persistDatabase(localStorage, removeRecord(db, "items", id));
    },
    async deleteDocument(db, id) {
      persistDatabase(localStorage, removeDocument(db, id));
    },
    async deleteBusiness(db, id) {
      persistDatabase(localStorage, removeBusiness(db, id));
    },
    async saveDocument(db, doc, issue) {
      const next = persistDatabase(localStorage, saveDocument(db, doc, issue));
      return found(next.documents, doc.id);
    },
    async convertQuotation(db, quotationId) {
      const result = convertQuotation(db, quotationId);
      const next = persistDatabase(localStorage, result.db);
      return found(next.documents, result.invoiceId);
    },
    async uploadLogo(_businessId, file) {
      // Stored inline as a data URL, like the original prototype.
      return new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = () => reject(new Error("The logo could not be read."));
        reader.readAsDataURL(file);
      });
    },
  };
}
