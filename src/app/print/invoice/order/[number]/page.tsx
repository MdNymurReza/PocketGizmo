import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { InvoiceView } from "@/components/documents/invoice-view";
import { PrintToolbar } from "@/components/documents/print-toolbar";
import { getDocSettings, loadOrderDoc, qrSvg } from "@/lib/documents-server";

export const metadata: Metadata = { title: "Invoice" };
export const dynamic = "force-dynamic";

export default async function OrderInvoicePage({ params, searchParams }: { params: Promise<{ number: string }>; searchParams: Promise<{ t?: string; print?: string }> }) {
  const [{ number: raw }, sp] = await Promise.all([params, searchParams]);
  const number = decodeURIComponent(raw);
  const [got, s] = await Promise.all([loadOrderDoc(number, sp.t), getDocSettings()]);
  if (!got) notFound();
  const qr = await qrSvg(got.doc.link);
  return (
    <>
      <PrintToolbar
        kind="invoice"
        back={got.staff ? "/admin/orders" : sp.t ? `/order/${encodeURIComponent(number)}?t=${sp.t}` : null}
        design={got.staff}
        autoPrint={sp.print === "1"}
      />
      <div className="overflow-x-auto py-6 print:overflow-visible print:py-0">
        <div className="mx-auto w-fit shadow-lg ring-1 ring-black/5 print:shadow-none print:ring-0">
          <InvoiceView doc={got.doc} s={s} qr={qr} />
        </div>
      </div>
    </>
  );
}
