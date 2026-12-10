"use client";
import { useState } from "react";
import Link from "next/link";
import { Mail, Send } from "lucide-react";
import { useData } from "@/components/provider";
import { Badge, Button, Field, Modal } from "@/components/ui";
import {
  amounts,
  canEmail,
  currentInvoice,
  isCancelled,
} from "@/domain/receivables";
import { CcField, ccAddresses, defaultCcFor, type CcValue } from "./cc-field";
import type { BusinessDocument, EmailLog } from "@/domain/types";
import {
  defaultMessage,
  defaultSubject,
  parseRecipients,
  validateSendRequest,
} from "../../supabase/functions/_shared/invoice-email";
import { FormSection } from "@/components/form-layout";

const STATUS: Record<EmailLog["status"], string> = {
  sent: "Sent",
  failed: "Failed",
  demo: "Demo",
};

const when = (iso: string) =>
  new Intl.DateTimeFormat("en-ZA", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(iso));

/**
 * Email an issued invoice or quotation of a super business, and its email
 * history. (Quotations are only sent; reminders are for invoices.)
 */
export function EmailPanel({ doc }: { doc: BusinessDocument }) {
  const { db, sendInvoice, notify, backend } = useData();
  const [form, setForm] = useState<{
    to: string;
    cc: CcValue;
    subject: string;
    message: string;
  } | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [sending, setSending] = useState(false);
  if (!db || !canEmail(db, doc)) return null;
  const kind = doc.kind;
  const business = db.businesses.find((b) => b.id === doc.businessId)!;
  const history = db.emails
    .filter((e) => e.documentId === doc.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const cancelled = isCancelled(db, doc);
  // With payments recorded, the updated invoice goes out (e.g. LCI-0006-1).
  const number = currentInvoice(db, doc).number;
  const ready = !!business.emailFrom.trim();

  function open() {
    const customer = doc.snapshot.customer;
    setErrors([]);
    setForm({
      to: customer.email,
      cc: defaultCcFor(business, customer.email),
      subject: defaultSubject(number, business.name, kind),
      message: defaultMessage({
        number,
        customerName: customer.name,
        contact: customer.contact,
        businessName: business.name,
        total: doc.totals.total,
        balance: amounts(db!, doc).balance,
        kind,
      }),
    });
  }

  async function send() {
    if (!form) return;
    const request = {
      documentId: doc.id,
      to: parseRecipients(form.to),
      cc: ccAddresses(form.cc),
      subject: form.subject,
      message: form.message,
    };
    const problems = validateSendRequest(request);
    setErrors(problems);
    if (problems.length) return;
    setSending(true);
    const log = await sendInvoice(request, "");
    setSending(false);
    if (!log) return;
    if (log.status === "failed")
      notify(`The ${kind} was not sent: ${log.error}`, true);
    else {
      notify(
        log.status === "demo"
          ? "Demo only: recorded, but nothing was emailed."
          : `${kind === "invoice" ? "Invoice" : "Quotation"} sent to ${log.recipients.join(", ")}.`,
      );
      setForm(null);
    }
  }

  return (
    <section className="card email-card" aria-label="Email">
      <div className="payments-head">
        <h2>Email</h2>
        {!cancelled && (
          <Button disabled={!ready || business.archived} onClick={open}>
            <Send size={16} />
            Send {kind}
          </Button>
        )}
      </div>
      {!ready && (
        <p className="email-note">
          Set <strong>Send invoices from</strong> in{" "}
          <Link href={`/businesses/${business.id}/settings`}>
            business settings
          </Link>{" "}
          to email this {kind}.
        </p>
      )}
      {history.length ? (
        <ul className="email-history">
          {history.map((e) => (
            <li key={e.id}>
              <Mail size={16} />
              <span>
                <strong>{e.subject}</strong>
                <small>
                  {when(e.createdAt)}
                  {e.invoiceNumber && ` · ${e.invoiceNumber}`} · to{" "}
                  {e.recipients.join(", ")}
                  {e.cc.length > 0 && ` · cc ${e.cc.join(", ")}`}
                </small>
                {e.error && <small className="email-error">{e.error}</small>}
                {e.sentCopy === "saved" && (
                  <small className="email-copy">Copy saved in Sent</small>
                )}
                {e.sentCopy === "failed" && (
                  <small className="email-copy-failed">
                    Sent, but not copied to the Sent folder: {e.sentCopyError}
                  </small>
                )}
              </span>
              <Badge status={`email-${e.status}`} label={STATUS[e.status]} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted email-note">Not emailed yet.</p>
      )}
      <Modal
        open={!!form}
        onOpenChange={(v) => !v && setForm(null)}
        title={`Email ${kind} ${number}`}
        description={`From ${business.name} <${business.emailFrom}>. Replies go to ${business.email.trim() || business.emailFrom}. The PDF is attached.`}
        medium
      >
        {form && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
          >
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
              <Field label="Message">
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
                Browser-only demo: sending is recorded but no email is
                delivered.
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
                Cancel
              </Button>
              <Button type="submit" disabled={sending}>
                <Send size={16} />
                {sending ? "Sending…" : "Send"}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </section>
  );
}
