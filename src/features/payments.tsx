"use client";
import { useEffect, useRef, useState } from "react";
import {
  Ban,
  CalendarDays,
  Check,
  Plus,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { useData } from "@/components/provider";
import { Badge, Button, Field, Modal } from "@/components/ui";
import { Select } from "@/components/select";
import { DatePicker } from "@/components/date-picker";
import { dateLabel, money, today } from "@/domain/documents";
import {
  PAYMENT_METHODS,
  STATUS_LABELS,
  amounts,
  dueDateOf,
  invoiceStatus,
  isCancelled,
  paymentsOf,
  supersededBy,
  tracksPayments,
  planVersion,
} from "@/domain/receivables";
import type { BusinessDocument, Database, PaymentMethod } from "@/domain/types";

/** Draft / Issued / Paid / Overdue … for any document. */
export function StatusBadge({
  db,
  doc,
}: {
  db: Database;
  doc: BusinessDocument;
}) {
  const status = invoiceStatus(db, doc);
  return <Badge status={status} label={STATUS_LABELS[status]} />;
}

const methodLabel = (id: PaymentMethod) =>
  PAYMENT_METHODS.find((m) => m.id === id)?.label ?? id;

/**
 * The due date, and payments and cancelling, for an issued invoice of a
 * super business (two cards). Nothing here changes the invoice itself or its PDF.
 */
export function PaymentsPanel({ doc }: { doc: BusinessDocument }) {
  const {
    db,
    recordPayment,
    deletePayment,
    setDueDate,
    setInvoiceCancelled,
    syncInvoiceVersion,
  } = useData();
  const [busy, setBusy] = useState(false);
  // The document's version (edits, payments and balance) is saved after
  // every change; if that didn't happen (an error, or changes made before
  // versions existed), it's saved when the document is opened.
  const plan = db ? planVersion(db, doc) : { action: "none" as const };
  const pending =
    plan.action === "none"
      ? ""
      : plan.action === "remove"
        ? `remove:${plan.id}`
        : `${plan.action}:${plan.paymentsKey}:${plan.edits}`;
  const tried = useRef("");
  useEffect(() => {
    if (!pending || busy || tried.current === pending) return;
    tried.current = pending;
    void syncInvoiceVersion(doc.id);
  }, [pending, busy, doc.id, syncInvoiceVersion]);
  const [due, setDue] = useState("");
  const [changingDue, setChangingDue] = useState(false);
  const dueForm = useRef<HTMLFormElement>(null);
  // Straight into the date field when changing it.
  useEffect(() => {
    if (changingDue) dueForm.current?.querySelector("input")?.focus();
  }, [changingDue]);
  const [form, setForm] = useState<{
    amount: string;
    paidOn: string;
    method: PaymentMethod;
    reference: string;
  } | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState("");
  if (!db || !tracksPayments(db, doc) || supersededBy(db, doc)) return null;
  const { paid, balance } = amounts(db, doc);
  const payments = paymentsOf(db, doc);
  const dueDate = dueDateOf(db, doc);
  const cancelled = isCancelled(db, doc);
  const tracking = db.tracking.find((t) => t.documentId === doc.id);
  const business = db.businesses.find((b) => b.id === doc.businessId);
  const locked = !!business?.archived || busy;

  async function act(action: () => Promise<unknown>) {
    setBusy(true);
    const result = await action();
    setBusy(false);
    return result;
  }

  const amount = form && form.amount !== "" ? Number(form.amount) : NaN;
  const amountOk = amount > 0 && amount <= balance + 0.001;

  return (
    <>
      {/* The due date, on its own and changed only after asking to. */}
      {!cancelled && (
        <section className="card due-card" aria-label="Due date">
          <div className="due-card-row">
            <div className="due-card-current">
              <h2>Due date</h2>
              <strong>{dateLabel(dueDate)}</strong>
            </div>
            {changingDue ? (
              <form
                ref={dueForm}
                className="due-card-edit"
                onKeyDown={(e) => {
                  if (e.key === "Escape") setChangingDue(false);
                }}
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!due || due === dueDate) return;
                  const saved = await act(() =>
                    setDueDate(doc.id, due, "Due date updated."),
                  );
                  if (saved) setChangingDue(false);
                }}
              >
                <DatePicker
                  aria-label="New due date"
                  required
                  min={doc.date}
                  value={due}
                  disabled={locked}
                  onChange={setDue}
                />
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setChangingDue(false)}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={locked || !due || due === dueDate}
                >
                  <Check size={16} />
                  Save due date
                </Button>
              </form>
            ) : (
              <Button
                variant="secondary"
                disabled={locked}
                onClick={() => {
                  setDue(dueDate);
                  setChangingDue(true);
                }}
              >
                <CalendarDays size={16} />
                Change due date
              </Button>
            )}
          </div>
          <p className="due-card-hint">
            Used for Overdue and reminders. The invoice keeps the due date it
            was issued with.
          </p>
        </section>
      )}

      <section className="card payments-card" aria-label="Payments">
        <div className="payments-head">
          <h2>Payments</h2>
          <StatusBadge db={db} doc={doc} />
        </div>
        <div className="payments-summary">
          <div>
            <span>Total</span>
            <strong>{money(doc.totals.total)}</strong>
          </div>
          <div>
            <span>Paid</span>
            <strong>{money(paid)}</strong>
          </div>
          <div>
            <span>Balance due</span>
            <strong>{money(balance)}</strong>
          </div>
        </div>

        {cancelled ? (
          <div className="info-note payments-cancelled">
            <Ban size={18} />
            <span>
              Cancelled
              {tracking?.cancelledAt &&
                ` on ${dateLabel(tracking.cancelledAt.slice(0, 10))}`}
              {tracking?.cancelReason && `: ${tracking.cancelReason}`}. It no
              longer counts as money owed.
            </span>
            <Button
              variant="secondary"
              disabled={locked}
              onClick={() =>
                void act(() =>
                  setInvoiceCancelled(doc.id, false, "", "Invoice restored."),
                )
              }
            >
              <RotateCcw size={16} />
              Restore
            </Button>
          </div>
        ) : (
          <>
            {payments.length > 0 && (
              <table className="payments-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Method</th>
                    <th>Reference</th>
                    <th className="numeric">Amount</th>
                    <th aria-label="Actions" />
                  </tr>
                </thead>
                <tbody>
                  {payments.map((p) => (
                    <tr key={p.id}>
                      <td>{dateLabel(p.paidOn)}</td>
                      <td>{methodLabel(p.method)}</td>
                      <td>{p.reference || "—"}</td>
                      <td className="numeric">{money(p.amount)}</td>
                      <td>
                        <button
                          className="icon-btn"
                          disabled={locked}
                          aria-label={`Delete payment of ${money(p.amount)} on ${dateLabel(p.paidOn)}`}
                          onClick={() => {
                            if (
                              confirm(
                                `Delete the payment of ${money(p.amount)}? Use this only to correct a mistake.`,
                              )
                            )
                              void act(() =>
                                deletePayment(p.id, "Payment deleted."),
                              );
                          }}
                        >
                          <Trash2 size={16} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {(balance > 0 || payments.length === 0) && (
              <div className="payments-actions">
                {balance > 0 && (
                  <Button
                    variant="secondary"
                    disabled={locked}
                    onClick={() =>
                      setForm({
                        amount: "",
                        paidOn: today(),
                        method: "eft",
                        reference: "",
                      })
                    }
                  >
                    <Plus size={16} />
                    Record payment
                  </Button>
                )}
                {payments.length === 0 && (
                  <Button
                    variant="secondary"
                    disabled={locked}
                    onClick={() => setCancelling(true)}
                  >
                    <Ban size={16} />
                    Cancel invoice
                  </Button>
                )}
              </div>
            )}
          </>
        )}
      </section>

      {/* Recording a payment: nothing is filled in for you but the date. */}
      <Modal
        open={!!form}
        onOpenChange={(open) => {
          if (!open) setForm(null);
        }}
        title="Record a payment"
        description={`Balance due: ${money(balance)}`}
      >
        {form && (
          <form
            className="payment-dialog"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!amountOk) return;
              const saved = await act(() =>
                recordPayment(
                  {
                    id: crypto.randomUUID(),
                    documentId: doc.id,
                    amount,
                    paidOn: form.paidOn,
                    method: form.method,
                    reference: form.reference,
                  },
                  "Payment recorded.",
                ),
              );
              if (saved) setForm(null);
            }}
          >
            <div className="payment-amount">
              <Field label="Amount (R)">
                <input
                  type="number"
                  required
                  min="0.01"
                  max={balance}
                  step="0.01"
                  inputMode="decimal"
                  value={form.amount}
                  onChange={(e) => setForm({ ...form, amount: e.target.value })}
                />
              </Field>
              <Button
                type="button"
                variant="ghost"
                onClick={() => setForm({ ...form, amount: String(balance) })}
              >
                Full balance ({money(balance)})
              </Button>
            </div>
            <div className="form-grid">
              <Field label="Date received">
                <DatePicker
                  required
                  max={today()}
                  value={form.paidOn}
                  onChange={(paidOn) => setForm({ ...form, paidOn })}
                />
              </Field>
              <Field label="Method">
                <Select
                  value={form.method}
                  onChange={(method) =>
                    setForm({ ...form, method: method as PaymentMethod })
                  }
                  options={PAYMENT_METHODS.map((m) => ({
                    value: m.id,
                    label: m.label,
                  }))}
                />
              </Field>
            </div>
            <Field label="Reference (optional)">
              <input
                maxLength={200}
                value={form.reference}
                onChange={(e) =>
                  setForm({ ...form, reference: e.target.value })
                }
              />
            </Field>
            <div className="dialog-actions">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setForm(null)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={locked || !amountOk}>
                <Check size={16} />
                {busy
                  ? "Saving…"
                  : amountOk
                    ? `Record ${money(amount)}`
                    : "Record payment"}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      <Modal
        open={cancelling}
        onOpenChange={setCancelling}
        title="Cancel this invoice?"
        description="It stays on record with its number but no longer counts as money owed. You can restore it later."
      >
        <Field label="Reason (optional)">
          <textarea
            rows={3}
            maxLength={500}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </Field>
        <div className="dialog-actions">
          <Button variant="secondary" onClick={() => setCancelling(false)}>
            Keep invoice
          </Button>
          <Button
            variant="danger"
            disabled={busy}
            onClick={async () => {
              const saved = await act(() =>
                setInvoiceCancelled(doc.id, true, reason, "Invoice cancelled."),
              );
              if (saved) {
                setCancelling(false);
                setReason("");
              }
            }}
          >
            Cancel invoice
          </Button>
        </div>
      </Modal>
    </>
  );
}
