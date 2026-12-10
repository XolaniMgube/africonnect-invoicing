"use client";
import { useState } from "react";
import { BellRing, Pause, Pencil, Play, Send, X } from "lucide-react";
import { useData } from "@/components/provider";
import { Badge, Button, Field, Modal } from "@/components/ui";
import { Select } from "@/components/select";
import { FormSection } from "@/components/form-layout";
import { DatePicker } from "@/components/date-picker";
import { dateLabel } from "@/domain/documents";
import {
  REMINDER_LABELS,
  REPEAT_CHOICES,
  activeReminder,
  amounts,
  currentInvoice,
  isCancelled,
  repeatValue,
  saToday,
  supersededBy,
  tracksPayments,
  wasEmailed,
  type ReminderChanges,
} from "@/domain/receivables";
import type { BusinessDocument, Reminder } from "@/domain/types";
import { CcField, ccAddresses, defaultCcFor, type CcValue } from "./cc-field";
import {
  defaultReminderMessage,
  defaultReminderSubject,
  parseRecipients,
  validateSendRequest,
} from "../../supabase/functions/_shared/invoice-email";
import {
  SEND_TIME,
  addDays,
  describeRepeat,
  firstSendAt,
  saDateOf,
  type RepeatKind,
} from "../../supabase/functions/_shared/working-days";

/** A new reminder starts this many days after the day it's set (changeable). */
const DEFAULT_START_DAYS = 7;

type Form = {
  /** Set when editing the active reminder. */
  id?: string;
  startDate: string;
  repeat: string;
  to: string;
  cc: CcValue;
  subject: string;
  message: string;
};

const clock = new Intl.DateTimeFormat("en-ZA", {
  timeZone: "Africa/Johannesburg",
  hour: "2-digit",
  minute: "2-digit",
});

/** e.g. "5 Dec 2026 at 08:00" (South African time). */
export const whenLabel = (iso: string) =>
  `${dateLabel(saDateOf(iso))} at ${clock.format(new Date(iso))}`;

const repeatLabel = (r: Pick<Reminder, "repeatKind" | "repeatEvery">) =>
  r.repeatKind === "none"
    ? "No repeat"
    : describeRepeat(r.repeatKind, r.repeatEvery);

/** "working_days:3" → kind and interval (older choices included). */
function parseRepeat(value: string): {
  repeatKind: RepeatKind;
  repeatEvery?: number;
} {
  if (value === "none") return { repeatKind: "none" };
  const [kind, every] = value.split(":");
  return { repeatKind: kind as RepeatKind, repeatEvery: Number(every) };
}

/**
 * Payment reminders for an issued invoice of a super business, shown once
 * the invoice has been emailed. An invoice has one reminder at a time: it
 * can be edited, paused, resumed, sent now or cancelled, and a new one set
 * once it's finished. Everyone who can see the invoice sees them; only
 * Admins change them.
 */
export function RemindersPanel({ doc }: { doc: BusinessDocument }) {
  const {
    db,
    employee,
    scheduleReminder,
    updateReminder,
    setReminderPaused,
    cancelReminder,
    sendReminderNow,
    notify,
    backend,
  } = useData();
  const [form, setForm] = useState<Form | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState("");
  if (!db || !tracksPayments(db, doc) || supersededBy(db, doc)) return null;
  const reminders = db.reminders
    .filter((r) => r.documentId === doc.id)
    .sort((a, b) => b.sendAt.localeCompare(a.sendAt));
  // Reminders follow up an emailed invoice.
  if (!wasEmailed(db, doc) && !reminders.length) return null;
  const admin = employee?.role === "admin";
  const business = db.businesses.find((b) => b.id === doc.businessId)!;
  const active = activeReminder(db, doc);
  const history = reminders.filter((r) => r.id !== active?.id);
  const owing =
    !isCancelled(db, doc) && amounts(db, doc).balance > 0 && !business.archived;
  const today = saToday();

  function openNew() {
    const customer = doc.snapshot.customer;
    // The number it goes out with now (updated once payments are recorded).
    const number = currentInvoice(db!, doc).number;
    setErrors([]);
    setForm({
      startDate: addDays(today, DEFAULT_START_DAYS),
      repeat: "none",
      to: customer.email,
      cc: defaultCcFor(business, customer.email),
      subject: defaultReminderSubject(number, business.name),
      message: defaultReminderMessage({
        number,
        customerName: customer.name,
        contact: customer.contact,
        businessName: business.name,
      }),
    });
  }

  function openEdit(r: Reminder) {
    setErrors([]);
    setForm({
      id: r.id,
      startDate: r.sendOn,
      repeat: repeatValue(r.repeatKind, r.repeatEvery),
      to: r.recipients.join(", "),
      cc: { chips: r.cc, draft: "" },
      subject: r.subject,
      message: r.message,
    });
  }

  async function save() {
    if (!form) return;
    const repeat = parseRepeat(form.repeat);
    // Editing without moving the date keeps the time it was due.
    const unchanged =
      active &&
      form.id === active.id &&
      form.startDate === active.sendOn &&
      repeat.repeatKind === active.repeatKind;
    const changes: ReminderChanges = {
      ...repeat,
      sendAt: unchanged
        ? active.sendAt
        : firstSendAt(form.startDate, repeat.repeatKind),
      recipients: parseRecipients(form.to),
      cc: ccAddresses(form.cc),
      subject: form.subject,
      message: form.message,
    };
    const problems = validateSendRequest({
      documentId: doc.id,
      to: changes.recipients,
      cc: changes.cc,
      subject: changes.subject,
      message: changes.message,
    });
    if (!form.startDate || form.startDate < today)
      problems.push("Choose today or a later date.");
    setErrors(problems);
    if (problems.length) return;
    setBusy("save");
    const when = whenLabel(changes.sendAt);
    const saved = form.id
      ? await updateReminder(form.id, changes, `Reminder updated: ${when}.`)
      : await scheduleReminder(
          { ...changes, id: crypto.randomUUID(), documentId: doc.id },
          `Reminder set for ${when}.`,
        );
    setBusy("");
    if (saved) setForm(null);
  }

  async function sendNow(r: Reminder) {
    if (!confirm("Send this reminder now instead of at its time?")) return;
    setBusy(r.id);
    const result = await sendReminderNow(r.id, "");
    setBusy("");
    if (!result) return;
    const { reminder, log } = result;
    if (reminder.status === "sent")
      notify(
        log?.status === "demo"
          ? "Demo only: recorded, but nothing was emailed."
          : `Reminder sent to ${reminder.recipients.join(", ")}.`,
      );
    else notify(reminder.error || "The reminder was not sent.", true);
  }

  async function togglePause(r: Reminder) {
    setBusy(r.id);
    const paused = r.status === "scheduled";
    const saved = await setReminderPaused(
      r.id,
      paused,
      paused ? "Reminder paused." : "",
    );
    setBusy("");
    if (saved && !paused)
      notify(`Reminder resumed: next on ${whenLabel(saved.sendAt)}.`);
  }

  const choices = [...REPEAT_CHOICES];
  // An older reminder may use a repeat no longer offered: keep it selectable.
  if (form && !choices.some((c) => c.value === form.repeat)) {
    const { repeatKind, repeatEvery } = parseRepeat(form.repeat);
    choices.push({
      value: form.repeat,
      label: describeRepeat(repeatKind, repeatEvery),
      kind: repeatKind,
      every: repeatEvery,
    });
  }

  return (
    <section className="card email-card" aria-label="Reminders">
      <div className="payments-head">
        <h2>Reminders</h2>
        {admin && owing && !active && (
          <Button
            variant="secondary"
            disabled={!business.emailFrom || !!busy}
            onClick={openNew}
          >
            <BellRing size={16} />
            Set reminder
          </Button>
        )}
      </div>
      <p className="email-note">
        Reminders go out at {SEND_TIME} (South African time) from{" "}
        {business.emailFrom || "the business’s mailbox"}, with the invoice as it
        is then: any payments recorded are listed, with the balance due. They
        stop by themselves once the invoice is paid or cancelled.
      </p>
      {active ? (
        <div className="reminder-active" aria-label="Current reminder">
          <div className="reminder-active-head">
            <strong>
              {active.status === "paused" ? "Paused · was due " : "Next: "}
              {whenLabel(active.sendAt)}
            </strong>
            <Badge
              status={`reminder-${active.status}`}
              label={REMINDER_LABELS[active.status]}
            />
          </div>
          <small>{repeatLabel(active)}</small>
          <small>
            to {active.recipients.join(", ")}
            {active.cc.length > 0 && ` · cc ${active.cc.join(", ")}`}
          </small>
          <small>{active.subject}</small>
          {active.error && (
            <small className="email-error">{active.error}</small>
          )}
          {admin && active.status !== "sending" && (
            <div className="reminder-buttons">
              <Button
                variant="secondary"
                disabled={!!busy}
                onClick={() => openEdit(active)}
              >
                <Pencil size={15} />
                Edit
              </Button>
              <Button
                variant="secondary"
                disabled={!!busy}
                onClick={() => void togglePause(active)}
              >
                {active.status === "paused" ? (
                  <Play size={15} />
                ) : (
                  <Pause size={15} />
                )}
                {active.status === "paused" ? "Resume" : "Pause"}
              </Button>
              {active.status === "scheduled" && (
                <Button
                  variant="secondary"
                  disabled={!!busy}
                  onClick={() => void sendNow(active)}
                >
                  <Send size={15} />
                  Send now
                </Button>
              )}
              <Button
                variant="secondary"
                disabled={!!busy}
                onClick={() => {
                  if (
                    confirm(
                      active.repeatKind === "none"
                        ? "Cancel this reminder?"
                        : "Cancel this reminder? This also stops the repeat.",
                    )
                  )
                    void cancelReminder(active.id, "Reminder cancelled.");
                }}
              >
                <X size={15} />
                Cancel reminder
              </Button>
            </div>
          )}
        </div>
      ) : (
        <p className="muted email-note">No reminder set.</p>
      )}
      {history.length > 0 && (
        <ul className="email-history" aria-label="Earlier reminders">
          {history.map((r) => (
            <li key={r.id}>
              <BellRing size={16} />
              <span>
                <strong>
                  {whenLabel(r.sentAt ?? r.sendAt)} · {r.subject}
                </strong>
                <small>
                  to {r.recipients.join(", ")}
                  {r.cc.length > 0 && ` · cc ${r.cc.join(", ")}`}
                </small>
                {r.error && (
                  <small className={r.status === "failed" ? "email-error" : ""}>
                    {r.error}
                  </small>
                )}
              </span>
              <Badge
                status={`reminder-${r.status}`}
                label={REMINDER_LABELS[r.status]}
              />
            </li>
          ))}
        </ul>
      )}
      <Modal
        open={!!form}
        onOpenChange={(v) => !v && setForm(null)}
        title={
          form?.id
            ? `Edit the reminder for ${doc.number}`
            : `Set a reminder for ${doc.number}`
        }
        description={`Sent at ${SEND_TIME} on the start date from ${business.name} <${business.emailFrom}>, with the invoice as it is then (payments and balance due).`}
        medium
      >
        {form && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <FormSection title="Schedule">
              <div className="form-cols">
                <Field
                  size="md"
                  label={form.id ? "Next reminder on" : "Start date"}
                  hint={`Sent at ${SEND_TIME}. New reminders start ${DEFAULT_START_DAYS} days from today; change it if you like. If ${SEND_TIME} has passed today, it goes within 5 minutes.`}
                >
                  <DatePicker
                    min={today}
                    value={form.startDate}
                    onChange={(startDate) => setForm({ ...form, startDate })}
                  />
                </Field>
                <Field
                  label="Repeat"
                  size="md"
                  hint="Working days skip weekends and South African public holidays."
                >
                  <Select
                    value={form.repeat}
                    onChange={(repeat) => setForm({ ...form, repeat })}
                    options={choices}
                  />
                </Field>
              </div>
            </FormSection>
            <FormSection title="Recipients">
              <div className="form-cols">
                <Field
                  label="To"
                  size="md"
                  hint="Separate several addresses with commas."
                >
                  <input
                    value={form.to}
                    onChange={(e) => setForm({ ...form, to: e.target.value })}
                  />
                </Field>
                <CcField
                  value={form.cc}
                  onChange={(cc) => setForm({ ...form, cc })}
                />
              </div>
            </FormSection>
            <FormSection title="Message">
              <Field label="Subject">
                <input
                  maxLength={200}
                  value={form.subject}
                  onChange={(e) =>
                    setForm({ ...form, subject: e.target.value })
                  }
                />
              </Field>
              <Field
                label="Message"
                hint="The balance due and due date on the sending day are added below your message. If payments were recorded, the updated invoice number replaces the original."
              >
                <textarea
                  rows={8}
                  maxLength={5000}
                  value={form.message}
                  onChange={(e) =>
                    setForm({ ...form, message: e.target.value })
                  }
                />
              </Field>
            </FormSection>
            {backend === "local" && (
              <p className="email-note">
                Browser-only demo: reminders are recorded but never emailed.
              </p>
            )}
            {errors.length > 0 && (
              <div className="form-error" role="alert">
                <ul>
                  {errors.map((e) => (
                    <li key={e}>{e}</li>
                  ))}
                </ul>
              </div>
            )}
            <div className="dialog-actions">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setForm(null)}
              >
                Close
              </Button>
              <Button type="submit" disabled={!!busy}>
                <BellRing size={16} />
                {busy === "save"
                  ? "Saving…"
                  : form.id
                    ? "Save changes"
                    : "Set reminder"}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </section>
  );
}
