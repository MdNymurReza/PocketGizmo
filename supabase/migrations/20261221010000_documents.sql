-- Receipts & invoices: chosen designs and the business details they print.
alter table settings
  add column if not exists business_address text,
  add column if not exists business_bin text,
  add column if not exists receipt_template text not null default 'classic',
  add column if not exists receipt_paper int not null default 80,
  add column if not exists receipt_show_logo boolean not null default true,
  add column if not exists receipt_show_qr boolean not null default true,
  add column if not exists receipt_footer text,
  add column if not exists invoice_template text not null default 'modern',
  add column if not exists invoice_accent text not null default '#7c3aed',
  add column if not exists invoice_terms text;

alter table settings drop constraint if exists settings_receipt_template_check;
alter table settings add constraint settings_receipt_template_check check (receipt_template in ('classic', 'modern', 'compact'));
alter table settings drop constraint if exists settings_invoice_template_check;
alter table settings add constraint settings_invoice_template_check check (invoice_template in ('classic', 'modern', 'bold', 'minimal'));
alter table settings drop constraint if exists settings_receipt_paper_check;
alter table settings add constraint settings_receipt_paper_check check (receipt_paper in (58, 80));
alter table settings drop constraint if exists settings_invoice_accent_check;
alter table settings add constraint settings_invoice_accent_check check (invoice_accent ~ '^#[0-9a-fA-F]{6}$');
alter table settings drop constraint if exists settings_doc_text_check;
alter table settings add constraint settings_doc_text_check check (
  coalesce(char_length(business_address), 0) <= 300 and coalesce(char_length(business_bin), 0) <= 30
  and coalesce(char_length(receipt_footer), 0) <= 200 and coalesce(char_length(invoice_terms), 0) <= 600
);
