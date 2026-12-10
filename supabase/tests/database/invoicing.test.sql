-- Database rules for Africonnect Invoicing. Run with `npm run db:test`
-- (local Supabase must be running). Everything happens in one transaction
-- that is rolled back, so no test data is left behind.
begin;
create extension if not exists pgtap with schema extensions;
select plan(170);

-- People: one employee, one signed-in user who is not an employee.
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000001', 'staff@africonnectsolutions.co.za'),
  ('00000000-0000-4000-8000-000000000002', 'stranger@example.com');
insert into public.employees (user_id, full_name)
  values ('00000000-0000-4000-8000-000000000001', 'Test Staff');

-- ─── Anonymous visitors see nothing ───
set local role anon;
select throws_ok(
  'select * from public.businesses',
  '42501', null, 'anonymous visitors cannot read businesses');
select throws_ok(
  'select * from public.documents',
  '42501', null, 'anonymous visitors cannot read documents');
reset role;

-- ─── Signed in, but not an employee ───
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000002","role":"authenticated"}';
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000002';
select ok(not public.is_employee(), 'a user who is not listed is not an employee');
select throws_ok(
  $$insert into public.businesses (id, name, email, address, invoice_prefix, quotation_prefix)
    values ('10000000-0000-4000-8000-000000000009', 'Sneaky', 'x@y.z', 'Somewhere', 'S-INV', 'S-QUO')$$,
  '42501', null, 'non-employees cannot add businesses');
reset role;

-- ─── Employee ───
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}';
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
select ok(public.is_employee(), 'a listed user is an employee');
select is(
  (select full_name from public.employees),
  'Test Staff', 'employees can read their own record');

select lives_ok(
  $$insert into public.businesses (id, name, email, address, invoice_prefix, quotation_prefix, tax_rate, vat)
    values ('10000000-0000-4000-8000-000000000001', 'Test Builders', 'hello@test.example', '1 Test Street', 'TB-INV', 'TB-QUO', 15, 'VAT-1'),
           ('10000000-0000-4000-8000-000000000002', 'Other Co', 'hi@other.example', '2 Other Street', 'OC-INV', 'OC-QUO', 0, '')$$,
  'employees can add businesses');
select lives_ok(
  $$insert into public.businesses (name, email, address, invoice_prefix, quotation_prefix, tax_rate)
    values ('No VAT number', 'a@b.c', 'Here', 'NV-INV', 'NV-QUO', 15)$$,
  'a new business can charge VAT without a registration number');
select lives_ok(
  $$update public.businesses set vat = '', tax_rate = 15
    where id = '10000000-0000-4000-8000-000000000001'$$,
  'business settings allow clearing the VAT number while keeping a positive rate');
select throws_ok(
  $$insert into public.businesses (name, email, address, invoice_prefix, quotation_prefix)
    values ('Same prefixes', 'a@b.c', 'Here', 'DOC', 'doc')$$,
  '23514', null, 'invoice and quotation prefixes must differ');
select is(
  (select template || ' ' || secondary_accent from public.businesses
   where id = '10000000-0000-4000-8000-000000000001'),
  'classic #C9A45C', 'businesses start with the Classic template');
select lives_ok(
  $$update public.businesses
    set template = 'executive', signatory_name = 'T. Example', closing_message = 'Thanks!'
    where id = '10000000-0000-4000-8000-000000000002'$$,
  'a business can switch to the Executive template');
select throws_ok(
  $$update public.businesses set template = 'fancy'
    where id = '10000000-0000-4000-8000-000000000002'$$,
  '23514', null, 'only known templates are accepted');
select lives_ok(
  $$update public.businesses set template = 'modern', website = 'www.example.co.za'
    where id = '10000000-0000-4000-8000-000000000002'$$,
  'a business can switch to the Modern template with a website');
select is(
  (select website from public.businesses where id = '10000000-0000-4000-8000-000000000001'),
  '', 'the website is optional');
select throws_ok(
  $$update public.businesses set website = repeat('w', 101)
    where id = '10000000-0000-4000-8000-000000000002'$$,
  '23514', null, 'the website has at most 100 characters');
select lives_ok(
  $$update public.businesses set default_cc = array['a@example.com', 'b@example.com']
    where id = '10000000-0000-4000-8000-000000000002'$$,
  'a business can have two default CC addresses');
select throws_ok(
  $$update public.businesses set default_cc = array['a@example.com', 'b@example.com', 'c@example.com']
    where id = '10000000-0000-4000-8000-000000000002'$$,
  '23514', null, 'at most two default CC addresses');

insert into public.customers (id, business_id, name) values
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'Customer A'),
  ('20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', 'Customer of Other Co');
select throws_ok(
  $$update public.customers set business_id = '10000000-0000-4000-8000-000000000002'
    where id = '20000000-0000-4000-8000-000000000001'$$,
  'P0001', 'Cannot move a record between businesses.',
  'customers cannot move between businesses');

-- A minimal document for business 1 / customer A.
create function pg_temp.new_doc(doc_id uuid, doc_kind text, extra jsonb default '{}')
returns void language sql as $$
  insert into public.documents
  select * from jsonb_populate_record(null::public.documents, jsonb_build_object(
    'id', doc_id,
    'business_id', '10000000-0000-4000-8000-000000000001',
    'customer_id', '20000000-0000-4000-8000-000000000001',
    'kind', doc_kind,
    'number', '',
    'status', 'draft',
    'document_date', '2026-11-05',
    'end_date', '2026-12-05',
    'terms', '', 'notes', '',
    'tax_rate', 15, 'discount_amount', 0, 'show_item_prices', true, 'requested_number', '',
    'lines', '[{"id":"l1","name":"Work","description":"","unit":"Item","quantity":1,"price":100}]'::jsonb,
    'snapshot', '{"issuer":{"id":"10000000-0000-4000-8000-000000000001"},"customer":{"id":"20000000-0000-4000-8000-000000000001"}}'::jsonb,
    'subtotal', 100, 'tax', 15, 'total', 115,
    'created_at', now(), 'updated_at', now()
  ) || extra);
$$;

select pg_temp.new_doc('30000000-0000-4000-8000-000000000001', 'invoice');
select pg_temp.new_doc('30000000-0000-4000-8000-000000000002', 'invoice');
select pg_temp.new_doc('30000000-0000-4000-8000-000000000003', 'quotation');
select is(
  array(select number from public.documents
        where business_id = '10000000-0000-4000-8000-000000000001' order by number),
  array['', '', ''],
  'drafts do not reserve official numbers');
select is(
  (select column_default from information_schema.columns
   where table_schema = 'public' and table_name = 'documents' and column_name = 'show_item_prices'),
  'true', 'documents show item prices unless told otherwise');
select is(
  (select created_by from public.documents where id = '30000000-0000-4000-8000-000000000001'),
  '00000000-0000-4000-8000-000000000001'::uuid,
  'documents record who created them');

select throws_ok(
  $$select pg_temp.new_doc('30000000-0000-4000-8000-000000000009', 'invoice',
      '{"customer_id":"20000000-0000-4000-8000-000000000002","snapshot":{"issuer":{"id":"10000000-0000-4000-8000-000000000001"},"customer":{"id":"20000000-0000-4000-8000-000000000002"}}}')$$,
  '23503', null, 'a document''s customer must belong to the same business');
select throws_ok(
  $$select pg_temp.new_doc('30000000-0000-4000-8000-000000000009', 'invoice',
      '{"snapshot":{"issuer":{"id":"10000000-0000-4000-8000-000000000002"},"customer":{"id":"20000000-0000-4000-8000-000000000001"}}}')$$,
  '23514', null, 'the snapshot must describe the document''s own business and customer');
select throws_ok(
  $$select pg_temp.new_doc('30000000-0000-4000-8000-000000000009', 'invoice', '{"total": 999}')$$,
  '23514', null, 'totals must add up');

-- Drafts can change; an empty number keeps the current one.
update public.documents set notes = 'Updated', number = ''
  where id = '30000000-0000-4000-8000-000000000001';
select is(
  (select notes || ' ' || number from public.documents where id = '30000000-0000-4000-8000-000000000001'),
  'Updated ', 'drafts can be edited without receiving a number');

-- Issuing records when and by whom; issued invoices can still be edited.
update public.documents set status = 'issued'
  where id = '30000000-0000-4000-8000-000000000001';
select ok(
  (select issued_at is not null and issued_by is not null
   from public.documents where id = '30000000-0000-4000-8000-000000000001'),
  'issuing records when and by whom');
update public.documents set updated_at = now(), number = 'X', edits = 5
  where id = '30000000-0000-4000-8000-000000000001';
select is(
  (select number || ' ' || edits from public.documents where id = '30000000-0000-4000-8000-000000000001'),
  'TB-INV-0001 0', 'saving an issued invoice unchanged counts no edit and keeps its number');
update public.documents set notes = 'Changed after issue', requested_number = 'Y'
  where id = '30000000-0000-4000-8000-000000000001';
select is(
  (select notes || ' ' || number || ' ' || edits || ' ' || requested_number from public.documents where id = '30000000-0000-4000-8000-000000000001'),
  'Changed after issue TB-INV-0001 1 ', 'an issued invoice can be edited: same number, one more edit');
update public.documents set notes = 'Updated'
  where id = '30000000-0000-4000-8000-000000000001';
select throws_ok(
  $$update public.documents set status = 'draft'
    where id = '30000000-0000-4000-8000-000000000001'$$,
  'P0001', 'An issued document can’t go back to being a draft.',
  'issued invoices cannot return to draft');
select throws_ok(
  $$delete from public.documents where id = '30000000-0000-4000-8000-000000000002'$$,
  '42501', null, 'documents cannot be deleted');
select throws_ok(
  $$delete from public.businesses where id = '10000000-0000-4000-8000-000000000002'$$,
  '42501', null, 'businesses cannot be deleted');

-- Customers and items can be deleted, unless a document uses the customer.
insert into public.customers (id, business_id, name) values
  ('20000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000001', 'Unused customer');
insert into public.items (id, business_id, name) values
  ('40000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'Old item'),
  ('40000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', 'Frozen item');
select throws_ok(
  $$delete from public.customers where id = '20000000-0000-4000-8000-000000000001'$$,
  '23503', null, 'a customer used by documents cannot be deleted');
-- A signed-in non-employee deletes nothing.
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000002","role":"authenticated"}';
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000002';
delete from public.customers where id = '20000000-0000-4000-8000-000000000003';
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}';
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
select ok(
  exists(select 1 from public.customers where id = '20000000-0000-4000-8000-000000000003'),
  'non-employees cannot delete customers');
select lives_ok(
  $$delete from public.customers where id = '20000000-0000-4000-8000-000000000003'$$,
  'employees can delete an unused customer');
select lives_ok(
  $$delete from public.items where id = '40000000-0000-4000-8000-000000000001'$$,
  'employees can delete items');
select is(
  (select count(*)::int from public.customers c, public.items i
   where c.id = '20000000-0000-4000-8000-000000000003'
      or i.id = '40000000-0000-4000-8000-000000000001'),
  0, 'deleted customers and items are gone');

-- Conversion: only from an issued quotation, and only once.
select throws_ok(
  $$select pg_temp.new_doc('30000000-0000-4000-8000-000000000004', 'invoice',
      '{"source_quotation_id":"30000000-0000-4000-8000-000000000003"}')$$,
  'P0001', 'Only issued quotations of the same business can be converted.',
  'draft quotations cannot be converted');
update public.documents set status = 'issued'
  where id = '30000000-0000-4000-8000-000000000003';
select is(
  (select edits from public.documents where id = '30000000-0000-4000-8000-000000000003'),
  0, 'a newly issued quotation has no edits');
select lives_ok(
  $$select pg_temp.new_doc('30000000-0000-4000-8000-000000000004', 'invoice',
      '{"source_quotation_id":"30000000-0000-4000-8000-000000000003","source_quotation_number":"FAKE"}')$$,
  'an issued quotation converts into an invoice');
select is(
  (select source_quotation_number from public.documents where id = '30000000-0000-4000-8000-000000000004'),
  'TB-QUO-0001', 'the linked quotation number comes from the database');
select throws_ok(
  $$select pg_temp.new_doc('30000000-0000-4000-8000-000000000005', 'invoice',
      '{"source_quotation_id":"30000000-0000-4000-8000-000000000003"}')$$,
  '23505', null, 'a quotation converts into at most one invoice');
select throws_ok(
  $$select pg_temp.new_doc('30000000-0000-4000-8000-000000000005', 'quotation',
      '{"source_quotation_id":"30000000-0000-4000-8000-000000000003"}')$$,
  '23514', null, 'only invoices can come from a quotation');

-- Archived businesses are frozen.
update public.businesses set archived = true
  where id = '10000000-0000-4000-8000-000000000001';
select throws_ok(
  $$insert into public.customers (business_id, name)
    values ('10000000-0000-4000-8000-000000000001', 'Late customer')$$,
  'P0001', 'Restore this business before editing its records.',
  'archived businesses accept no new customers');
select throws_ok(
  $$insert into public.items (business_id, name)
    values ('10000000-0000-4000-8000-000000000001', 'Late item')$$,
  'P0001', 'Restore this business before editing its records.',
  'archived businesses accept no new items');
select throws_ok(
  $$update public.documents set notes = 'x' where id = '30000000-0000-4000-8000-000000000002'$$,
  'P0001', 'Restore this business before creating or editing documents.',
  'drafts of archived businesses cannot change');
select throws_ok(
  $$delete from public.items where id = '40000000-0000-4000-8000-000000000002'$$,
  'P0001', 'Restore this business before editing its records.',
  'items of archived businesses cannot be deleted');
update public.businesses set archived = false
  where id = '10000000-0000-4000-8000-000000000001';
select lives_ok(
  $$insert into public.customers (business_id, name)
    values ('10000000-0000-4000-8000-000000000001', 'Welcome back')$$,
  'restored businesses accept records again');

-- Revisions are separate drafts and only receive a number when issued.
select lives_ok(
  $$select pg_temp.new_doc('30000000-0000-4000-8000-000000000020', 'invoice',
    '{"revision_of_id":"30000000-0000-4000-8000-000000000001","number":"9999"}')$$,
  'an issued invoice can have a draft revision');
select is(
  (select number from public.documents where id = '30000000-0000-4000-8000-000000000020'),
  '', 'a revision draft has no official number even if a client supplies one');
update public.documents set status = 'issued' where id = '30000000-0000-4000-8000-000000000020';
select is(
  (select number from public.documents where id = '30000000-0000-4000-8000-000000000020'),
  'TB-INV-0002', 'issuing the revision assigns the next official number');
select is(
  (select notes || ' ' || number from public.documents where id = '30000000-0000-4000-8000-000000000001'),
  'Updated TB-INV-0001', 'the original remains unchanged');
select throws_ok(
  $$select pg_temp.new_doc('30000000-0000-4000-8000-000000000021', 'quotation',
    '{"revision_of_id":"30000000-0000-4000-8000-000000000001"}')$$,
  'P0001', 'A revision must refer to an issued document of the same business and type.',
  'a revision cannot change document type');
select throws_ok(
  $$select pg_temp.new_doc('30000000-0000-4000-8000-000000000021', 'invoice',
    '{"revision_of_id":"30000000-0000-4000-8000-000000000002"}')$$,
  'P0001', 'A revision must refer to an issued document of the same business and type.',
  'a draft cannot be a revision origin');
select lives_ok(
  $$update public.businesses set invoice_prefix = '', quotation_prefix = ''
    where id = '10000000-0000-4000-8000-000000000001'$$,
  'invoice and quotation prefixes may be empty');
select pg_temp.new_doc('30000000-0000-4000-8000-000000000023', 'invoice', '{"status":"issued"}');
select is(
  (select number from public.documents where id = '30000000-0000-4000-8000-000000000023'),
  '0003', 'without a prefix, an issued number is just the digits');

-- Fixed discounts and the accounting identity are enforced for direct writes too.
select lives_ok(
  $$select pg_temp.new_doc('30000000-0000-4000-8000-000000000030', 'invoice',
    '{"discount_amount":10,"tax":13.5,"total":103.5}')$$,
  'a discounted invoice has balanced totals');
select throws_ok(
  $$select pg_temp.new_doc('30000000-0000-4000-8000-000000000031', 'quotation',
    '{"discount_amount":101,"tax":0,"total":-1}')$$,
  '23514', null, 'discount cannot exceed subtotal');
select throws_ok(
  $$select pg_temp.new_doc('30000000-0000-4000-8000-000000000032', 'invoice',
    '{"discount_amount":-1,"tax":15,"total":116}')$$,
  '23514', null, 'discount cannot be negative');
select throws_ok(
  $$select pg_temp.new_doc('30000000-0000-4000-8000-000000000033', 'invoice',
    '{"discount_amount":10,"tax":13.5,"total":115}')$$,
  '23514', null, 'total must subtract the discount');

reset role;

-- ─── Roles and super businesses ───
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000003', 'boss@africonnectsolutions.co.za');
insert into public.employees (user_id, full_name)
  values ('00000000-0000-4000-8000-000000000003', 'Boss');
select is(
  (select email from public.employees where user_id = '00000000-0000-4000-8000-000000000003'),
  'boss@africonnectsolutions.co.za', 'employees get their login email');
update public.employees set role = 'admin'
  where user_id = '00000000-0000-4000-8000-000000000003';

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}';
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
select ok(not public.is_admin(), 'employees start as staff');
select throws_ok(
  $$update public.businesses set is_super = true
    where id = '10000000-0000-4000-8000-000000000002'$$,
  'P0001', 'Only an admin can change which businesses are super businesses.',
  'staff cannot make a super business');
update public.employees set role = 'admin'
  where user_id = '00000000-0000-4000-8000-000000000001';
select ok(not public.is_admin(), 'staff cannot promote themselves');

set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000003","role":"authenticated"}';
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000003';
select ok(public.is_admin(), 'admins are recognised');
select lives_ok(
  $$update public.businesses set is_super = true
    where id = '10000000-0000-4000-8000-000000000002'$$,
  'admins can make a super business');
select is((select count(*)::int from public.employees), 2,
  'admins see every employee');

set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}';
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
select is(
  (select count(*)::int from public.businesses
   where id = '10000000-0000-4000-8000-000000000002'),
  0, 'staff without access cannot see a super business');
select is(
  (select count(*)::int from public.customers
   where business_id = '10000000-0000-4000-8000-000000000002'),
  0, 'nor its customers');
select throws_ok(
  $$insert into public.customers (business_id, name)
    values ('10000000-0000-4000-8000-000000000002', 'Sneaky')$$,
  '42501', null, 'nor add records to it');

set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000003","role":"authenticated"}';
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000003';
select lives_ok(
  $$insert into public.business_access (business_id, user_id)
    values ('10000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001')$$,
  'admins give staff access to a super business');

set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}';
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
select is(
  (select count(*)::int from public.businesses
   where id = '10000000-0000-4000-8000-000000000002'),
  1, 'staff with access see the super business');
select is(
  (select count(*)::int from public.customers
   where business_id = '10000000-0000-4000-8000-000000000002'),
  1, 'and its customers');
select throws_ok(
  $$insert into public.business_access (business_id, user_id)
    values ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001')$$,
  '42501', null, 'staff cannot give access');

set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000003","role":"authenticated"}';
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000003';
select throws_ok(
  $$update public.employees set role = 'staff'
    where user_id = '00000000-0000-4000-8000-000000000003'$$,
  'P0001', 'Keep at least one admin.', 'the last admin cannot be demoted');

-- ─── Payments, due dates and cancelling (super businesses) ───
update public.businesses set is_super = true where id = '10000000-0000-4000-8000-000000000001';
select pg_temp.new_doc('30000000-0000-4000-8000-000000000040', 'invoice', '{"status":"issued"}');
select lives_ok($$insert into public.payments (document_id, business_id, amount, paid_on, method)
    values ('30000000-0000-4000-8000-000000000040', '10000000-0000-4000-8000-000000000001', 50, '2026-11-10', 'eft')$$, 'part-payments are recorded');
select is(
  (select business_id::text from public.payments where document_id = '30000000-0000-4000-8000-000000000040'),
  '10000000-0000-4000-8000-000000000001', 'a payment belongs to its invoice''s business');
select throws_ok($$insert into public.payments (document_id, business_id, amount, paid_on, method)
    values ('30000000-0000-4000-8000-000000000040', '10000000-0000-4000-8000-000000000001', 70, '2026-11-10', 'eft')$$,
  'P0001', 'The payment is more than the balance due.', 'payments cannot exceed the total');
select throws_ok($$insert into public.payments (document_id, business_id, amount, paid_on, method)
    values ('30000000-0000-4000-8000-000000000040', '10000000-0000-4000-8000-000000000001', 0.005, '2026-11-10', 'eft')$$,
  '23514', null, 'payments are whole cents');
select lives_ok($$insert into public.payments (document_id, business_id, amount, paid_on, method)
    values ('30000000-0000-4000-8000-000000000040', '10000000-0000-4000-8000-000000000001', 65, '2026-11-10', 'eft')$$, 'the balance can be paid in full');
select throws_ok($$insert into public.payments (document_id, business_id, amount, paid_on, method)
    values ('30000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 10, '2026-11-10', 'eft')$$,
  'P0001', 'This invoice was replaced by a revision.', 'superseded invoices take no payments');
select throws_ok($$insert into public.payments (document_id, business_id, amount, paid_on, method)
    values ('30000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000001', 10, '2026-11-10', 'eft')$$,
  'P0001', 'Payments can be recorded only on issued invoices of super businesses.',
  'quotations take no payments');
select throws_ok(
  $$insert into public.invoice_tracking (document_id, business_id, cancelled_at)
    values ('30000000-0000-4000-8000-000000000040', '10000000-0000-4000-8000-000000000001', now())$$,
  'P0001', 'This invoice has payments recorded. Delete them before cancelling it.',
  'an invoice with payments cannot be cancelled');
select throws_ok(
  $$select pg_temp.new_doc('30000000-0000-4000-8000-000000000041', 'invoice',
    '{"revision_of_id":"30000000-0000-4000-8000-000000000040"}')$$,
  'P0001', 'This invoice has payments recorded. Delete them before editing it.',
  'an invoice with payments cannot be revised');
select lives_ok(
  $$insert into public.invoice_tracking (document_id, business_id, cancelled_at, cancel_reason)
    values ('30000000-0000-4000-8000-000000000023', '10000000-0000-4000-8000-000000000001', now(), 'Duplicate')$$,
  'an unpaid invoice can be cancelled');
select throws_ok($$insert into public.payments (document_id, business_id, amount, paid_on, method)
    values ('30000000-0000-4000-8000-000000000023', '10000000-0000-4000-8000-000000000001', 10, '2026-11-10', 'eft')$$,
  'P0001', 'Restore this invoice before recording a payment.', 'cancelled invoices take no payments');
select throws_ok(
  $$update public.documents set notes = 'Edit while cancelled' where id = '30000000-0000-4000-8000-000000000023'$$,
  'P0001', 'This invoice is cancelled. Restore it before editing it.', 'cancelled invoices cannot be edited');
select throws_like(
  $$update public.documents set subtotal = 10, tax = 0, total = 10 where id = '30000000-0000-4000-8000-000000000040'$$,
  '%less than the R115.00 already paid%', 'an edit cannot bring the total below what was paid');
select throws_ok(
  $$update public.invoice_tracking set due_date = '2020-01-01'
    where document_id = '30000000-0000-4000-8000-000000000023'$$,
  'P0001', 'The due date can’t be before the invoice date.', 'due dates follow the invoice date');
update public.invoice_tracking set cancelled_at = null
  where document_id = '30000000-0000-4000-8000-000000000023';
select is(
  (select cancel_reason from public.invoice_tracking
   where document_id = '30000000-0000-4000-8000-000000000023'),
  '', 'a restored invoice forgets its cancel reason');

set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}';
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
select is(
  (select count(*)::int from public.payments where document_id = '30000000-0000-4000-8000-000000000040'),
  0, 'staff without access cannot see a super business''s payments');

set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000003","role":"authenticated"}';
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000003';
select lives_ok(
  $$delete from public.payments where document_id = '30000000-0000-4000-8000-000000000040' and amount = 65$$,
  'payments can be deleted to correct mistakes');

-- ─── Emailing invoices ───
select throws_ok(
  $$update public.businesses set email_from = 'not an email' where id = '10000000-0000-4000-8000-000000000001'$$,
  '23514', null, 'the sender address must be an email address');
select lives_ok(
  $$update public.businesses set email_from = 'info@africonnectsolutions.co.za' where id = '10000000-0000-4000-8000-000000000001'$$,
  'a business can set its sender address');
select throws_ok(
  $$insert into public.email_log (document_id, business_id, recipients, subject, status)
    values ('30000000-0000-4000-8000-000000000040', '10000000-0000-4000-8000-000000000001', '{a@b.co}', 'Hi', 'sent')$$,
  '42501', null, 'only the email service writes the email log');
select lives_ok(
  $$insert into storage.objects (bucket_id, name)
    values ('invoice-pdfs', '10000000-0000-4000-8000-000000000001/30000000-0000-4000-8000-000000000040.pdf')$$,
  'an issued invoice''s PDF can be saved');
select throws_ok(
  $$insert into storage.objects (bucket_id, name)
    values ('invoice-pdfs', '10000000-0000-4000-8000-000000000001/30000000-0000-4000-8000-000000000002.pdf')$$,
  '42501', null, 'drafts have no saved PDF');
select throws_ok(
  $$insert into storage.objects (bucket_id, name)
    values ('invoice-pdfs', 'anything/else.pdf')$$,
  '42501', null, 'saved PDFs follow the business/invoice path');

-- ─── Own mailbox (SMTP) settings ───
select lives_ok(
  $$select public.set_mail_settings('10000000-0000-4000-8000-000000000001', 'Mail.Example.co.za', 465, 'info@example.co.za', 'secret')$$,
  'admins save a super business''s mail settings');
select throws_ok(
  $$select password_secret from public.mail_settings$$,
  '42501', null, 'nobody reads the password reference through the API');
select throws_ok(
  $$select * from public.mail_settings_for_send('10000000-0000-4000-8000-000000000001')$$,
  '42501', null, 'only the email function can read the password');
select ok(
  not has_table_privilege('anon', 'public.payments', 'select')
    and not has_table_privilege('authenticated', 'public.payments', 'update')
    and not has_table_privilege('authenticated', 'public.email_log', 'insert')
    and not has_table_privilege('authenticated', 'public.mail_settings', 'insert'),
  'table privileges are limited to what the app uses');
select lives_ok(
  $$select public.set_mail_settings('10000000-0000-4000-8000-000000000001', 'mail.example.co.za', 587, 'info@example.co.za', '')$$,
  'an empty password keeps the saved one');
select throws_ok(
  $$select public.set_mail_settings('10000000-0000-4000-8000-0000000000ff', 'mail.example.co.za', 465, 'x@y.co', 'p')$$,
  'P0001', 'Mail settings are for super businesses.', 'mail settings need a super business');
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}';
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
select throws_ok(
  $$select public.set_mail_settings('10000000-0000-4000-8000-000000000001', 'evil.example.com', 465, 'x@y.co', 'p')$$,
  'P0001', 'Only an admin can change mail settings.', 'staff cannot change mail settings');
select is((select count(*)::int from public.mail_settings), 0, 'staff cannot see mail settings');
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000003","role":"authenticated"}';
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000003';
reset role;
select is(
  (select host || ':' || port || ' ' || password from public.mail_settings_for_send('10000000-0000-4000-8000-000000000001')),
  'mail.example.co.za:587 secret', 'the password is stored encrypted and read back for sending');
set local role authenticated;

-- ─── Reminders: one per invoice; edit, pause, resume, cancel ───
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000003","role":"authenticated"}';
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000003';
select lives_ok($$insert into public.reminders (id, document_id, business_id, send_at, recipients, subject)
    values ('50000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000040', '10000000-0000-4000-8000-000000000001', now() + interval '3 days', '{client@x.co.za}', 'Reminder')$$, 'admins schedule a reminder');
select is(
  (select send_on = (send_at at time zone 'Africa/Johannesburg')::date from public.reminders where id = '50000000-0000-4000-8000-000000000001'),
  true, 'the reminder''s date is the South African date of its send time');
select throws_ok($$insert into public.reminders (id, document_id, business_id, send_at, recipients, subject)
    values ('50000000-0000-4000-8000-000000000004', '30000000-0000-4000-8000-000000000040', '10000000-0000-4000-8000-000000000001', now() + interval '1 day', '{client@x.co.za}', 'Reminder')$$,
  'P0001', 'This invoice already has a reminder. Edit, pause or cancel that one.', 'an invoice has one reminder at a time');
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}';
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
select throws_ok($$insert into public.reminders (id, document_id, business_id, send_at, recipients, subject)
    values ('50000000-0000-4000-8000-000000000004', '30000000-0000-4000-8000-000000000023', '10000000-0000-4000-8000-000000000001', now() + interval '1 day', '{client@x.co.za}', 'Reminder')$$,
  'P0001', 'Only an admin can schedule, change or cancel reminders.', 'staff cannot schedule reminders');
update public.reminders set status = 'cancelled' where id = '50000000-0000-4000-8000-000000000001';
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000003","role":"authenticated"}';
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000003';
select is((select status from public.reminders where id = '50000000-0000-4000-8000-000000000001'), 'scheduled',
  'staff cannot cancel reminders');
select lives_ok($$update public.reminders set status = 'paused' where id = '50000000-0000-4000-8000-000000000001'$$, 'admins pause a reminder');
select lives_ok(
  $$update public.reminders set subject = 'Changed', send_at = now() + interval '5 days', repeat_kind = 'working_days', repeat_every = 3
    where id = '50000000-0000-4000-8000-000000000001'$$,
  'admins edit a paused reminder');
select throws_ok($$update public.reminders set send_at = now() - interval '2 days' where id = '50000000-0000-4000-8000-000000000001'$$,
  'P0001', 'Choose today or a later date.', 'an edited reminder cannot move into the past');
select lives_ok($$update public.reminders set status = 'scheduled' where id = '50000000-0000-4000-8000-000000000001'$$, 'admins resume a reminder');
select is(
  (select status || ' ' || subject || ' ' || repeat_kind || ' ' || repeat_every from public.reminders where id = '50000000-0000-4000-8000-000000000001'),
  'scheduled Changed working_days 3', 'the edits are kept');
select lives_ok($$update public.reminders set status = 'cancelled' where id = '50000000-0000-4000-8000-000000000001'$$, 'admins cancel a reminder');
select is((select error from public.reminders where id = '50000000-0000-4000-8000-000000000001'), 'Cancelled by an admin.',
  'a cancelled reminder says who cancelled it');
select throws_ok($$update public.reminders set status = 'scheduled' where id = '50000000-0000-4000-8000-000000000001'$$,
  'P0001', 'Only a scheduled or paused reminder can be changed.', 'a cancelled reminder stays cancelled');
select lives_ok($$insert into public.reminders (id, document_id, business_id, send_at, recipients, subject)
    values ('50000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000040', '10000000-0000-4000-8000-000000000001', now() + interval '5 days', '{client@x.co.za}', 'Reminder')$$, 'after cancelling, a new reminder can be set');
update public.reminders set status = 'paused' where id = '50000000-0000-4000-8000-000000000002';
insert into public.business_access (business_id, user_id)
  values ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001');
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}';
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
select lives_ok(
  $$insert into public.payments (document_id, business_id, amount, paid_on, method)
    values ('30000000-0000-4000-8000-000000000040', '10000000-0000-4000-8000-000000000001', 65, '2026-11-12', 'eft')$$,
  'staff can still record the payment that settles an invoice with reminders');
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000003","role":"authenticated"}';
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000003';
select is(
  (select status || ': ' || error from public.reminders where id = '50000000-0000-4000-8000-000000000002'),
  'cancelled: Not sent: the invoice was paid.', 'paying in full cancels a paused reminder too');
select throws_ok($$insert into public.reminders (id, document_id, business_id, send_at, recipients, subject)
    values ('50000000-0000-4000-8000-000000000004', '30000000-0000-4000-8000-000000000040', '10000000-0000-4000-8000-000000000001', now() + interval '1 day', '{client@x.co.za}', 'Reminder')$$,
  'P0001', 'This invoice is already paid.', 'paid invoices take no reminders');
select lives_ok($$insert into public.reminders (id, document_id, business_id, send_at, recipients, subject, repeat_kind, repeat_every)
    values ('50000000-0000-4000-8000-000000000003', '30000000-0000-4000-8000-000000000023', '10000000-0000-4000-8000-000000000001', now(), '{client@x.co.za}', 'Reminder', 'minutes', 5)$$,
  'an unpaid invoice takes a reminder every 5 minutes (testing)');
update public.invoice_tracking set cancelled_at = now() where document_id = '30000000-0000-4000-8000-000000000023';
select is(
  (select status || ': ' || error from public.reminders where id = '50000000-0000-4000-8000-000000000003'),
  'cancelled: Not sent: the invoice was cancelled.', 'cancelling the invoice cancels its reminder');
update public.invoice_tracking set cancelled_at = null where document_id = '30000000-0000-4000-8000-000000000023';
insert into public.reminders (id, document_id, business_id, send_at, recipients, subject, rule_offset, series_id, repeat_kind, repeat_every)
  values ('50000000-0000-4000-8000-000000000009', '30000000-0000-4000-8000-000000000023', '10000000-0000-4000-8000-000000000001', now() + interval '1 day', '{a@b.co}', 'R', 7, '50000000-0000-4000-8000-0000000000aa', 'working_days', 3);
select is(
  (select coalesce(rule_offset::text, 'manual') || ' ' || coalesce(series_id::text, 'own series') || ' ' || repeat_kind
   from public.reminders where id = '50000000-0000-4000-8000-000000000009'),
  'manual own series working_days', 'reminders made in the app are manual and start their own series');
update public.reminders set status = 'cancelled' where id = '50000000-0000-4000-8000-000000000009';
select throws_ok($$insert into public.reminders (id, document_id, business_id, send_at, recipients, subject, repeat_kind, repeat_every)
    values ('50000000-0000-4000-8000-000000000011', '30000000-0000-4000-8000-000000000023', '10000000-0000-4000-8000-000000000001', now() + interval '1 day', '{client@x.co.za}', 'Reminder', 'days', 0)$$,
  '23514', null, 'repeats are every 1 to 30');
select throws_ok($$insert into public.reminders (id, document_id, business_id, send_at, recipients, subject, repeat_kind, repeat_every, repeat_until)
    values ('50000000-0000-4000-8000-000000000012', '30000000-0000-4000-8000-000000000023', '10000000-0000-4000-8000-000000000001', now() + interval '2 days', '{client@x.co.za}', 'Reminder', 'days', 7, public.sa_today())$$,
  '23514', null, 'a repeat cannot end before it starts');
select throws_ok($$select public.reminder_token_ok('x')$$,
  '42501', null, 'only the reminders function can check the job''s key');
reset role;
insert into public.reminders (document_id, business_id, send_at, recipients, subject)
  values ('30000000-0000-4000-8000-000000000023', '10000000-0000-4000-8000-000000000001', now(), '{a@b.co}', 'One');
select throws_ok(
  $$insert into public.reminders (document_id, business_id, send_at, recipients, subject)
    values ('30000000-0000-4000-8000-000000000023', '10000000-0000-4000-8000-000000000001', now(), '{a@b.co}', 'Two')$$,
  '23505', null, 'even the send function cannot give an invoice two active reminders');
delete from public.reminders where subject = 'One';
select ok(
  public.reminder_token_ok((select decrypted_secret from vault.decrypted_secrets where name = 'reminders_token'))
    and not public.reminder_token_ok('wrong'),
  'the job''s key is random and checked exactly');
select throws_ok($$select public.schedule_daily_reminders('http://evil.example.com')$$,
  'P0001', 'Use the project URL, e.g. https://abcd.supabase.co', 'the job only calls a Supabase project');
select public.schedule_daily_reminders('https://abcd.supabase.co');
select ok(
  (select schedule from cron.job where jobname = 'send-due-reminders') = '*/5 * * * *'
    and (select command from cron.job where jobname = 'send-due-reminders')
        like '%https://abcd.supabase.co/functions/v1/send-reminders%',
  'the reminders job runs every 5 minutes');
select ok(
  not exists (select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'businesses' and column_name in ('auto_reminders', 'reminder_offsets')),
  'automatic reminder rules are gone');
select throws_ok(
  $$insert into public.email_log (document_id, business_id, recipients, subject, status, sent_copy)
    values ('30000000-0000-4000-8000-000000000023', '10000000-0000-4000-8000-000000000001', '{a@b.co}', 'S', 'sent', 'maybe')$$,
  '23514', null, 'the email log records whether a copy was saved in Sent');

-- ─── Updated invoices (versions with payments) ───
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}';
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
select lives_ok(
  $$insert into public.invoice_versions (document_id, business_id, version, number, payments_key, paid, balance, pdf_path)
    values ('30000000-0000-4000-8000-000000000023', '10000000-0000-4000-8000-000000000001', 99, 'made up', 'abcdef12', 10, 55,
      '10000000-0000-4000-8000-000000000001/30000000-0000-4000-8000-000000000023/v1-abcdef12.pdf')$$,
  'staff who record payments save the updated invoice');
select is(
  (select version || ' ' || (number = (select d.number from public.documents d where d.id = '30000000-0000-4000-8000-000000000023') || '-1')
   from public.invoice_versions where document_id = '30000000-0000-4000-8000-000000000023'),
  '1 true', 'the first update is version 1, numbered with a -1 suffix');
select is(
  (select edits from public.invoice_versions where document_id = '30000000-0000-4000-8000-000000000023'),
  0, 'a version of an unedited invoice counts no edits');
select throws_ok(
  $$insert into public.invoice_versions (document_id, business_id, version, number, payments_key, paid, balance, pdf_path)
    values ('30000000-0000-4000-8000-000000000023', '10000000-0000-4000-8000-000000000001', 2, 'x', 'abcdef13', 20, 45,
      '10000000-0000-4000-8000-000000000001/30000000-0000-4000-8000-000000000023/v2-abcdef13.pdf')$$,
  'P0001', 'This document already has an unsent version. Refresh the page and try again.',
  'an unsent update is replaced, not added to');
select lives_ok(
  $$update public.invoice_versions set payments_key = '11111111', paid = 20, balance = 45,
      pdf_path = '10000000-0000-4000-8000-000000000001/30000000-0000-4000-8000-000000000023/v1-11111111.pdf'
    where document_id = '30000000-0000-4000-8000-000000000023'$$,
  'the unsent update follows later payments');
select throws_ok(
  $$update public.invoice_versions set pdf_path = 'elsewhere.pdf' where document_id = '30000000-0000-4000-8000-000000000023'$$,
  'P0001', 'The version’s PDF is stored in the wrong place.', 'updated PDFs stay next to their invoice');
select is(
  public.invoice_pdf_path_ok('10000000-0000-4000-8000-000000000001/30000000-0000-4000-8000-000000000023/v1-11111111.pdf'),
  true, 'employees may store and read updated invoice PDFs');
select lives_ok(
  $$update public.invoice_versions set sent_at = '2000-01-01', paid = 999
    where document_id = '30000000-0000-4000-8000-000000000023'$$,
  'employees mark a version given out when they download it');
select ok(
  (select sent_at = now() and paid = 20 from public.invoice_versions
   where document_id = '30000000-0000-4000-8000-000000000023'),
  'marking it given out records only the time');
select throws_ok(
  $$update public.invoice_versions set paid = 1 where document_id = '30000000-0000-4000-8000-000000000023'$$,
  'P0001', 'This version was already sent or downloaded and can’t change.', 'a sent update never changes');
select throws_ok(
  $$delete from public.invoice_versions where document_id = '30000000-0000-4000-8000-000000000023'$$,
  'P0001', 'This version was already sent or downloaded and can’t be removed.', 'a sent update is kept');
select lives_ok(
  $$insert into public.invoice_versions (document_id, business_id, version, number, payments_key, paid, balance, pdf_path)
    values ('30000000-0000-4000-8000-000000000023', '10000000-0000-4000-8000-000000000001', 1, 'x', '22222222', 30, 35,
      '10000000-0000-4000-8000-000000000001/30000000-0000-4000-8000-000000000023/v2-22222222.pdf')$$,
  'after a send, the next payment change starts the next version');
select is(
  (select string_agg(version::text, ',' order by version) from public.invoice_versions where document_id = '30000000-0000-4000-8000-000000000023'),
  '1,2', 'versions count up');
select lives_ok(
  $$delete from public.invoice_versions where document_id = '30000000-0000-4000-8000-000000000023' and sent_at is null$$,
  'an unsent update can be removed (its payments were deleted)');
update public.documents set notes = 'Quote edit' where id = '30000000-0000-4000-8000-000000000003';
select lives_ok(
  $$insert into public.invoice_versions (document_id, business_id, version, number, payments_key, paid, balance, pdf_path, edits)
    values ('30000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000001', 9, 'x', 'abcdef12', 0, 0,
      '10000000-0000-4000-8000-000000000001/30000000-0000-4000-8000-000000000003/v1-abcdef12.pdf', 7)$$,
  'an edited quotation gets versions too');
select is(
  (select number || ' ' || edits from public.invoice_versions where document_id = '30000000-0000-4000-8000-000000000003'),
  'TB-QUO-0001-1 1', 'a version is numbered from its document and counts its edits');
select is(
  public.invoice_pdf_path_ok('10000000-0000-4000-8000-000000000001/30000000-0000-4000-8000-000000000003/v1-abcdef12.pdf'),
  true, 'quotation PDFs can be stored');
select throws_ok(
  $$select pg_temp.new_doc('30000000-0000-4000-8000-000000000063', 'quotation',
      '{"status":"issued","requested_number":"TB-QUO-0001-1"}')$$,
  'P0001', null, 'a chosen number cannot repeat a version''s number');
reset role;

-- ─── Choosing the number ───
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000003","role":"authenticated"}';
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000003';
select lives_ok(
  $$select pg_temp.new_doc('30000000-0000-4000-8000-000000000060', 'invoice',
      '{"status":"issued","requested_number":" 0015 "}')$$,
  'a draft can be issued with a chosen number');
select is(
  (select number from public.documents where id = '30000000-0000-4000-8000-000000000060'),
  '0015', 'the chosen number is used (trimmed)');
select pg_temp.new_doc('30000000-0000-4000-8000-000000000061', 'invoice', '{"status":"issued"}');
select is(
  (select number from public.documents where id = '30000000-0000-4000-8000-000000000061'),
  '0016', 'later documents continue from the chosen number');
select throws_ok(
  $$select pg_temp.new_doc('30000000-0000-4000-8000-000000000062', 'invoice',
      '{"status":"issued","requested_number":"0015"}')$$,
  'P0001', null, 'a chosen number cannot repeat an issued one');
reset role;

-- ─── Emailed invoices of super businesses are locked ───
select pg_temp.new_doc('30000000-0000-4000-8000-000000000064', 'invoice', '{"status":"issued"}');
select pg_temp.new_doc('30000000-0000-4000-8000-000000000065', 'invoice', '{"status":"issued"}');
insert into public.email_log (document_id, business_id, recipients, subject, status)
  values ('30000000-0000-4000-8000-000000000065', '10000000-0000-4000-8000-000000000001', '{a@b.co}', 'S', 'failed');
select is(
  (select emailed_at from public.documents where id = '30000000-0000-4000-8000-000000000065'),
  null, 'a failed email doesn''t mark the invoice emailed');
insert into public.email_log (document_id, business_id, recipients, subject, status)
  values ('30000000-0000-4000-8000-000000000064', '10000000-0000-4000-8000-000000000001', '{a@b.co}', 'S', 'sent');
select ok(
  (select emailed_at is not null from public.documents
   where id = '30000000-0000-4000-8000-000000000064'),
  'a sent email marks the invoice emailed');
insert into public.email_log (document_id, business_id, recipients, subject, status)
  values ('30000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000001', '{a@b.co}', 'S', 'sent');
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000003","role":"authenticated"}';
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000003';
select throws_ok(
  $$update public.documents set notes = 'More work' where id = '30000000-0000-4000-8000-000000000064'$$,
  'P0001', 'This invoice was already emailed to the client, so it can’t be edited. Cancel it and issue a new invoice instead.',
  'an emailed invoice of a super business can''t be edited');
select lives_ok(
  $$update public.documents set emailed_at = null where id = '30000000-0000-4000-8000-000000000064'$$,
  'saving without changes still works');
select isnt(
  (select emailed_at from public.documents where id = '30000000-0000-4000-8000-000000000064'),
  null, 'employees can''t clear the emailed mark');
select lives_ok(
  $$insert into public.payments (document_id, business_id, amount, paid_on, method)
    values ('30000000-0000-4000-8000-000000000064', '10000000-0000-4000-8000-000000000001', 15, '2026-11-10', 'eft')$$,
  'payments are still recorded on an emailed invoice');
select lives_ok(
  $$update public.documents set notes = 'Still editable' where id = '30000000-0000-4000-8000-000000000065'$$,
  'an invoice that wasn''t emailed can still be edited');
select lives_ok(
  $$update public.documents set notes = 'Emailed quote edit' where id = '30000000-0000-4000-8000-000000000003'$$,
  'emailed quotations can still be edited');
reset role;

-- ─── Default terms ───
select is(
  (select payment_terms || '|' || quotation_terms from public.businesses where id = '10000000-0000-4000-8000-000000000001'),
  '|', 'new businesses start with empty default terms');
select throws_ok(
  $$update public.businesses set payment_terms = repeat('x', 1001) where id = '10000000-0000-4000-8000-000000000001'$$,
  '23514', null, 'default terms are at most 1,000 characters');

-- ─── Logo storage ───
select is(
  (select public from storage.buckets where id = 'business-logos'),
  true, 'the logo bucket is public so logos print on documents');
select is(
  (select file_size_limit from storage.buckets where id = 'business-logos'),
  3145728::bigint, 'logos are limited to 3 MB');

select * from finish();
rollback;
