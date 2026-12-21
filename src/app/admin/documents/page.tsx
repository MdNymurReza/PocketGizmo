import type { Metadata } from "next";
import { PageTitle } from "@/components/ui";
import { DocumentSettingsForm } from "@/components/admin/document-settings";
import { getDocSettings, qrSvg } from "@/lib/documents-server";
import { SAMPLE_DOC } from "@/lib/documents";

export const metadata: Metadata = { title: "Receipts & invoices" };

export default async function DocumentsPage() {
  const [s, qr] = await Promise.all([getDocSettings(), qrSvg(SAMPLE_DOC.link)]);
  return (
    <>
      <PageTitle>Receipts & invoices</PageTitle>
      <p className="-mt-3 mb-6 max-w-2xl text-sm text-ink-soft">
        Pick how your till receipts and A4 invoices look. The previews use a sample bill; every receipt and invoice you print from now on uses the design you save here.
      </p>
      <DocumentSettingsForm initial={s} qr={qr} />
    </>
  );
}
