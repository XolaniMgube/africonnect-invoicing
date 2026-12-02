-- The Modern template (colour ring behind the title, tinted total and banking
-- card, contact bar at the bottom) and an optional business website, shown on
-- that contact bar. Only appearance; existing businesses keep their template.
begin;

alter table public.businesses
  drop constraint businesses_template,
  add constraint businesses_template check (template in ('classic', 'executive', 'modern')),
  add column website text not null default ''
    constraint businesses_website check (char_length(website) <= 100);

commit;
