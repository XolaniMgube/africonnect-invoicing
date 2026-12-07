-- Reminders, second version, and updated invoices.
--
-- Reminders (super businesses, Admins):
--   * One active reminder per invoice (scheduled or paused). It can be
--     edited, paused, resumed or cancelled; a new one can be set once it's
--     finished (sent without repeat, cancelled, or stopped by payment).
--   * Each reminder has an exact send time (send_at): 12:00 South African
--     time on its date, or "every 5 minutes" for testing. The background job
--     now runs every 5 minutes and sends whatever is due.
--   * The automatic reminder rules (days after the due date) are removed.
--
-- Updated invoices (invoice_versions):
--   * When payments are recorded on an invoice, the app saves an updated PDF
--     (payments listed, balance due) as a numbered version: LCI-0006-1, -2…
--   * A version stays pending (and is replaced as payments change) until it
--     is first emailed — by Send invoice or a reminder — which marks it sent.
--     The next payment change then starts the next version.
--   * Emails attach the latest version, so a reminder always carries the
--     payments recorded up to the moment it's sent.
begin;

-- ───────────────────────────── Automatic rules removed ─────────────────────────────

drop trigger if exists businesses_guard_reminder_rules on public.businesses;
drop function if exists public.guard_reminder_rules();
alter table public.businesses
  drop column if exists auto_reminders,
  drop column if exists reminder_offsets;
drop trigger if exists invoice_tracking_guard_pause on public.invoice_tracking;
drop function if exists public.guard_reminder_pause();
alter table public.invoice_tracking drop column if exists auto_reminders_paused;
-- Automatic reminders already sent stay in the history (rule_offset kept).

-- ───────────────────────────── Reminders ─────────────────────────────

alter table public.reminders add column send_at timestamptz;
-- Existing reminders: 12:00 South African time on their date.
update public.reminders
  set send_at = (send_on + time '12:00') at time zone 'Africa/Johannesburg';
alter table public.reminders alter column send_at set not null;
create index reminders_send_at_idx on public.reminders (send_at) where status = 'scheduled';

alter table public.reminders
  drop constraint reminders_status,
  add constraint reminders_status
    check (status in ('scheduled', 'paused', 'sending', 'sent', 'failed', 'cancelled')),
  drop constraint reminders_repeat_kind,
  add constraint reminders_repeat_kind
    check (repeat_kind in ('none', 'minutes', 'days', 'working_days'));

-- One active reminder per invoice: keep the earliest, cancel the rest.
update public.reminders r
  set status = 'cancelled', error = 'Cancelled: an invoice has one reminder at a time.'
  where r.status = 'scheduled'
    and exists (
      select 1 from public.reminders o
      where o.document_id = r.document_id and o.status in ('scheduled', 'sending')
        and (o.send_at, o.id) < (r.send_at, r.id)
    );
create unique index reminders_one_active
  on public.reminders (document_id) where status in ('scheduled', 'paused', 'sending');

-- Rules for requests from the app (Admins). The send-reminders function
-- (service role) and this database's own triggers record results freely.
create or replace function public.prepare_reminder()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  doc public.documents%rowtype;
begin
  -- The South African date of the send time (shown on the invoice).
  new.send_on := (new.send_at at time zone 'Africa/Johannesburg')::date;
  if current_user not in ('authenticated', 'anon') then
    new.updated_at := now();
    return new;
  end if;
  if not public.is_admin() then
    raise exception 'Only an admin can schedule, change or cancel reminders.';
  end if;
  if tg_op = 'UPDATE' then
    if old.status not in ('scheduled', 'paused') then
      raise exception 'Only a scheduled or paused reminder can be changed.';
    end if;
    if new.status not in ('scheduled', 'paused', 'cancelled') then
      raise exception 'A reminder can only be scheduled, paused or cancelled.';
    end if;
    new.document_id := old.document_id;
    new.business_id := old.business_id;
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    new.rule_offset := old.rule_offset;
    new.series_id := old.series_id;
    if new.status = 'cancelled' then
      new.error := 'Cancelled by an admin.';
    else
      new.error := '';
      if new.send_on < public.sa_today() then
        raise exception 'Choose today or a later date.';
      end if;
    end if;
    new.updated_at := now();
    return new;
  end if;
  doc := public.require_open_invoice(new.document_id);
  if exists (
    select 1 from public.invoice_tracking
    where document_id = doc.id and cancelled_at is not null
  ) then
    raise exception 'This invoice is cancelled.';
  end if;
  if (select coalesce(sum(amount), 0) from public.payments where document_id = doc.id) >= doc.total then
    raise exception 'This invoice is already paid.';
  end if;
  if new.send_on < public.sa_today() then
    raise exception 'Choose today or a later date.';
  end if;
  if exists (
    select 1 from public.reminders
    where document_id = doc.id and status in ('scheduled', 'paused', 'sending')
  ) then
    raise exception 'This invoice already has a reminder. Edit, pause or cancel that one.';
  end if;
  new.business_id := doc.business_id;
  new.status := 'scheduled';
  new.error := '';
  new.email_log_id := null;
  new.sent_at := null;
  new.created_by := auth.uid();
  new.created_at := now();
  new.updated_at := now();
  return new;
end;
$$;

grant update (status, send_at, recipients, cc, subject, message, repeat_kind, repeat_every, repeat_until)
  on table public.reminders to authenticated;

-- Paying in full or cancelling the invoice also cancels a paused reminder.
create or replace function public.cancel_reminders_when_settled()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  target uuid := new.document_id;
  reason text;
begin
  if tg_table_name = 'payments' then
    if (select coalesce(sum(amount), 0) from public.payments where document_id = target)
       < (select total from public.documents where id = target) then
      return new;
    end if;
    reason := 'Not sent: the invoice was paid.';
  else
    if new.cancelled_at is null then return new; end if;
    reason := 'Not sent: the invoice was cancelled.';
  end if;
  update public.reminders
    set status = 'cancelled', error = reason, updated_at = now()
    where document_id = target and status in ('scheduled', 'paused');
  return new;
end;
$$;

-- The background job: every 5 minutes instead of once a day.
create or replace function public.schedule_daily_reminders(project_url text)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
begin
  if project_url !~ '^https://[a-z0-9-]+\.supabase\.co$' then
    raise exception 'Use the project URL, e.g. https://abcd.supabase.co';
  end if;
  return cron.schedule(
    'send-due-reminders',
    '*/5 * * * *',
    format(
      $job$select net.http_post(
        url := %L,
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'x-reminders-token',
          (select decrypted_secret from vault.decrypted_secrets where name = 'reminders_token')
        ),
        body := '{}'::jsonb,
        timeout_milliseconds := 120000
      )$job$,
      project_url || '/functions/v1/send-reminders'
    )
  );
end;
$$;
revoke execute on function public.schedule_daily_reminders(text) from public, anon, authenticated;
-- The job already scheduled switches to every 5 minutes.
select cron.alter_job(jobid, schedule := '*/5 * * * *')
  from cron.job where jobname = 'send-due-reminders';

-- ───────────────────────────── Updated invoices ─────────────────────────────

create table public.invoice_versions (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents (id),
  business_id uuid not null references public.businesses (id),
  version integer not null constraint invoice_versions_version check (version >= 1),
  number text not null,
  -- Which payments this version shows (see paymentsKey in invoice-email.ts).
  payments_key text not null constraint invoice_versions_key check (payments_key ~ '^[0-9a-f]{8}$'),
  paid numeric(14, 2) not null,
  balance numeric(14, 2) not null,
  pdf_path text not null,
  -- First emailed; a sent version never changes.
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint invoice_versions_unique unique (document_id, version)
);

-- Employees who record payments keep the pending version up to date; only
-- the send functions (service role) mark a version sent.
create function public.prepare_invoice_version()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  doc public.documents%rowtype;
begin
  if current_user not in ('authenticated', 'anon') then
    new.updated_at := now();
    return new;
  end if;
  if tg_op = 'UPDATE' then
    if old.sent_at is not null then
      raise exception 'This version of the invoice was already sent and can’t change.';
    end if;
    new.document_id := old.document_id;
    new.business_id := old.business_id;
    new.version := old.version;
    new.number := old.number;
    new.sent_at := null;
    new.created_at := old.created_at;
  else
    doc := public.require_open_invoice(new.document_id);
    if exists (
      select 1 from public.invoice_versions
      where document_id = doc.id and sent_at is null
    ) then
      raise exception 'This invoice already has an unsent update. Refresh the page and try again.';
    end if;
    new.business_id := doc.business_id;
    new.version := coalesce(
      (select max(version) from public.invoice_versions where document_id = doc.id), 0) + 1;
    new.number := doc.number || '-' || new.version;
    new.sent_at := null;
    new.created_at := now();
  end if;
  if new.pdf_path !~ ('^' || new.business_id || '/' || new.document_id || '/v' || new.version || '-[0-9a-f]{8}\.pdf$') then
    raise exception 'The updated invoice PDF is stored in the wrong place.';
  end if;
  new.updated_at := now();
  return new;
end;
$$;
create trigger invoice_versions_prepare before insert or update on public.invoice_versions
  for each row execute function public.prepare_invoice_version();

-- Only an unsent version can be removed (when its payments are deleted).
create function public.guard_invoice_version_delete()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') and old.sent_at is not null then
    raise exception 'This version of the invoice was already sent and can’t be removed.';
  end if;
  return old;
end;
$$;
create trigger invoice_versions_guard_delete before delete on public.invoice_versions
  for each row execute function public.guard_invoice_version_delete();

alter table public.invoice_versions enable row level security;
revoke all on table public.invoice_versions from anon, authenticated;
create policy "Employees read visible invoice versions" on public.invoice_versions
  for select to authenticated using ((select public.can_see_business(business_id)));
create policy "Employees add invoice versions" on public.invoice_versions
  for insert to authenticated with check ((select public.can_see_business(business_id)));
create policy "Employees update unsent invoice versions" on public.invoice_versions
  for update to authenticated
  using ((select public.can_see_business(business_id)))
  with check ((select public.can_see_business(business_id)));
create policy "Employees remove unsent invoice versions" on public.invoice_versions
  for delete to authenticated using ((select public.can_see_business(business_id)));
grant select, insert, delete on table public.invoice_versions to authenticated;
grant update (payments_key, paid, balance, pdf_path) on table public.invoice_versions to authenticated;

-- Updated PDFs live next to the original: <business>/<invoice>/v<n>-<key>.pdf
create or replace function public.invoice_pdf_path_ok(path text)
returns boolean
language plpgsql
stable
set search_path = ''
as $$
declare
  biz uuid;
  doc uuid;
begin
  if path !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.pdf$'
     and path !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/v[0-9]+-[0-9a-f]{8}\.pdf$' then
    return false;
  end if;
  biz := split_part(path, '/', 1)::uuid;
  doc := replace(split_part(path, '/', 2), '.pdf', '')::uuid;
  return public.can_see_business(biz) and exists (
    select 1 from public.documents d
    where d.id = doc and d.business_id = biz
      and d.kind = 'invoice' and d.status = 'issued'
  );
exception when invalid_text_representation then
  return false;
end;
$$;

-- Which number each email carried (the original or an updated version).
alter table public.email_log add column invoice_number text not null default '';

commit;
