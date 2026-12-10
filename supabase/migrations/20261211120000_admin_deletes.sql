-- Admins can permanently delete an invoice or quotation, or a whole client
-- business. Staff can't (the functions refuse them, and there is still no
-- delete policy on documents or businesses).
--
--   * Deleting a document also deletes its payments, tracking, saved versions,
--     email log and reminders. Another document that was converted from it or
--     revised from it keeps its own number and simply loses that link.
--   * Deleting a business deletes everything that belongs to it: documents
--     (with the records above), customers, items, staff access and mail
--     settings (with the saved mailbox password).
--   * Saved PDFs and logos stay in storage; nobody can read a deleted
--     document's PDF because the path check needs the document.
begin;

create function public.delete_document(target uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  biz uuid;
begin
  if not public.is_admin() then
    raise exception 'Only an admin can delete documents.';
  end if;
  select business_id into biz from public.documents where id = target;
  if biz is null then
    raise exception 'This document no longer exists.';
  end if;
  if exists (select 1 from public.businesses where id = biz and archived) then
    raise exception 'Restore this business before editing its records.';
  end if;

  -- Links from other documents. documents_prepare never lets these change, so
  -- it is paused for just these two statements (this transaction only).
  if exists (
    select 1 from public.documents
    where source_quotation_id = target or revision_of_id = target
  ) then
    alter table public.documents disable trigger documents_prepare;
    update public.documents set source_quotation_id = null
      where source_quotation_id = target;
    update public.documents set revision_of_id = null
      where revision_of_id = target;
    alter table public.documents enable trigger documents_prepare;
  end if;

  delete from public.reminders
    where document_id = target
       or email_log_id in (select id from public.email_log where document_id = target);
  delete from public.payments where document_id = target;
  delete from public.invoice_tracking where document_id = target;
  delete from public.invoice_versions where document_id = target;
  delete from public.email_log where document_id = target;
  delete from public.documents where id = target;
end;
$$;

create function public.delete_business(target uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  secret uuid;
begin
  if not public.is_admin() then
    raise exception 'Only an admin can delete client businesses.';
  end if;
  if not exists (select 1 from public.businesses where id = target) then
    raise exception 'This business no longer exists.';
  end if;

  -- The record guards refuse changes to an archived business.
  update public.businesses set archived = false where id = target and archived;

  delete from public.reminders where business_id = target;
  delete from public.payments where business_id = target;
  delete from public.invoice_tracking where business_id = target;
  delete from public.invoice_versions where business_id = target;
  delete from public.email_log where business_id = target;
  -- One statement, so links between its own documents don't block it.
  delete from public.documents where business_id = target;
  delete from public.customers where business_id = target;
  delete from public.items where business_id = target;

  select password_secret into secret
    from public.mail_settings where business_id = target;
  delete from public.mail_settings where business_id = target;
  if secret is not null then
    delete from vault.secrets where id = secret;
  end if;

  -- business_access goes with it (on delete cascade).
  delete from public.businesses where id = target;
end;
$$;

revoke execute on function public.delete_document(uuid) from public, anon;
revoke execute on function public.delete_business(uuid) from public, anon;
grant execute on function public.delete_document(uuid) to authenticated;
grant execute on function public.delete_business(uuid) to authenticated;

commit;
