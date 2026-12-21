import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft, Download, FileText, Receipt } from "lucide-react";
import { requirePosUser } from "@/lib/supabase/server";
import { sellerNames } from "@/lib/pos-staff";
import { Badge, Card } from "@/components/ui";
import { PosSaleActions } from "@/components/admin/pos-sale-actions";
import { posMethodLabel, posReceiptLink } from "@/lib/pos";
import { smsConfigured } from "@/lib/sms";
import { formatBDT, formatDate, variantLabel } from "@/lib/utils";

export const metadata: Metadata = { title: "Counter sale" };

export default async function PosSalePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, isAdmin } = await requirePosUser();
  const [{ data: s }, { data: st }] = await Promise.all([
    supabase.from("pos_sales").select("*, pos_sale_items(*)").eq("id", id).maybeSingle(),
    supabase.from("settings").select("store_name").eq("id", 1).single(),
  ]);
  if (!s) notFound();
  const seller = isAdmin && s.created_by ? (await sellerNames(supabase, [s.created_by])).get(s.created_by) : null;
  const voided = s.status === "voided";
  const receipt = `/api/pos-receipt/${s.id}`;

  return (
    <>
      <Link href="/admin/pos/sales" className="mb-4 inline-flex items-center gap-1 text-sm text-ink-soft hover:text-ink">
        <ChevronLeft className="size-4" /> {isAdmin ? "Counter sales" : "My sales"}
      </Link>
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold">{s.sale_number}</h1>
        <Badge color={voided ? "neutral" : "success"}>{voided ? "Voided" : "Completed"}</Badge>
        <span className="text-sm text-ink-soft">{formatDate(s.created_at)}</span>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1fr_360px]">
        <Card className="h-fit p-0">
          <h2 className="border-b border-line px-5 py-3 font-semibold">Items</h2>
          <ul className="divide-y divide-line">
            {s.pos_sale_items.map((it) => (
              <li key={it.id} className="flex items-center gap-4 px-5 py-3 text-sm">
                <div className="min-w-0 flex-1">
                  {it.product_id ? (
                    <Link href={`/admin/products/${it.product_id}`} className="font-medium hover:text-accent">{it.product_name}</Link>
                  ) : (
                    <p className="font-medium">{it.product_name}</p>
                  )}
                  <p className="text-ink-soft">
                    {variantLabel(it.variant_options as Record<string, string>)}
                    {it.barcode && <span className="ml-2 font-mono text-xs">{it.barcode}</span>}
                  </p>
                </div>
                <span className="text-ink-soft tabular-nums">{formatBDT(it.unit_price)} × {it.quantity}</span>
                <span className="w-20 text-right font-medium tabular-nums">{formatBDT(it.line_total)}</span>
              </li>
            ))}
          </ul>
          <dl className="grid gap-2 border-t border-line px-5 py-4 text-sm">
            <Row label="Subtotal" value={formatBDT(s.subtotal)} />
            {Number(s.discount) > 0 && <Row label="Discount" value={`−${formatBDT(s.discount)}`} />}
            {s.points_used > 0 && <Row label={`Points used (${s.points_used})`} value={`−${formatBDT(s.points_used)}`} />}
            <div className="flex justify-between border-t border-line pt-2 text-base font-semibold">
              <dt>Total</dt>
              <dd className={voided ? "line-through tabular-nums" : "tabular-nums"}>{formatBDT(s.total)}</dd>
            </div>
          </dl>
          <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-line px-5 py-3 text-sm">
            <a href={`/print/receipt/${s.id}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 font-medium text-accent hover:underline">
              <Receipt className="size-4" /> Print receipt
            </a>
            <a href={`/print/invoice/sale/${s.id}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 font-medium text-accent hover:underline">
              <FileText className="size-4" /> A4 invoice
            </a>
            <a href={receipt} className="inline-flex items-center gap-1.5 text-ink-soft hover:text-ink">
              <Download className="size-4" /> Download PDF
            </a>
          </div>
        </Card>

        <div className="grid h-fit gap-6">
          <Card className="text-sm">
            <h2 className="font-semibold">Customer</h2>
            <p className="mt-2">{s.customer_name}</p>
            {s.customer_phone ? (
              <a href={`tel:${s.customer_phone}`} className="text-accent hover:underline">{s.customer_phone}</a>
            ) : (
              <p className="text-ink-soft">Walk-in, no number</p>
            )}
            {s.points_earned > 0 && <p className="mt-1 text-ink-soft">Earned {s.points_earned} points{s.status === "voided" && " (taken back)"}</p>}
            {s.customer_address && <p className="mt-1 text-ink-soft">{s.customer_address}</p>}
            <h2 className="mt-5 font-semibold">Payment</h2>
            <p className="mt-2">
              {posMethodLabel(s.payment_method)}
              {s.trx_id && <span className="ml-2 font-mono text-xs text-ink-soft">{s.trx_id}</span>}
            </p>
            {s.cash_received != null && (
              <p className="text-ink-soft">
                Received {formatBDT(s.cash_received)} · change {formatBDT(Math.max(0, Number(s.cash_received) - Number(s.total)))}
              </p>
            )}
            {s.note && <p className="mt-3 rounded-md bg-surface p-3 text-ink-soft">{s.note}</p>}
            {seller && <p className="mt-3 text-ink-soft">Sold by {seller}</p>}
          </Card>
          {voided ? (
            <Card className="text-sm">
              <h2 className="font-semibold">Voided</h2>
              <p className="mt-2 text-ink-soft">
                {s.voided_at && formatDate(s.voided_at)}
                {s.void_reason && ` · ${s.void_reason}`}
              </p>
              <p className="mt-1 text-ink-soft">The items went back into stock.</p>
            </Card>
          ) : (
            <PosSaleActions
              id={s.id}
              smsReady={smsConfigured() && !!s.customer_phone}
              canVoid={isAdmin}
              whatsapp={{ phone: s.customer_phone, store: st?.store_name ?? "PocketGizmo", number: s.sale_number, total: Number(s.total), link: posReceiptLink(s.id, s.receipt_token) }}
            />
          )}
        </div>
      </div>
    </>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between">
      <dt className="text-ink-soft">{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}
