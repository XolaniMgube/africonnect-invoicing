-- Default CC addresses (super businesses): up to two addresses copied on
-- every emailed invoice and reminder. The app pre-fills them in the send and
-- schedule forms, where they can be removed for that email; automatic
-- reminders (send-reminders) include them.
begin;

alter table public.businesses
  add column default_cc text[] not null default '{}'
    constraint businesses_default_cc check (
      cardinality(default_cc) <= 2
      and char_length(array_to_string(default_cc, ',')) <= 509
    );

commit;
