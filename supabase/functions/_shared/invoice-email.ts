/**
 * Invoice and quotation emails: recipient checks, default wording and the
 * email body.
 * Plain TypeScript with no imports, shared by the app (default wording,
 * validation before sending), the tests and the `send-invoice` Edge Function.
 */

export type SendRequest = {
  documentId: string;
  to: string[];
  cc: string[];
  subject: string;
  message: string;
};

export const MAX_RECIPIENTS = 10;
const EMAIL = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]{2,}$/;

export const isEmail = (value: string) => EMAIL.test(value.trim());

/** "a@x.co.za, b@y.com; c@z.com" → unique, trimmed addresses. */
export function parseRecipients(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of text.split(/[\s,;]+/)) {
    const email = part.trim();
    if (email && !seen.has(email.toLowerCase())) {
      seen.add(email.toLowerCase());
      out.push(email);
    }
  }
  return out;
}

export function validateSendRequest(request: SendRequest): string[] {
  const errors: string[] = [];
  if (!request.to.length) errors.push("Add at least one recipient.");
  const all = [...request.to, ...request.cc];
  const bad = all.filter((e) => !isEmail(e));
  if (bad.length)
    errors.push(`Check these email addresses: ${bad.join(", ")}.`);
  if (all.length > MAX_RECIPIENTS)
    errors.push(`Send to at most ${MAX_RECIPIENTS} addresses at a time.`);
  if (!request.subject.trim()) errors.push("Add a subject.");
  if (request.subject.length > 200)
    errors.push("Keep the subject to 200 characters or fewer.");
  if (request.message.length > 5000)
    errors.push("Keep the message to 5,000 characters or fewer.");
  return errors;
}

export const rand = (value: number) =>
  new Intl.NumberFormat("en-ZA", { style: "currency", currency: "ZAR" }).format(
    value,
  );

export type DocumentKind = "invoice" | "quotation";
const KIND_WORD: Record<DocumentKind, string> = {
  invoice: "Invoice",
  quotation: "Quotation",
};

export function defaultSubject(
  number: string,
  businessName: string,
  kind: DocumentKind = "invoice",
) {
  return `${KIND_WORD[kind]} ${number} from ${businessName}`;
}

export function defaultMessage(details: {
  number: string;
  customerName: string;
  contact: string;
  businessName: string;
  total: number;
  balance: number;
  kind?: DocumentKind;
}) {
  if (details.kind === "quotation")
    return `Good day ${details.contact || details.customerName},

Please find attached quotation ${details.number} for ${rand(details.total)}.

Kind regards,
${details.businessName}`;
  const owing =
    details.balance < details.total
      ? `${rand(details.total)}, of which ${rand(details.balance)} is still due`
      : rand(details.total);
  return `Good day ${details.contact || details.customerName},

Please find attached invoice ${details.number} for ${owing}.

Kind regards,
${details.businessName}`;
}

export function defaultReminderSubject(number: string, businessName: string) {
  return `Reminder: invoice ${number} from ${businessName}`;
}

/** No amounts here: the balance on the day it's sent is added below it. */
export function defaultReminderMessage(details: {
  number: string;
  customerName: string;
  contact: string;
  businessName: string;
}) {
  return `Good day ${details.contact || details.customerName},

This is a friendly reminder that invoice ${details.number} still has a balance due. The amount and due date are below, and the invoice is attached.

If you’ve already paid, thank you, and please ignore this reminder.

Kind regards,
${details.businessName}`;
}

const escapeHtml = (text: string) =>
  text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

/**
 * HTML and plain-text bodies: the message, then a short summary (an
 * invoice's balance and due date, a quotation's total).
 */
export function emailBody(details: {
  message: string;
  number: string;
  businessName: string;
  balance: number;
  dueDate: string;
  kind?: DocumentKind;
  total?: number;
}) {
  const quote = details.kind === "quotation";
  const word = quote ? "quotation" : "invoice";
  const summary = quote
    ? `Quotation ${details.number} · Total ${rand(details.total ?? 0)}`
    : `Invoice ${details.number} · Balance due ${rand(details.balance)} · Due ${details.dueDate}`;
  const paragraphs = details.message
    .trim()
    .split(/\n{2,}/)
    .map((p) => `<p>${escapeHtml(p).replace(/\n/g, "<br>")}</p>`)
    .join("\n");
  const html = `<!doctype html>
<html><body style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#1f2a3c">
${paragraphs}
<p style="margin-top:24px;padding-top:12px;border-top:1px solid #e5e7eb;font-size:12px;color:#5f6878">${escapeHtml(summary)}<br>The ${word} is attached as a PDF.</p>
</body></html>`;
  const text = `${details.message.trim()}\n\n—\n${summary}\nThe ${word} is attached as a PDF.`;
  return { html, text };
}

/** Attachment name, e.g. "Invoice-INV-0001.pdf" or "Quotation-QUO-0001.pdf". */
export const pdfName = (number: string, kind: DocumentKind = "invoice") =>
  `${KIND_WORD[kind]}-${number.replace(/[^\w.-]+/g, "-")}.pdf`;

/**
 * A short fingerprint of an invoice's payments (id, date, amount): the app
 * saves it with each updated invoice, and the send functions check that the
 * updated invoice they attach shows the payments recorded now.
 */
export function paymentsKey(
  payments: { id: string; paidOn: string; amount: number | string }[],
) {
  const text = payments
    .map((p) => `${p.id}:${p.paidOn}:${Math.round(Number(p.amount) * 100)}`)
    .sort()
    .join("|");
  let hash = 0x811c9dc5; // FNV-1a, 32-bit
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

/**
 * Puts the number being sent into a subject or message written with the
 * invoice's original (or an earlier) number: LCI-0006 or LCI-0006-1 becomes
 * LCI-0006-2.
 */
export function withNumber(text: string, original: string, current: string) {
  if (!original || original === current) return text;
  const escaped = original.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return text.replace(new RegExp(`${escaped}(?:-\\d+)?(?!\\d)`, "g"), current);
}
