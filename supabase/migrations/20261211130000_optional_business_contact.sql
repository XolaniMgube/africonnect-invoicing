-- A client business's contact email and address are optional (empty text,
-- as with phone and website). Documents simply leave them out, and emails
-- without a contact email get replies at the sending mailbox.
begin;

-- The original column checks (btrim(email) <> '' and btrim(address) <> ''),
-- found by definition so their generated names don't matter.
do $$
declare
  c record;
begin
  for c in
    select conname
    from pg_constraint
    where conrelid = 'public.businesses'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ~ 'btrim\((email|address)\)'
  loop
    execute format('alter table public.businesses drop constraint %I', c.conname);
  end loop;
end;
$$;

commit;
