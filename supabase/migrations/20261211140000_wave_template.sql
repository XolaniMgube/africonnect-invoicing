-- The Wave template (waves at the top and bottom, a solid colour table with
-- the totals inside, payment details and a signature). Only appearance;
-- existing businesses keep their template.
begin;

alter table public.businesses
  drop constraint businesses_template,
  add constraint businesses_template
    check (template in ('classic', 'executive', 'modern', 'wave'));

commit;
