import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ReceiptView } from "@/components/documents/receipt-view";
import { PrintToolbar } from "@/components/documents/print-toolbar";
import { getDocSettings, loadSaleDoc, qrSvg, saleInvoicePath } from "@/lib/documents-server";
import { RECEIPT_TEMPLATES, type ReceiptTemplate } from "@/lib/documents";

export const metadata: Metadata = { title: "Receipt" };
export const dynamic = "force-dynamic";

export default async function ReceiptPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ t?: string; print?: string; design?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const [got, s] = await Promise.all([loadSaleDoc(id, sp.t), getDocSettings()]);
  if (!got) notFound();
  const qr = await qrSvg(got.doc.link);
  const template = RECEIPT_TEMPLATES.some((t) => t.key === sp.design) ? (sp.design as ReceiptTemplate) : undefined;
  return (
    <>
      <PrintToolbar
        kind="receipt"
        paperMm={s.receiptPaper}
        back={got.staff ? `/admin/pos/sales/${id}` : null}
        pdf={`/api/pos-receipt/${id}${sp.t ? `?t=${sp.t}` : ""}`}
        alt={{ href: saleInvoicePath(id, sp.t), label: "A4 invoice" }}
        design={got.staff}
        autoPrint={sp.print === "1"}
      />
      <div className="flex justify-center py-6 print:block print:py-0">
        <div className="shadow-lg ring-1 ring-black/5 print:shadow-none print:ring-0">
          <ReceiptView doc={got.doc} s={s} qr={qr} template={template} />
        </div>
      </div>
    </>
  );
}
