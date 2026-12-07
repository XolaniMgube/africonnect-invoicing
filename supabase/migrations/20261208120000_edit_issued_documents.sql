-- Editing issued invoices and quotations, with suffix numbers.
--
--   * An issued document can be edited. Its own number never changes
--     (INV-0002); each saved edit adds 1 to `edits`, and the app saves the
--     edited version as INV-0002-1, -2… in invoice_versions, the same counter
--     the payment updates use. The document stays one row in the list.
--   * A version that was emailed or downloaded never changes; until then
--     later edits and payments update it. Employees now mark a version given
--     out (sent_at) when they download its PDF.
--   * Versions now exist for quotations and for every business, not only
--     invoices of super businesses.
--   * A number chosen for a new document can't be an existing version's
--     number either (INV-0002-1).
begin;

alter table public.documents
  add column edits integer not null default 0
    constraint documents_edits check (edits >= 0);
alter table public.invoice_versions
  add column edits integer not null default 0
    constraint invoice_versions_edits check (edits >= 0);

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
    'number', 'requested_number', 'status', 'edits', 'issued_at', 'issued_by',
    'created_at', 'created_by', 'updated_at', 'revision_of_id',
    'source_quotation_id', 'source_quotation_number'];
begin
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

-- ───────────────────────────── Versions ─────────────────────────────

-- Any issued document of an active business can have versions.
create function public.require_versioned_document(target uuid)
returns public.documents
language plpgsql
set search_path = ''
as $$
declare
  doc public.documents%rowtype;
begin
  select * into doc from public.documents where id = target;
  if not found or doc.status <> 'issued' then
    raise exception 'Only issued documents have versions.';
  end if;
  if (select archived from public.businesses where id = doc.business_id) then
    raise exception 'Restore this business before recording changes.';
  end if;
  return doc;
end;
$$;
revoke execute on function public.require_versioned_document(uuid) from public, anon;
grant execute on function public.require_versioned_document(uuid) to authenticated;

-- Employees keep the pending version up to date (edits and payments) and
-- mark it given out when they download it; the send functions mark it sent.
-- A version's edit count always comes from its document.
create or replace function public.prepare_invoice_version()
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
      raise exception 'This version was already sent or downloaded and can’t change.';
    end if;
    new.document_id := old.document_id;
    new.business_id := old.business_id;
    new.version := old.version;
    new.number := old.number;
    new.created_at := old.created_at;
    if new.sent_at is not null then
      -- Given out (downloaded): nothing else changes.
      new.payments_key := old.payments_key;
      new.paid := old.paid;
      new.balance := old.balance;
      new.pdf_path := old.pdf_path;
      new.edits := old.edits;
      new.sent_at := now();
      new.updated_at := now();
      return new;
    end if;
    doc := public.require_versioned_document(old.document_id);
  else
    doc := public.require_versioned_document(new.document_id);
    if exists (
      select 1 from public.invoice_versions
      where document_id = doc.id and sent_at is null
    ) then
      raise exception 'This document already has an unsent version. Refresh the page and try again.';
    end if;
    new.business_id := doc.business_id;
    new.version := coalesce(
      (select max(version) from public.invoice_versions where document_id = doc.id), 0) + 1;
    new.number := doc.number || '-' || new.version;
    new.sent_at := null;
    new.created_at := now();
  end if;
  new.edits := doc.edits;
  if new.pdf_path !~ ('^' || new.business_id || '/' || new.document_id || '/v' || new.version || '-[0-9a-f]{8}\.pdf$') then
    raise exception 'The version’s PDF is stored in the wrong place.';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create or replace function public.guard_invoice_version_delete()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') and old.sent_at is not null then
    raise exception 'This version was already sent or downloaded and can’t be removed.';
  end if;
  return old;
end;
$$;

grant update (sent_at) on table public.invoice_versions to authenticated;

-- PDFs of issued quotations are stored too (originals and versions).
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
    where d.id = doc and d.business_id = biz and d.status = 'issued'
  );
exception when invalid_text_representation then
  return false;
end;
$$;

commit;
