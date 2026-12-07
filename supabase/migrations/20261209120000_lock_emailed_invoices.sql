-- Super business invoices can't be edited once emailed to the client.
--
--   * documents.emailed_at: when the document was first emailed (Send invoice
--     or a reminder). Set from the email log; employees can't change it.
--   * Editing an issued invoice of a super business is refused once it was
--     emailed. Payments still create versions. Quotations and invoices of
--     other businesses stay editable.
begin;

alter table public.documents add column emailed_at timestamptz;

-- Invoices emailed before this migration.
update public.documents d
   set emailed_at = e.first_sent
  from (
    select document_id, min(created_at) as first_sent
      from public.email_log where status = 'sent'
     group by document_id
  ) e
 where e.document_id = d.id;

create or replace function public.prepare_document()
returns trigger language plpgsql set search_path = '' as $$
declare
  biz public.businesses%rowtype;
  source public.documents%rowtype;
  highest text;
  next_number text;
  prefix text;
  paid numeric;
  -- Columns that aren't the document's content.
  bookkeeping constant text[] := array[
    'number', 'requested_number', 'status', 'edits', 'emailed_at', 'issued_at', 'issued_by',
    'created_at', 'created_by', 'updated_at', 'revision_of_id',
    'source_quotation_id', 'source_quotation_number'];
begin
  -- The email log marking a document emailed: nothing else changes.
  if tg_op = 'UPDATE' and current_user not in ('authenticated', 'anon')
     and (to_jsonb(new) - 'emailed_at') = (to_jsonb(old) - 'emailed_at') then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    new.emailed_at := old.emailed_at;
  else
    new.emailed_at := null;
  end if;
  if tg_op = 'UPDATE' then
    if new.business_id <> old.business_id or new.kind <> old.kind then
      raise exception 'The document business and type cannot change.';
    end if;
    if new.revision_of_id is distinct from old.revision_of_id then
      raise exception 'The revision origin cannot change.';
    end if;
    new.source_quotation_id := old.source_quotation_id;
    new.source_quotation_number := old.source_quotation_number;
    new.created_by := old.created_by;
    new.created_at := old.created_at;
  end if;
  select * into biz from public.businesses where id = new.business_id;
  if not found then raise exception 'Choose an existing client business.'; end if;
  if biz.archived then raise exception 'Restore this business before creating or editing documents.'; end if;

  -- Editing an issued document: same number, one more edit.
  if tg_op = 'UPDATE' and old.status = 'issued' then
    if new.status <> 'issued' then
      raise exception 'An issued document can’t go back to being a draft.';
    end if;
    if exists (
      select 1 from public.invoice_tracking t
      where t.document_id = old.id and t.cancelled_at is not null
    ) then
      raise exception 'This invoice is cancelled. Restore it before editing it.';
    end if;
    if exists (
      select 1 from public.documents r
      where r.revision_of_id = old.id and r.status = 'issued'
    ) then
      raise exception 'This document was replaced by a revision. Edit the revision instead.';
    end if;
    new.number := old.number;
    new.requested_number := old.requested_number;
    new.issued_at := old.issued_at;
    new.issued_by := old.issued_by;
    new.edits := old.edits;
    if (to_jsonb(new) - bookkeeping) is distinct from (to_jsonb(old) - bookkeeping) then
      if old.kind = 'invoice' and biz.is_super and old.emailed_at is not null then
        raise exception 'This invoice was already emailed to the client, so it can’t be edited. Cancel it and issue a new invoice instead.';
      end if;
      select coalesce(sum(p.amount), 0) into paid
        from public.payments p where p.document_id = old.id;
      if new.total < paid then
        raise exception 'The new total is less than the R% already paid. Delete payments first, or keep the total at least that much.',
          to_char(paid, 'FM999999999990.00');
      end if;
      new.edits := old.edits + 1;
    end if;
    new.updated_at := now();
    return new;
  end if;

  if new.revision_of_id is not null then
    select * into source from public.documents where id = new.revision_of_id;
    if not found or source.status <> 'issued' or source.business_id <> new.business_id or source.kind <> new.kind then
      raise exception 'A revision must refer to an issued document of the same business and type.';
    end if;
  end if;
  if tg_op = 'INSERT' then
    if new.source_quotation_id is not null then
      select * into source from public.documents where id = new.source_quotation_id;
      if not found or source.kind <> 'quotation' or source.status <> 'issued' or source.business_id <> new.business_id then
        raise exception 'Only issued quotations of the same business can be converted.';
      end if;
      new.source_quotation_number := source.number;
    else
      new.source_quotation_number := null;
    end if;
    new.created_by := auth.uid();
    new.created_at := now();
  end if;

  new.edits := 0;
  new.requested_number := btrim(coalesce(new.requested_number, ''));
  new.number := '';
  if new.status = 'issued' then
    -- Serialise all issues for a business/type. Draft saves never take a number.
    perform pg_advisory_xact_lock(hashtextextended(new.business_id::text || ':' || new.kind, 0));
    if new.requested_number <> '' then
      -- The number chosen on the draft: not used by another issued document
      -- of this business and type, nor by one of their versions.
      if exists (
        select 1 from public.documents d
        where d.business_id = new.business_id and d.kind = new.kind
          and d.status = 'issued' and d.number = new.requested_number
      ) or exists (
        select 1 from public.invoice_versions v
          join public.documents d on d.id = v.document_id
        where v.business_id = new.business_id and d.kind = new.kind
          and v.number = new.requested_number
      ) then
        raise exception 'The number % is already used by another % of this business. Choose a different number or leave it empty for the next one.',
          new.requested_number, new.kind;
      end if;
      new.number := new.requested_number;
    else
      select substring(d.number from '(\d+)$') into highest
        from public.documents d
        where d.business_id = new.business_id and d.kind = new.kind
          and d.status = 'issued' and d.number ~ '\d$'
        order by substring(d.number from '(\d+)$')::numeric desc limit 1;
      next_number := (coalesce(highest::numeric, 0) + 1)::text;
      next_number := lpad(next_number, greatest(char_length(next_number), coalesce(char_length(highest), 4)), '0');
      prefix := btrim(case when new.kind = 'invoice' then biz.invoice_prefix else biz.quotation_prefix end);
      new.number := case when prefix = '' then '' else prefix || '-' end || next_number;
    end if;
    new.issued_at := now();
    new.issued_by := auth.uid();
  else
    new.issued_at := null;
    new.issued_by := null;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

-- A successful email marks its document emailed (first time only).
create function public.mark_document_emailed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'sent' then
    update public.documents
       set emailed_at = new.created_at
     where id = new.document_id and emailed_at is null;
  end if;
  return new;
end;
$$;
revoke execute on function public.mark_document_emailed() from public, anon, authenticated;

create trigger email_log_mark_emailed after insert on public.email_log
  for each row execute function public.mark_document_emailed();

commit;
