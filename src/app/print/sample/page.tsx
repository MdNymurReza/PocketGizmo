import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { InvoiceView } from "@/components/documents/invoice-view";
import { ReceiptView } from "@/components/documents/receipt-view";
import { PrintToolbar } from "@/components/documents/print-toolbar";
import { getDocSettings, qrSvg } from "@/lib/documents-server";
import { INVOICE_TEMPLATES, RECEIPT_TEMPLATES, SAMPLE_DOC, type InvoiceTemplate, type ReceiptTemplate } from "@/lib/documents";
import { requireAdmin } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Sample" };
export const dynamic = "force-dynamic";

/** A full-size test print of a design with the sample bill. Admin only. */
export default async function SamplePage({ searchParams }: { searchParams: Promise<{ kind?: string; design?: string; accent?: string; paper?: string }> }) {
  try {
    await requireAdmin();
  } catch {
    notFound();
  }
  const sp = await searchParams;
  const [s, qr] = await Promise.all([getDocSettings(), qrSvg(SAMPLE_DOC.link)]);
  if (sp.kind === "invoice") {
    const design = INVOICE_TEMPLATES.find((t) => t.key === sp.design)?.key as InvoiceTemplate | undefined;
    const accent = /^#[0-9a-f]{6}$/i.test(sp.accent ?? "") ? sp.accent : undefined;
    return (
      <>
        <PrintToolbar kind="invoice" back="/admin/documents" />
        <div className="overflow-x-auto py-6 print:overflow-visible print:py-0">
          <div className="mx-auto w-fit shadow-lg ring-1 ring-black/5 print:shadow-none print:ring-0">
            <InvoiceView doc={{ ...SAMPLE_DOC, kind: "order", number: "PG-10245", due: 0 }} s={s} qr={qr} template={design} accent={accent} />
          </div>
        </div>
      </>
    );
  }
  const design = RECEIPT_TEMPLATES.find((t) => t.key === sp.design)?.key as ReceiptTemplate | undefined;
  const paper = sp.paper === "58" ? 58 : sp.paper === "80" ? 80 : s.receiptPaper;
  return (
    <>
      <PrintToolbar kind="receipt" paperMm={paper} back="/admin/documents" />
      <div className="flex justify-center py-6 print:block print:py-0">
        <div className="shadow-lg ring-1 ring-black/5 print:shadow-none print:ring-0">
          <ReceiptView doc={SAMPLE_DOC} s={{ ...s, receiptPaper: paper }} qr={qr} template={design} />
        </div>
      </div>
    </>
  );
}
