/**
 * Supabase Edge Function: sends scheduled payment reminders through each
 * business's own mailbox, with the invoice as it is now attached (the
 * updated version listing the payments, once there are any) and the balance.
 *
 *   * The pg_cron job (every 5 minutes, see the reminders migrations) calls
 *     it with the `x-reminders-token` header: every reminder whose send time
 *     has come is sent (08:00 South African time on its date, or every few
 *     minutes for testing).
 *   * An Admin's "Send now" calls it signed in, with `{ reminderId }`: that
 *     one reminder is sent straight away.
 *
 * A repeating reminder schedules its next one after each send. Reminders for
 * invoices that are paid, cancelled or replaced by a revision are cancelled
 * instead of sent; paused ones wait.
 *
 * Deploy (no login is involved for the daily job, so JWT checks are off; the
 * function checks the token or the admin itself):
 *   npx supabase functions deploy send-reminders --use-api --no-verify-jwt
 */
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import {
  balanceOf,
  callerOf,
  clients,
  cors,
  deliverInvoiceEmail,
  json,
} from "../_shared/deno/runtime.ts";
import { nextSendAt, type RepeatKind } from "../_shared/working-days.ts";

/** Stops starting new emails after this long, so a run never times out. */
const TIME_BUDGET_MS = 100_000;

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;

async function finish(
  admin: SupabaseClient,
  id: string,
  change: { status: string; error?: string; email_log_id?: string | null },
) {
  const { data } = await admin
    .from("reminders")
    .update({
      ...change,
      error: change.error ?? "",
      ...(change.status === "sent" || change.status === "failed"
        ? { sent_at: new Date().toISOString() }
        : {}),
    })
    .eq("id", id)
    .select()
    .single();
  return data as Row | null;
}

/**
 * Schedules the next reminder of a repeating series (after one was sent or
 * failed). Stops after the end date; a paid, cancelled or replaced invoice
 * never gets here (its reminder is cancelled instead).
 */
async function scheduleNext(admin: SupabaseClient, reminder: Row) {
  const kind = (reminder.repeat_kind ?? "none") as RepeatKind;
  const next = nextSendAt({
    sendAt: reminder.send_at,
    repeatKind: kind,
    repeatEvery: reminder.repeat_every,
    repeatUntil: reminder.repeat_until,
  });
  if (!next) return null;
  const { data } = await admin
    .from("reminders")
    .insert({
      document_id: reminder.document_id,
      business_id: reminder.business_id,
      send_at: next,
      recipients: reminder.recipients,
      cc: reminder.cc ?? [],
      subject: reminder.subject,
      message: reminder.message,
      status: "scheduled",
      repeat_kind: kind,
      repeat_every: reminder.repeat_every,
      repeat_until: reminder.repeat_until,
      series_id: reminder.series_id ?? reminder.id,
      created_by: reminder.created_by ?? null,
    })
    .select()
    .single();
  return data as Row | null;
}

/** Sends one claimed reminder, or explains why it was skipped. */
async function process(
  admin: SupabaseClient,
  reminder: Row,
  sentBy: string | null,
) {
  const { data: doc } = await admin
    .from("documents")
    .select("*")
    .eq("id", reminder.document_id)
    .single();
  const { data: business } = await admin
    .from("businesses")
    .select("*")
    .eq("id", reminder.business_id)
    .single();
  const skip = (error: string) =>
    finish(admin, reminder.id, { status: "cancelled", error });
  if (!doc || !business) return skip("Not sent: the invoice no longer exists.");
  if (business.archived) return skip("Not sent: the business is archived.");
  if (!business.is_super)
    return skip("Not sent: the business is no longer a super business.");
  const { data: revisions } = await admin
    .from("documents")
    .select("id")
    .eq("revision_of_id", doc.id)
    .eq("status", "issued");
  if (revisions?.length)
    return skip("Not sent: the invoice was replaced by a revision.");
  const { balance, cancelled } = await balanceOf(admin, doc);
  if (cancelled) return skip("Not sent: the invoice was cancelled.");
  if (balance <= 0) return skip("Not sent: the invoice was paid.");
  if (!business.email_from)
    return finish(admin, reminder.id, {
      status: "failed",
      error: `Set “Send invoices from” in ${business.name}’s business settings.`,
    });

  const { log, error } = await deliverInvoiceEmail(admin, {
    doc,
    business,
    to: reminder.recipients,
    cc: reminder.cc ?? [],
    subject: reminder.subject,
    message: reminder.message,
    kind: "reminder",
    sentBy: sentBy ?? reminder.created_by ?? null,
  });
  const done = await finish(admin, reminder.id, {
    status: error ? "failed" : "sent",
    error,
    email_log_id: log?.id ?? null,
  });
  // A failed one still continues the series, so it recovers once fixed.
  await scheduleNext(admin, reminder);
  return done;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Use POST." }, 405);
  const c = clients(req);
  if (!c) return json({ error: "The email service is not configured." }, 500);
  const { asCaller, admin, authorization } = c;
  const body = (await req.json().catch(() => ({}))) as { reminderId?: string };

  // Who is asking: the daily job (its key) or a signed-in admin.
  let sentBy: string | null = null;
  let only: string | undefined;
  const token = req.headers.get("x-reminders-token");
  if (token) {
    const { data: ok } = await admin.rpc("reminder_token_ok", { token });
    if (!ok) return json({ error: "Not allowed." }, 401);
  } else {
    const user = await callerOf(asCaller, authorization);
    if (!user) return json({ error: "Sign in again." }, 401);
    const { data: isAdmin } = await asCaller.rpc("is_admin");
    if (!isAdmin)
      return json({ error: "Only an admin can send reminders." }, 403);
    if (!body.reminderId)
      return json({ error: "Choose the reminder to send." }, 400);
    sentBy = user.id;
    only = body.reminderId;
  }

  let query = admin
    .from("reminders")
    .select("*")
    .eq("status", "scheduled")
    .order("send_at")
    .limit(100);
  query = only
    ? query.eq("id", only)
    : query.lte("send_at", new Date().toISOString());
  const { data: due, error: dueError } = await query;
  if (dueError) return json({ error: dueError.message }, 500);
  if (only && !due?.length)
    return json({ error: "This reminder is no longer scheduled." }, 409);

  const started = Date.now();
  const results: Row[] = [];
  for (const reminder of due ?? []) {
    if (Date.now() - started > TIME_BUDGET_MS) break; // The next run continues.
    // Claim it, so two runs never send the same reminder.
    const { data: claimed } = await admin
      .from("reminders")
      .update({ status: "sending" })
      .eq("id", reminder.id)
      .eq("status", "scheduled")
      .select()
      .maybeSingle();
    if (!claimed) continue;
    try {
      const done = await process(admin, claimed, sentBy);
      if (done) results.push(done);
    } catch (e) {
      const done = await finish(admin, reminder.id, {
        status: "failed",
        error: e instanceof Error ? e.message : "The reminder failed.",
      });
      if (done) results.push(done);
    }
  }

  const count = (status: string) =>
    results.filter((r) => r.status === status).length;
  const summary = {
    sent: count("sent"),
    failed: count("failed"),
    cancelled: count("cancelled"),
  };
  console.log("reminders run", { ...summary, only: only ?? null });
  if (only) {
    const reminder = results[0] ?? null;
    let log = null;
    if (reminder?.email_log_id) {
      const { data } = await admin
        .from("email_log")
        .select("*")
        .eq("id", reminder.email_log_id)
        .single();
      log = data;
    }
    // The next reminder of a repeating series, if one was scheduled.
    let next = null;
    if (reminder) {
      const { data } = await admin
        .from("reminders")
        .select("*")
        .eq("series_id", reminder.series_id ?? reminder.id)
        .eq("status", "scheduled")
        .maybeSingle();
      next = data;
    }
    return json({ reminder, log, next });
  }
  return json(summary);
});
