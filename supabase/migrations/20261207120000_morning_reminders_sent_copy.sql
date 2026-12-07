-- Reminders at 08:00, and copies of sent emails in the mailbox's Sent folder.
--
--   * Reminders now go out at 08:00 South African time instead of 12:00.
--     Scheduled or paused reminders still set for 12:00 move to 08:00 on the
--     same day (one due today after 08:00 goes at the next run).
--   * After an email is sent, the send functions save a copy in the
--     mailbox's Sent folder (IMAP, port 993, same login). The email log
--     records whether that worked; a failed copy never undoes the send.
begin;

update public.reminders
  set send_at = send_at - interval '4 hours'
  where status in ('scheduled', 'paused')
    and (send_at at time zone 'Africa/Johannesburg')::time = time '12:00';

alter table public.email_log
  add column sent_copy text not null default ''
    constraint email_log_sent_copy check (sent_copy in ('', 'saved', 'failed')),
  add column sent_copy_error text not null default '';

commit;
