# Changelog

## 2026-12-11

- **Admins can delete invoices, quotations and client businesses.** Documents get a delete (bin) button in the document list and on the document page; to confirm, you type the document number (or DELETE for a draft that has no number yet). Deleting one also removes its payments, emails and reminders. A document converted or revised from it stays as it is and only loses the link. Businesses get a delete button on their card, and you have to type the business's name to confirm; this deletes the business with all its documents, customers, items, access and mail settings. Staff don't see these buttons, and the database refuses them anyway. Documents of an archived business can't be deleted until it's restored. Archiving is still there for keeping records. Apply `20261211120000_admin_deletes.sql`.
- **A business's contact email and address are now optional** when adding or editing it. Invoices and quotations leave out whatever is empty. When there's no contact email, replies to emailed invoices go to the sending mailbox. Apply `20261211130000_optional_business_contact.sql`.
- **Document colours are now called Primary colour and Secondary colour.** Classic uses only the primary colour; Executive and Modern use both.
- **Colours are hex codes only.** Each colour field has a swatch and a hex box. Clicking the swatch opens a picker with a shade square, a hue slider and eight calm quick picks, and it only ever shows the hex code. You can paste into the box: a missing # is added, extra #s are dropped, and a code inside other text (e.g. `color: #0b2a3b;`) is picked out. A 3-digit code like #ABC becomes #AABBCC.
- **New businesses start with grey document colours** (#2E3A46 and #6B7785). They apply to every template until you change them, and **Use default greys** puts them back. Existing businesses keep their colours.
- **Colours from the logo:** uploading a logo sets the primary and secondary colours to calmer, darker versions of the logo's main colours, dark enough for white text on top. **Match logo colours** does the same for a logo that's already saved. Black, white and grey logos leave the colours as they are.
- **New Wave template.** It has waves at the top and bottom in the primary and secondary colours and a large INVOICE or QUOTATION title. The table is solid primary colour with numbered rows, and the subtotal, VAT and grand total sit inside it. Payment Information is at the bottom, and the document ends with the signature on an underline and the signatory's title under it (bottom right, beside the terms and notes). It also prints everything the other templates do: the business's contact, registration and VAT details under the logo, the due date, discounts, payments and balance, terms and notes, hidden prices, the draft stamp, and continuation pages. Template cards now show only the template's name. Apply `20261211140000_wave_template.sql`.
- **Business settings has a section list on the right** (Business identity, Banking details, Document preferences, Document design). It highlights the section you're scrolled to, and clicking a section scrolls to it. It's hidden on narrower screens.
- **The due date has its own card**, above Payments. Changing it starts with **Change due date**, which opens a date field with **Cancel** and **Save due date** on the same row. Escape cancels.
- **Recording a payment opens a dialog.** The amount starts empty, with a **Full balance** button to fill it in. The save button shows the amount (e.g. **Record R 500,00**) and stays disabled until the amount is valid. **Record payment** is now an outlined button, so it's no longer the boldest button on the page.

## 2026-12-10

- **New look for every form field.** Text boxes, number and email fields, text areas and search boxes are now 44 px high with a 14 px font. They show a green border and soft green ring while you type and a red border when a value is invalid, and they don't shift when their state changes. The colours are design tokens (`--af-*` at the top of `globals.css`).
- **Custom dropdowns** replace the browser's own select boxes everywhere: business status, document and category filters, document type, issuing business, unit, payment method, reminder repeat, mail port and user role. Menus float above cards and dialogs, open upwards when there's no room below, mark the chosen option with a tick, and work with the keyboard (arrows, typing to jump, Enter, Escape). Long lists, and the issuing business in **Create document**, have a search box in the menu; the separate “Find an issuing business” box is gone.
- **Date fields are typed as DD/MM/YYYY** everywhere, whatever the browser's language (slashes are added as you type), and have a calendar button that opens a branded calendar (keyboard: arrows, Page Up/Down; **Today** button). Dates are still saved the same way.
- **Search boxes** get a clear (×) button. Required fields show a red asterisk after the label. Checkboxes use the brand green.
- **Add a client business is now four steps:** Business identity, Banking details, Document preferences and Document design, with a step list on the left (the current step highlighted, finished steps ticked). Each step's required fields are checked before **Continue**; **Back** keeps what was entered, and **Save business** is on the last step. **Business settings** shows the same four parts on one page, with the save bar staying at the bottom of the screen.
- **Forms and dialogs:** dialogs keep their title and buttons in place while only the form scrolls, and their forms are grouped into titled sections with fields sized to their content (customer, item, email, reminder and mail settings forms). Customer and item dialogs have a **Cancel** button.
- **Sidebar and overview tidy-up:** new dashboard logo, wider sidebar, “INVOICING TOOL” label, the open business's name in green, no subtitles under page titles, and darker, slightly larger supporting text.

## 2026-12-08

- **Editing issued invoices and quotations** (every business): **Edit invoice** / **Edit quotation** now edits the document in place instead of creating a separate draft revision. It stays one document; the edited version gets the original number with a suffix (`INV-0002-1`, `-2`…), sharing the counter with payment updates. Until that version is emailed or downloaded, further edits keep its number; after that the next edit gets the next one. Each version's PDF is kept, and the original's is stored before the first edit. A cancelled invoice can't be edited, and an edit can't bring the total below what was paid.
- The **number field** of a new invoice or quotation shows the actual next number instead of a placeholder. It can still be changed; a number that's already used (by a document or a version) opens a dialog suggesting the next number and puts it back. Later documents continue from the highest number.
- **Super business invoices can't be edited once emailed** (by Send invoice or a reminder): the client already has it, so **Edit invoice** is replaced by a note to cancel it and issue a new invoice. Payments can still be recorded. Quotations and invoices of other businesses stay editable; downloading doesn't lock.
- **Email quotations** (super businesses): issued quotations have an **Email** section with **Send quotation**, using the same mailbox and the default CC (removable; more addresses can be added). The email attaches the quotation PDF and shows its total. No reminders or payments for quotations.
- **Statuses show whether a document was sent**: **Issued** now means issued but not yet emailed. A super business's invoice becomes **Unpaid** (or **Overdue** after the due date) once emailed by Send invoice or a reminder; payments recorded before that still show **Partially paid** / **Paid**. Quotations go from **Issued** to **Emailed**. The status filter follows (Issued = not sent; quotations can filter by Emailed).
- **Default payment terms, quotation terms and notes** per business (Add business and Business settings). New invoices and quotations start with them and they stay editable; an empty default leaves the field empty. Existing businesses got the text the app wrote automatically until now (“Payment within 30 days.” / “Quotation valid for 14 days.”). Apply `20261210120000_default_terms.sql`.
- **Invoices print their due date again**, in every template (Classic and Executive with the invoice date, Modern under the customer). It's the invoice date plus the business's **Payment period**, now set for every business (not only super businesses) and changeable on each invoice. Changing the due date in an issued invoice's **Payments** section only affects Overdue and reminders; the invoice keeps the date it was issued with.
- **Every template prints the terms and the notes** under their own headings (Classic side by side; Executive and Modern beside the payment card). Modern no longer labels the notes “Payment terms”; Classic's terms line moved down beside the notes. A test checks every template, including future ones.
- The document list is sorted by **document date**, newest first (it was sorted by when each document was last saved, so an edit moved it to the top).
- Apply `20261208120000_edit_issued_documents.sql`, then `20261209120000_lock_emailed_invoices.sql`; redeploy `send-invoice` and `send-reminders`.

## 2026-12-07

- Reminders go out at **08:00** (South African time) instead of 12:00; reminders already scheduled for 12:00 move to 08:00 on the same day. A new reminder's start date defaults to 7 days from today (still changeable).
- Sent emails (invoices, reminders and the test email) are now **copied to the mailbox's Sent folder** over IMAP (port 993, same login), so they show in webmail and Outlook. A failed copy doesn't undo the send; the email history shows "Copy saved in Sent" or why it wasn't copied.
- The demo invoices' due dates moved far ahead so they no longer turn overdue on their own.
- Apply `20261207120000_morning_reminders_sent_copy.sql`, then redeploy `send-invoice` and `send-reminders`.

## 2026-12-05

- Reminders reworked: the **Reminders** section appears once an invoice has been emailed; an invoice has **one reminder at a time** with a start date and **Repeat** (no repeat, every 3/5/7 working days, or every 5 minutes for testing). The reminder can be edited, paused, resumed, sent now or cancelled. Reminders go out at 12:00; the Supabase job now runs every 5 minutes. The automatic reminder rules (days after the due date) were removed.
- **Updated invoices**: with payments recorded, emails and reminders send the invoice with **Payments received**, **Amount paid** and **Balance due** printed (all three templates), numbered `LCI-0006-1`, `-2`… The number is given when it's first sent; it stays one document, and the list shows the latest number sent. A payment recorded after a reminder was set is still on the invoice it sends.
- Apply `20261205120000_reminders_and_versions.sql`, then redeploy `send-reminders` and `send-invoice`.

## 2026-12-04

- Default CC addresses (super businesses): up to two in business settings (**Default CC 1/2**). They’re pre-filled as chips in **Send invoice** and **Schedule reminder**, where each can be removed for that email (more can be added), and automatic reminders include them. Apply `20261204120000_default_cc.sql` and redeploy `send-reminders`.

## 2026-12-02

- Added the **Modern** document template (based on the Lumina Cube invoice): a colour ring behind the title with the business registration number, the document number and date (positioned as in the original design; a converted invoice’s quotation reference sits under the customer), a rounded table header, a tinted Grand Total bar and Banking Details card, Payment Terms (the notes), and a contact bar at the bottom of every page with the website, phone and email. Free lines (price 0) read “Included”. Uses the main colour and a contact bar colour. Businesses get an optional **Website** field. Apply `20261202130000_modern_template.sql`.
- Quotation and invoice numbers can be chosen on a draft (e.g. QUO-0015 to continue a client’s own numbering). Empty still means the next number. The chosen number is used on issue unless an issued document of that business and type already has it; later documents continue from it. Apply `20261202120000_requested_numbers.sql`.
- Super businesses: adding an item from the catalogue to a quotation or invoice copies its description onto the line, so it prints under the item name (both templates, preview and PDF). The line’s description stays editable and always has a box; the catalogue isn’t changed. Other businesses are unchanged.

## 2026-11-22

- Classic template (preview and PDF): the business phone number is on its own line below the email address, and the branch code on its own line below the account number. Section spacing in the PDF was tightened slightly so short invoices still fit on one page, and a notes heading is never left alone at the bottom of a page.
- Removed the **Receivables** page (sidebar link, page and its calculations). Payments, due dates and reminders on invoices are unchanged.

## 2026-11-20

- Added repeating reminders: when scheduling a reminder, **Repeat** every N days or every N working days (weekends and South African public holidays skipped), optionally until a date. Each send schedules the next; the repeat stops when the invoice is paid, cancelled or replaced, after the end date, or when the next one is cancelled. Apply `20261120120000_recurring_reminders.sql` and redeploy `send-reminders`.

## 2026-11-14

- Added automatic reminders (super businesses, Admins): Business settings → **Automatic reminders** (on/off, days relative to the due date; default due date, +7, +14). The daily 12:00 run reminds every unpaid issued invoice on those days, once per day chosen, catching up a missed day within 3 days. Invoices show their automatic plan (Upcoming / Sent / Missed…) with **Pause/Resume**, and flag customers without an email address. Apply `20261114140000_reminder_rules.sql` and redeploy `send-reminders`.

- Added scheduled payment reminders (super businesses, Admins): schedule on an issued invoice (date, To, CC, subject, message), cancel, or **Send now**. A daily job at 12:00 SAST (pg_cron) calls the new `send-reminders` Edge Function, which sends through the business’s mailbox with the invoice attached and that day’s balance. Paying in full or cancelling the invoice cancels its scheduled reminders. Apply `20261114130000_reminders.sql`, deploy `send-reminders` (and redeploy `send-invoice`), then run `select public.schedule_daily_reminders('https://<ref>.supabase.co');` once.

- **Send invoice** now emails through the business’s own mailbox (e.g. Afrihost cPanel, port 465) instead of Resend; Resend has been removed. A business without a saved mailbox gets a clear message, and refusals from the mail server are logged with its reason. The mail settings warn when the login differs from “Send invoices from”. Redeploy `send-invoice`.

- Added own-mailbox email settings for super businesses (Admins): outgoing server, port, mailbox and password (encrypted in Supabase Vault, readable only by the send function), and **Send test email**, which emails the admin through that mailbox (e.g. Afrihost cPanel) to prove it works. A small built-in SMTP client; no third-party service. Apply `20261114120000_mail_settings.sql` and redeploy `send-invoice`.
- Tightened table privileges on tables added since the first migration (Supabase’s defaults granted everything; row-level security already refused those requests).

## 2026-11-13

- Added emailing invoices for super businesses: **Send invoice** (To, CC, subject, message; PDF attached) and an email history on each issued invoice, a **Send invoices from** setting, and the `send-invoice` Edge Function using Resend. PDFs of issued invoices are saved for emailing. Apply `20261113150000_email.sql`, then follow README → Email invoices (Resend). The browser-only demo records sends as “Demo” without emailing.

- Added **Receivables** for super businesses: outstanding and overdue totals, overdue by age, open invoices (most overdue first) and an owed-by-customer summary, with business and customer filters. No database change.

- Added payments for super businesses: a **Payments** panel on issued invoices (record part or full payments, delete mistakes, change the due date, cancel/restore), statuses **Unpaid / Partially paid / Paid / Overdue / Cancelled** in lists and filters, and a payment period setting. Due dates are never printed. Any business: an invoice replaced by an issued revision shows **Superseded**. An invoice with payments can’t be revised or cancelled. Apply `20261113140000_payments.sql`.

- Added roles and super businesses. Employees are **Admin** or **Staff**; Admins use the new **Users & access** page to change roles, mark super businesses and choose which Staff can see each one. Super businesses are hidden from other Staff, enforced by the database. Apply `20261113130000_roles_super_businesses.sql`, then make the first Admin (README → Connect Supabase, step 6).

- Added **Show item prices on the document** to the invoice/quotation editor (all businesses, both templates). When off, documents print Description, Qty and Total only. Apply `20261113120000_show_item_prices.sql` to Supabase.
- Fixed: **Download PDF** on a document with unsaved changes asked “Leave and discard them?” and cancelling blocked the download. Download links no longer trigger the unsaved-changes warning.

## 2026-11-12

- Executive template: removed the closing line beside the total (and its “Closing message” setting) and the “Payment within … days.” terms line. The Total box now sits on its own at the right.

- Executive template PDFs: the Contact Us block now appears once, on the last page (with the signature), instead of on every page of a multipage document.

- Added a **Templates** page to the sidebar: browse the templates with usage counts, preview each as an invoice or quotation with fictional sample details, and download a sample PDF. Each business still chooses its template, colours and signature in its settings.

- Added document templates. Each business chooses one in its add/edit form, with a **Preview design** sample: **Classic** (unchanged) or the new **Executive** design, which uses two colours, rounded table header and total, a payment card, a closing message, a Contact Us footer, a handwritten-style signature (signatory name and title) and a striped bottom band. Issued documents keep the template they were issued with. Bundled Poppins and Kristi fonts (OFL). Apply `20261112160000_document_templates.sql` to Supabase.

- Customers and items & services can be deleted (with confirmation). Customers used by any invoice or quotation are kept so those documents stay complete; deleting an item leaves existing document lines unchanged. Item archiving is removed: previously archived items reappear in the catalogue. Apply `20261112150000_delete_customers_items.sql` to Supabase together with deploying this version.

- Drafts are unnumbered until issue. Editing issued invoices or quotations creates linked draft revisions, preserving the original and assigning the next number when the revision is issued. Added database enforcement and migration, with domain and browser coverage.

- Added fixed rand discounts to invoice/quotation creation and editing, saved records, quotation conversion, previews and PDFs. VAT is calculated after the discount; amounts outside zero–subtotal are rejected. Added `20261112130000_document_discounts.sql` for Supabase.

- Removed the default payment period field from add-business and business settings forms, and renamed the registration field to “Business Registration Number”.

- Made VAT registration numbers optional when adding/editing businesses and saving/issuing invoices or quotations with a positive VAT rate. The 0–100 rate validation remains.
- Added `20261112120000_optional_vat_number.sql` to remove the matching Supabase constraint; apply it to existing databases.

## 0.2.0 — 2026-11-05

- Added a Supabase backend: employee sign-in with Supabase Auth, shared records in Postgres, and business logos in Supabase Storage. The browser-only demo remains available (and is what the main e2e suite uses); `NEXT_PUBLIC_DATA_BACKEND` chooses between them.
- Added the database schema (`supabase/migrations`). Only listed employees can read or change records. Nothing can be deleted. Numbers are assigned by the database per business and type. Issued documents are read-only. A quotation converts into at most one invoice. Archived businesses are frozen. Documents must reference a customer of the same business.
- Added optional fictional demo data for Supabase (`supabase/seed.sql`, generated from the same fixtures as the browser demo).
- Saves are now asynchronous with “Saving…” states; buttons can’t submit twice. Database rule violations, lost connections and expired sessions show plain-language messages.
- Two employees editing the same draft: the second save is refused with an explanation instead of silently overwriting. Converting the same quotation from two sessions opens one shared invoice. Archive changes are saved separately from profile edits so they can’t undo each other.
- Records reload when you return to the tab after 30 seconds away.
- Business logos can now be up to 3 MB with Supabase (was 300 KB). Apply `supabase/migrations/20261108120000_larger_logos.sql` to raise the storage bucket’s limit; until it is applied, uploads over 300 KB say that the storage limit needs raising. Browser-only mode keeps 300 KB.
- Issuer logos on document previews and PDFs are 2.5× larger (up to 130 px on screen, 120 pt in the PDF) and keep their own proportions, so wide logos are no longer shrunk to fit a small square.
- The document editor’s customer field is now one searchable dropdown: open it to see the business’s customers, or type to search by name, contact person, email or phone (“No customers match” when nothing does). It replaces the separate “Find a customer” box, and works with the arrow keys, Enter and Esc.
- Removed the “Payment due date” / “Valid until” field from the editor, previews and PDFs; the terms text (e.g. “Payment within 30 days.”) covers it. A date is still stored, following the document date by the business’s payment or validity period, because the database requires one.
- Document lines: the description box is gone (lines that already have a description keep it), and catalogue items are added without theirs. A new “Item total (R)” field sits next to “Unit price (R)”: typing either fills in the other (total = quantity × unit price; unit price = total ÷ quantity), and whichever was typed last stays fixed when the quantity changes. A unit price worked out from a total is kept unrounded, so the line adds up to exactly the total typed.
- Issued invoices and quotations can be edited: **Edit invoice** / **Edit quotation** (beside “Convert to invoice”) reopens the form, and **Save changes** replaces the document under the same number (it stays issued; no revision history is kept). An invoice already converted from a quotation keeps what it copied. Apply `supabase/migrations/20261109120000_editable_issued_invoices.sql` and `20261109140000_editable_issued_quotations.sql`. If two employees edit the same issued document, the second save is refused instead of overwriting the first.
- Businesses may leave the invoice and quotation prefixes empty to number documents as plain digits (0001). The editor has an “Invoice number” / “Quotation number” field, filled with the next number; type another (for example 0123 to continue from existing paper invoices) and later documents continue from the highest number, keeping its zero-padding. A number already used by the business is refused. Apply `supabase/migrations/20261109130000_custom_document_numbers.sql`.
- Removed the issued invoice value from the overview (its card) and from each business’s page (the amount beside the logo), and the “All documents” table from the overview; the three remaining cards share the row. Documents are listed, searched and filtered in each client business’s workspace.
- Removed the sidebar “Quotations” link: it opened the overview with the Quotations tab selected. Quotations are listed under the overview’s Quotations tab and in each business workspace, as before.
- On Vercel the app always expects Supabase: a deployment built without the URL or key shows which variable is missing instead of quietly becoming the browser-only demo.
- The login page, sidebar, help page and footer show demo wording only in browser-only mode; in Supabase mode the signed-in employee’s name is shown.
- Added database tests (pgTAP), unit tests for row mapping, merging and error messages, and an opt-in Supabase browser suite (`E2E_SUPABASE=1`).

## 0.1.0 — 2026-11-04

- Replaced the Next.js starter with the Africonnect employee invoicing prototype.
- Added branded demo login, protected application routes, logout, responsive navigation and business switching.
- Added all-business overview statistics, searchable/filterable invoices and quotations, and business workspaces.
- Added business profile/branding/banking preferences, logo uploads, archive/restore, scoped customer records and a reference-item catalogue.
- Added a shared invoice/quotation editor, validated drafts, per-business numbering, optional VAT, cent-based totals and issue confirmations.
- Preserved issued document snapshots and added linked, repeat-safe quotation conversion to invoice drafts.
- Added on-screen previews and downloadable, issuer-branded A4 PDFs with draft labels, pagination, continuation headings and page numbering.
- Added deterministic fictional businesses, customers and documents, including empty, no-VAT, draft, issued and multipage examples.
- Added versioned, validated browser storage with transactional save feedback and non-destructive load-error handling.
- Added domain and browser tests plus setup, architecture, storage, branding and future-Supabase documentation.
- Fixed PDF pagination: removed the stray blank page on short documents, restored “Page X of Y” numbering, added a running head and repeated table headings on continuation pages, a draft watermark, word-boundary splitting of long descriptions and wrapping of long unbroken strings.
- Aligned the on-screen preview with the PDF (quotation “Prepared for” and “Terms & notes”, payment-detail lines, draft watermark) and made preview text larger.
- Replaced horizontally scrolling tables with card layouts on phones for documents, customers, items and document previews; raised small mobile text sizes.
- Added full breadcrumbs, correct active states for Overview, Quotations and business sections, and redirected signed-in employees away from the login page.
- Added inline customer creation in the document editor, an empty-business prompt, focused validation messages and a guarded “Convert to invoice” action.
- Fixed state retained by Next.js between navigations: a new document now always starts blank, the add-business dialog no longer reopens with a previous form, and profile saves cannot undo an archive.
- Added business-profile validation (VAT number before charging VAT, distinct and valid prefixes, day ranges) with inline errors.
- Kept all work local to this repository; no production services or deployment were configured.
