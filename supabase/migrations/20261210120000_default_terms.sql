-- Default payment terms (invoices) and quotation terms, per business.
--
--   * New invoices and quotations start with the business's default terms
--     (and its default notes, as before); both stay editable per document.
--     An empty default leaves the field empty.
--   * Existing businesses get the text the app wrote automatically until
--     now, so their next documents look the same.
begin;

alter table public.businesses
  add column payment_terms text not null default ''
    constraint businesses_payment_terms_length check (char_length(payment_terms) <= 1000),
  add column quotation_terms text not null default ''
    constraint businesses_quotation_terms_length check (char_length(quotation_terms) <= 1000);

update public.businesses
   set payment_terms = 'Payment within ' || payment_days || ' days.',
       quotation_terms = 'Quotation valid for ' || validity_days || ' days.';

commit;
