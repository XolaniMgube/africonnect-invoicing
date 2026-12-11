export type Role = "admin" | "staff";
export type DemoEmployee = {
  id: string;
  name: string;
  email: string;
  role: Role;
};
/** An employee as Admins see them on the Users page. */
export type EmployeeRecord = {
  id: string;
  name: string;
  email: string;
  role: Role;
};
export type PaymentMethod = "eft" | "cash" | "card" | "other";
/** Money received against an issued invoice of a super business. */
export type Payment = {
  id: string;
  documentId: string;
  businessId: string;
  amount: number;
  /** YYYY-MM-DD */
  paidOn: string;
  method: PaymentMethod;
  reference: string;
};
/**
 * Follow-up details of an issued invoice, kept apart from the (unchangeable)
 * invoice itself: a changed due date, or cancellation.
 */
export type InvoiceTracking = {
  documentId: string;
  /** Overrides the due date stored with the invoice. */
  dueDate?: string;
  cancelledAt?: string;
  cancelReason: string;
};
/**
 * An updated invoice: the issued invoice with the payments recorded so far
 * and the balance due, and/or edited after issue, numbered with a suffix
 * (LCI-0006-1, -2…). Pending until first emailed or downloaded; the next
 * edit or payment change after that starts a new one. Quotations have
 * versions too (edits only).
 */
export type InvoiceVersion = {
  id: string;
  documentId: string;
  businessId: string;
  version: number;
  /** e.g. LCI-0006-1 */
  number: string;
  /** Which payments it shows (see `paymentsKey`). */
  paymentsKey: string;
  paid: number;
  balance: number;
  /** How many edits of the issued document it includes. */
  edits: number;
  /** Its PDF in storage ("" in the browser-only demo). */
  pdfPath: string;
  /** First emailed or downloaded; then it never changes. */
  sentAt?: string;
  createdAt: string;
};
/** What an updated invoice prints below its totals. */
export type Statement = {
  payments: { paidOn: string; amount: number }[];
  paid: number;
  balance: number;
};
/** One attempt to email an invoice (sent from the send-invoice function). */
export type EmailLog = {
  id: string;
  documentId: string;
  businessId: string;
  kind: "invoice" | "reminder";
  recipients: string[];
  cc: string[];
  subject: string;
  /** "demo": the browser-only demo, nothing was delivered. */
  status: "sent" | "failed" | "demo";
  error: string;
  /** The number the email carried: the original or an updated version's. */
  invoiceNumber: string;
  /** Copy saved in the mailbox's Sent folder: "saved", "failed" or "" (not tried). */
  sentCopy: "" | "saved" | "failed";
  /** Why the Sent copy failed (the email itself was still sent). */
  sentCopyError: string;
  createdAt: string;
};
/** A payment reminder an Admin scheduled for an issued invoice. */
export type Reminder = {
  id: string;
  documentId: string;
  businessId: string;
  /** When it goes out (08:00 South African time on its date, or any time for "minutes"). */
  sendAt: string;
  /** YYYY-MM-DD: the South African date of `sendAt`. */
  sendOn: string;
  recipients: string[];
  cc: string[];
  subject: string;
  message: string;
  status: "scheduled" | "paused" | "sending" | "sent" | "failed" | "cancelled";
  error: string;
  /** Repeats after it's sent: every N working days (SA), N minutes (testing) or N days (older reminders). */
  repeatKind: "none" | "minutes" | "days" | "working_days";
  repeatEvery?: number;
  /** YYYY-MM-DD: no repeat after this date. */
  repeatUntil?: string;
  /** The first reminder of a repeating series (later ones share it). */
  seriesId?: string;
  sentAt?: string;
  createdAt: string;
};
/** A super business's own mailbox for sending (Admins only; no password). */
export type MailSettings = {
  businessId: string;
  host: string;
  port: number;
  username: string;
  updatedAt: string;
};
/** A Staff member allowed to see a super business (Admins see all). */
export type BusinessAccess = { businessId: string; userId: string };
/** The look of a business's invoices and quotations (see `domain/templates.ts`). */
export type DocumentTemplate = "classic" | "executive" | "modern" | "wave";
export type CompanyPreferences = {
  logo: string;
  accent: string;
  template: DocumentTemplate;
  /** Second colour: Executive stripes, Modern contact bar. */
  secondaryAccent: string;
  /** Printed under the signature line (Executive). */
  signatoryName: string;
  signatoryTitle: string;
  /** Short line beside the total, e.g. “Thank you for your service!” (Executive). */
  closingMessage: string;
  /** Optional website, shown on the Modern contact bar. */
  website: string;
  invoicePrefix: string;
  quotationPrefix: string;
  paymentDays: number;
  validityDays: number;
  /** Default payment terms of new invoices (empty: none). */
  paymentTerms: string;
  /** Default terms of new quotations (empty: none). */
  quotationTerms: string;
  /** Default notes of new invoices and quotations. */
  notes: string;
  taxRate: number;
};
export type Business = CompanyPreferences & {
  id: string;
  name: string;
  industry: string;
  email: string;
  phone: string;
  address: string;
  registration: string;
  vat: string;
  bank: string;
  accountName: string;
  accountNumber: string;
  branch: string;
  archived: boolean;
  /** Super businesses (e.g. Africonnect itself) get the extra features and are visible only to Admins and Staff given access. */
  isSuper: boolean;
  /** Super businesses: “Send invoices from” address (its own mailbox). */
  emailFrom: string;
  /** Super businesses: copied (CC) on every emailed invoice and reminder by default; at most 2. */
  defaultCc: string[];
};
export type Customer = {
  id: string;
  businessId: string;
  name: string;
  contact: string;
  email: string;
  phone: string;
  address: string;
  registration: string;
  vat: string;
};
export type ReferenceItem = {
  id: string;
  businessId: string;
  name: string;
  description: string;
  category: string;
  unit: string;
  price: number;
};
export type LineItem = {
  id: string;
  referenceId?: string;
  name: string;
  description: string;
  unit: string;
  quantity: number;
  price: number;
};
export type Totals = { subtotal: number; tax: number; total: number };
export type DocumentSnapshot = { issuer: Business; customer: Customer };
export type BusinessDocument = {
  id: string;
  businessId: string;
  customerId: string;
  kind: "invoice" | "quotation";
  number: string;
  status: "draft" | "issued";
  date: string;
  endDate: string;
  terms: string;
  notes: string;
  taxRate: number;
  discountAmount: number;
  /** False prints only Description, Qty and Total (no unit price column). */
  showItemPrices: boolean;
  /** Drafts: the number to use when issued (empty: the next number). */
  requestedNumber?: string;
  /** Issued documents: how many times they were edited after issue. */
  edits?: number;
  /** Issued documents: when first emailed to the client. */
  emailedAt?: string;
  /** Set only when rendering a version: the issued number (payments refer to it). */
  originalNumber?: string;
  /** Set only when rendering an updated invoice (payments and balance printed). */
  statement?: Statement;
  lines: LineItem[];
  snapshot: DocumentSnapshot;
  totals: Totals;
  revisionOfId?: string;
  sourceQuotationId?: string;
  sourceQuotationNumber?: string;
  linkedInvoiceId?: string;
  updatedAt: string;
};
export type Invoice = BusinessDocument & { kind: "invoice" };
export type Quotation = BusinessDocument & { kind: "quotation" };
export type Database = {
  version: 1;
  businesses: Business[];
  customers: Customer[];
  items: ReferenceItem[];
  documents: BusinessDocument[];
  /** Every employee for Admins; only yourself for Staff. */
  employees: EmployeeRecord[];
  access: BusinessAccess[];
  payments: Payment[];
  tracking: InvoiceTracking[];
  emails: EmailLog[];
  /** Loaded for Admins only. */
  mailSettings: MailSettings[];
  reminders: Reminder[];
  versions: InvoiceVersion[];
};
export const units = [
  "Item",
  "Hour",
  "Day",
  "Project",
  "Visit",
  "Metre",
  "Square metre",
];
