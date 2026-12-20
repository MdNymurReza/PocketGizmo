import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { PageTitle } from "@/components/ui";
import { PrintButton } from "@/components/admin/print-button";
import { BarcodeSvg } from "@/components/admin/barcode-svg";
import { amountDue } from "@/lib/sms";
import { cn, formatBDT, formatDate, variantLabel } from "@/lib/utils";

export const metadata: Metadata = { title: "Packing labels" };

const SIZES = {
  a4: { label: "A4 sheet (2 per row)", page: "A4", w: 0, h: 0 },
  "100x150": { label: "Thermal 100 × 150 mm", page: "100mm 150mm", w: 100, h: 150 },
  "75x100": { label: "Thermal 75 × 100 mm", page: "75mm 100mm", w: 75, h: 100 },
} as const;
type Size = keyof typeof SIZES;

export default async function LabelsPage({ searchParams }: { searchParams: Promise<{ ids?: string; size?: string }> }) {
  const { ids = "", size: sizeParam } = await searchParams;
  const size: Size = sizeParam && sizeParam in SIZES ? (sizeParam as Size) : "a4";
  const list = ids.split(",").filter((id) => z.uuid().safeParse(id).success).slice(0, 60);
  const supabase = await createClient();

  const [{ data: orders }, { data: store }] = await Promise.all([
    list.length
      ? supabase
          .from("orders")
          .select(
            "id, order_number, created_at, customer_name, customer_phone, ship_line, ship_area, ship_district, note, total, payment_status, advance_amount, advance_status, courier, consignment_id, tracking_code, gift_wrap, order_items(product_name, variant_options, quantity)",
          )
          .in("id", list)
          .order("created_at")
      : Promise.resolve({ data: [] as never[] }),
    supabase.from("settings").select("store_name, contact_phone").eq("id", 1).single(),
  ]);
  const s = SIZES[size];
  const thermal = size !== "a4";

  return (
    <>
      <style>{`@media print { @page { size: ${s.page}; margin: ${thermal ? "0" : "8mm"} } html, body { background: #fff !important } }`}</style>
      <div className="print:hidden">
        <PageTitle>Packing labels</PageTitle>
        <div className="mb-6 flex flex-wrap items-center gap-2">
          {(Object.keys(SIZES) as Size[]).map((k) => (
            <Link
              key={k}
              href={`/admin/orders/labels?ids=${list.join(",")}&size=${k}`}
              className={cn(
                "rounded-md px-3 py-1.5 text-sm font-medium",
                k === size ? "bg-white text-ink shadow-xs ring-1 ring-line" : "text-ink-soft hover:text-ink",
              )}
            >
              {SIZES[k].label}
            </Link>
          ))}
          <span className="ml-auto">
            <PrintButton label={`Print ${orders?.length ?? 0} label(s)`} />
          </span>
        </div>
        {!orders?.length && <p className="text-ink-soft">No orders selected. Tick orders on the Orders page first.</p>}
      </div>

      <div className={cn(thermal ? "grid gap-4 print:block" : "grid gap-4 sm:grid-cols-2 print:grid-cols-2 print:gap-3")}>
        {(orders ?? []).map((o) => {
          const due = amountDue(o);
          const code = o.consignment_id ?? o.tracking_code;
          return (
            <article
              key={o.id}
              className={cn(
                "flex break-inside-avoid flex-col gap-2 border border-dashed border-ink/40 bg-white p-4 text-[13px] leading-snug text-black",
                thermal && "print:break-after-page print:border-0 print:p-[4mm]",
              )}
              style={thermal ? { width: `${s.w}mm`, minHeight: `${s.h}mm` } : undefined}
            >
              <header className="flex items-start justify-between gap-2 border-b border-black/20 pb-2">
                <div>
                  <p className="font-bold">{store?.store_name ?? "PocketGizmo"}</p>
                  {store?.contact_phone && <p className="text-[11px]">{store.contact_phone}</p>}
                </div>
                <div className="text-right">
                  <p className="font-mono font-bold">{o.order_number}</p>
                  <p className="text-[11px]">{formatDate(o.created_at)}</p>
                </div>
              </header>

              <section>
                <p className="text-[11px] uppercase tracking-wide">Deliver to</p>
                <p className="text-base font-bold">{o.customer_name}</p>
                <p className="font-mono font-semibold">{o.customer_phone}</p>
                <p>{o.ship_line}, {o.ship_area}, {o.ship_district}</p>
              </section>

              <section className="flex items-center justify-between gap-2 rounded border-2 border-black px-3 py-1.5">
                <span className="font-semibold">{due > 0 ? "Collect (COD)" : "Paid: collect nothing"}</span>
                <span className="text-lg font-bold tabular-nums">{formatBDT(due)}</span>
              </section>

              {code && (
                <section className="flex flex-col items-center gap-0.5">
                  <BarcodeSvg value={code} height={44} barWidth={1.6} className="max-w-full" />
                  <p className="font-mono text-[11px]">{o.courier ? `${o.courier} · ` : ""}{code}</p>
                </section>
              )}

              <section className="text-[12px]">
                <ul>
                  {o.order_items.map((i, n) => (
                    <li key={n}>
                      {i.quantity} × {i.product_name}
                      {variantLabel(i.variant_options as Record<string, string>) ? ` (${variantLabel(i.variant_options as Record<string, string>)})` : ""}
                    </li>
                  ))}
                </ul>
                {o.gift_wrap && <p className="mt-1 font-semibold">🎁 Gift wrapped</p>}
                {o.note && <p className="mt-1 italic">Note: {o.note}</p>}
              </section>
            </article>
          );
        })}
      </div>
    </>
  );
}
