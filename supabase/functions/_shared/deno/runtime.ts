/**
 * Deno-only helpers shared by the send-invoice and send-reminders Edge
 * Functions: responses, Supabase clients, the mailbox connection, and
 * emailing an issued invoice (PDF attached) with a log entry.
 */
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import {
  emailBody,
  paymentsKey,
  type DocumentKind,
  pdfName,
  withNumber,
} from "../invoice-email.ts";
import { sendMail, type SmtpSettings, type Transport } from "../smtp.ts";
import { IMAP_PORT, saveToSent } from "../imap.ts";

export const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-reminders-token",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });

const env = (name: string) => Deno.env.get(name) ?? "";

/** Clients for the caller (their own session) and the service role. */
export function clients(req: Request) {
  const url = env("SUPABASE_URL");
  const publicKey = env("SUPABASE_ANON_KEY") || env("SUPABASE_PUBLISHABLE_KEY");
  const serviceKey =
    env("SUPABASE_SERVICE_ROLE_KEY") || env("SUPABASE_SECRET_KEY");
  if (!url || !publicKey || !serviceKey) return null;
  const authorization = req.headers.get("Authorization") ?? "";
  return {
    authorization,
    asCaller: createClient(url, publicKey, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false },
    }),
    admin: createClient(url, serviceKey, { auth: { persistSession: false } }),
  };
}

/** The signed-in employee calling the function, if any. */
export async function callerOf(
  asCaller: SupabaseClient,
  authorization: string,
) {
  const token = authorization.replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const { data } = await asCaller.auth.getUser(token);
  return data?.user ?? null;
}

/** Today's date in South Africa, e.g. "2026-11-14". */
export const saToday = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Johannesburg" }).format(
    new Date(),
  );

/** A TCP/TLS connection to the mailbox's server (465 and 993: TLS from the start). */
export async function openTransport(
  settings: SmtpSettings,
): Promise<Transport> {
  let conn: Deno.Conn =
    settings.port === 465 || settings.port === IMAP_PORT
      ? await Deno.connectTls({ hostname: settings.host, port: settings.port })
      : await Deno.connect({ hostname: settings.host, port: settings.port });
  const buffer = new Uint8Array(16 * 1024);
  return {
    async read() {
      const n = await conn.read(buffer);
      return n === null ? null : buffer.slice(0, n);
    },
    async write(data) {
      for (let offset = 0; offset < data.length;)
        offset += await conn.write(data.subarray(offset));
    },
    async startTls() {
      conn = await Deno.startTls(conn as Deno.TcpConn, {
        hostname: settings.host,
      });
    },
    close() {
      try {
        conn.close();
      } catch {
        // Already closed.
      }
    },
  };
}

/**
 * Saves a copy of a sent email in the mailbox's Sent folder (IMAP, port 993),
 * so it shows there like any email sent from the mailbox. A failure never
 * undoes the send: it's returned for the log.
 */
export async function copyToSent(settings: SmtpSettings, message: string) {
  try {
    const { folder } = await saveToSent(openTransport, settings, message);
    return { status: "saved" as const, error: "", folder };
  } catch (e) {
    return {
      status: "failed" as const,
      error: e instanceof Error ? e.message : "The copy couldn’t be saved.",
      folder: "",
    };
  }
}

/** The mailbox saved for a business, with its password (service role only). */
export async function mailboxOf(admin: SupabaseClient, businessId: string) {
  const { data } = await admin.rpc("mail_settings_for_send", {
    target: businessId,
  });
  return (data as SmtpSettings[] | null)?.[0] ?? null;
}

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;

/** Money still owed on an invoice, and its due date (changed or original). */
export async function balanceOf(admin: SupabaseClient, doc: Row) {
  const [{ data: payments }, { data: tracking }] = await Promise.all([
    admin.from("payments").select("amount").eq("document_id", doc.id),
    admin
      .from("invoice_tracking")
      .select("*")
      .eq("document_id", doc.id)
      .maybeSingle(),
  ]);
  const paid = (payments ?? []).reduce(
    (sum: number, p: { amount: number | string }) =>
      sum + Math.round(Number(p.amount) * 100),
    0,
  );
  return {
    balance: Math.max(Math.round(Number(doc.total) * 100) - paid, 0) / 100,
    dueDate: (tracking?.due_date as string | null) ?? (doc.end_date as string),
    cancelled: !!tracking?.cancelled_at,
  };
}

/**
 * The invoice as it goes out now: the issued PDF and number, or — once it
 * was edited or payments are recorded — the latest version (LCI-0006-1…),
 * which must show exactly its edits and the payments recorded now. The app
 * saves that version after every edit and payment change.
 */
export async function invoiceToSend(admin: SupabaseClient, doc: Row) {
  const { data: payments } = await admin
    .from("payments")
    .select("id, paid_on, amount")
    .eq("document_id", doc.id);
  const edits = Number(doc.edits ?? 0);
  // Never edited and no payments: the issued PDF itself.
  if (!payments?.length && !edits)
    return {
      number: doc.number as string,
      path: `${doc.business_id}/${doc.id}.pdf`,
      version: null,
    };
  const key = paymentsKey(
    (payments ?? []).map((p: Row) => ({
      id: p.id,
      paidOn: p.paid_on,
      amount: p.amount,
    })),
  );
  const { data: version } = await admin
    .from("invoice_versions")
    .select("*")
    .eq("document_id", doc.id)
    .order("version", { ascending: false })
    .limit(1)
    .maybeSingle();
  // The latest version must show this exact state (edits and payments).
  if (
    !version ||
    version.payments_key !== key ||
    Number(version.edits ?? 0) !== edits
  )
    return null;
  return {
    number: version.number as string,
    path: version.pdf_path as string,
    version: version as Row,
  };
}

/**
 * Emails an issued invoice or quotation through its business's mailbox with
 * its current PDF attached (see invoiceToSend) and, for an invoice, the
 * current balance in the text (a quotation's total), and
 * logs the attempt. The subject and message get the number being sent. A
 * pending updated version is marked sent. Returns `log: null` (and why) when
 * it couldn't even try.
 */
export async function deliverInvoiceEmail(
  admin: SupabaseClient,
  d: {
    doc: Row;
    business: Row;
    to: string[];
    cc: string[];
    subject: string;
    message: string;
    kind: "invoice" | "reminder";
    sentBy: string | null;
  },
): Promise<{ log: Row | null; error: string }> {
  const mailbox = await mailboxOf(admin, d.business.id);
  if (!mailbox)
    return {
      log: null,
      error: `${d.business.name}’s email sending isn’t set up yet. Ask an admin to add the mailbox under Business settings → Email sending.`,
    };
  const kind: DocumentKind =
    d.doc.kind === "quotation" ? "quotation" : "invoice";
  const current = await invoiceToSend(admin, d.doc);
  if (!current)
    return {
      log: null,
      error: `The updated ${kind} (with its latest edits and payments) hasn’t been saved yet. Open the ${kind} in the app, then try again.`,
    };
  const pdf = await admin.storage.from("invoice-pdfs").download(current.path);
  if (pdf.error || !pdf.data)
    return {
      log: null,
      error: `The ${kind} PDF hasn’t been saved yet. Open the ${kind} in the app and try again.`,
    };
  const { balance, dueDate } = await balanceOf(admin, d.doc);
  const number = current.number;
  const subject = withNumber(d.subject.trim(), d.doc.number, number);
  const { html, text } = emailBody({
    message: withNumber(d.message, d.doc.number, number),
    number,
    businessName: d.business.name,
    balance,
    dueDate,
    kind,
    total: Number(d.doc.total),
  });

  let response: string | null = null;
  let message = "";
  let error = "";
  try {
    const sent = await sendMail(openTransport, mailbox, {
      from: { name: d.business.name, address: d.business.email_from },
      to: d.to,
      cc: d.cc,
      replyTo: d.business.email || undefined,
      subject,
      html,
      text,
      attachments: [
        {
          filename: pdfName(number, kind),
          contentType: "application/pdf",
          content: new Uint8Array(await pdf.data.arrayBuffer()),
        },
      ],
    });
    response = sent.response;
    message = sent.message;
  } catch (e) {
    error =
      e instanceof Error ? e.message : "The mail server refused the email.";
  }

  // Sent: keep a copy in the mailbox's Sent folder too.
  const copy = error ? null : await copyToSent(mailbox, message);

  const { data: log, error: logError } = await admin
    .from("email_log")
    .insert({
      document_id: d.doc.id,
      business_id: d.doc.business_id,
      kind: d.kind,
      recipients: d.to,
      cc: d.cc,
      subject,
      invoice_number: number,
      sent_copy: copy?.status ?? "",
      sent_copy_error: copy?.error ?? "",
      status: error ? "failed" : "sent",
      // The mail server's acceptance, e.g. "250 OK id=1abc…".
      provider_id: response,
      error,
      sent_by: d.sentBy,
    })
    .select()
    .single();
  if (logError) console.error("email_log insert failed", logError);
  // The customer now has this version: later payments start the next one.
  if (!error && current.version && !current.version.sent_at)
    await admin
      .from("invoice_versions")
      .update({ sent_at: new Date().toISOString() })
      .eq("id", current.version.id)
      .is("sent_at", null);
  return { log: log ?? null, error };
}
