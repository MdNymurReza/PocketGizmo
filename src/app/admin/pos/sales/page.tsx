import type { Metadata } from "next";
import Link from "next/link";
import { ScanLine } from "lucide-react";
import { requirePosUser } from "@/lib/supabase/server";
import { sellerNames } from "@/lib/pos-staff";
import { Badge, Button, ButtonLink, Card, Input, PageTitle } from "@/components/ui";
import { formatBDT, formatDate } from "@/lib/utils";
import { posMethodLabel } from "@/lib/pos";

export const metadata: Metadata = { title: "Counter sales" };

const YMD = /^\d{4}-\d{2}-\d{2}$/;
const dhakaDate = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "Asia/Dhaka" });

export default async function PosSalesPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; q?: string }> }) {
  const sp = await searchParams;
  const today = dhakaDate(new Date());
  const from = sp.from && YMD.test(sp.from) ? sp.from : today;
  const to = sp.to && YMD.test(sp.to) && sp.to >= from ? sp.to : from > today ? from : today;
  const q = (sp.q ?? "").trim();

  const { supabase, isAdmin } = await requirePosUser();
  let query = supabase
    .from("pos_sales")
    .select("id, sale_number, customer_name, customer_phone, walk_in, total, discount, payment_method, status, created_at, created_by, pos_sale_items(quantity)")
    .gte("created_at", new Date(`${from}T00:00:00+06:00`).toISOString())
    .lte("created_at", new Date(`${to}T23:59:59.999+06:00`).toISOString())
    .order("created_at", { ascending: false })
    .limit(500);
  if (q) {
    const term = q.replace(/[%_,()]/g, " ");
    query = query.or(`sale_number.ilike.%${term}%,customer_phone.ilike.%${term.replace(/\D/g, "") || term}%,customer_name.ilike.%${term}%`);
  }
  const { data: sales } = await query;
  const list = sales ?? [];
  // Staff only see their own sales (database rule), so the seller column is for the admin.
  const sellers = isAdmin ? await sellerNames(supabase, list.map((s) => s.created_by)) : null;
  const done = list.filter((s) => s.status === "completed");
  const revenue = done.reduce((n, s) => n + Number(s.total), 0);
  const items = done.reduce((n, s) => n + s.pos_sale_items.reduce((m, i) => m + i.quantity, 0), 0);
  const byMethod = new Map<string, number>();
  done.forEach((s) => byMethod.set(s.payment_method, (byMethod.get(s.payment_method) ?? 0) + Number(s.total)));

  return (
    <>
      <PageTitle action={<ButtonLink href="/admin/pos" variant="accent" size="sm"><ScanLine className="size-4" /> New sale</ButtonLink>}>{isAdmin ? "Counter sales" : "My sales"}</PageTitle>

      <form className="mb-5 flex flex-wrap items-end gap-2">
        <label className="grid gap-1 text-xs text-ink-soft">From<Input type="date" name="from" defaultValue={from} className="w-40" /></label>
        <label className="grid gap-1 text-xs text-ink-soft">To<Input type="date" name="to" defaultValue={to} className="w-40" /></label>
        <label className="grid min-w-48 flex-1 gap-1 text-xs text-ink-soft">Search<Input name="q" defaultValue={q} placeholder="Sale number, phone or name" /></label>
        <Button type="submit" variant="secondary">Show</Button>
      </form>

      <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Card><p className="text-sm text-ink-soft">Sales</p><p className="mt-1 text-2xl font-semibold tabular-nums">{formatBDT(revenue)}</p><p className="text-xs text-ink-soft">{done.length} bills · {items} items</p></Card>
        <Card className="sm:col-span-2">
          <p className="text-sm text-ink-soft">By payment</p>
          <p className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm">
            {[...byMethod].map(([m, v]) => (
              <span key={m}>{posMethodLabel(m)}: <span className="font-semibold tabular-nums">{formatBDT(v)}</span></span>
            ))}
            {!byMethod.size && <span className="text-ink-soft">No sales</span>}
          </p>
        </Card>
      </div>

      <Card className="overflow-x-auto p-0">
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead className="border-b border-line bg-surface text-xs text-ink-soft">
            <tr>
              <th className="px-4 py-3 font-medium">Sale</th>
              <th className="px-4 py-3 font-medium">Customer</th>
              <th className="px-4 py-3 font-medium">Payment</th>
              <th className="px-4 py-3 text-right font-medium">Total</th>
              {sellers && <th className="px-4 py-3 font-medium">Sold by</th>}
              <th className="px-4 py-3 font-medium">Time</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {list.map((s) => (
              <tr key={s.id} className={s.status === "voided" ? "text-ink-soft" : undefined}>
                <td className="px-4 py-3">
                  <Link href={`/admin/pos/sales/${s.id}`} className="font-medium hover:text-accent">{s.sale_number}</Link>
                  {s.status === "voided" && <Badge color="neutral" className="ml-2">Voided</Badge>}
                </td>
                <td className="px-4 py-3">{s.customer_name}<span className="block text-xs text-ink-soft">{s.customer_phone ?? (s.walk_in ? "Walk-in" : "")}</span></td>
                <td className="px-4 py-3">{posMethodLabel(s.payment_method)}</td>
                <td className={`px-4 py-3 text-right font-medium tabular-nums ${s.status === "voided" ? "line-through" : ""}`}>{formatBDT(s.total)}</td>
                {sellers && <td className="px-4 py-3 text-xs text-ink-soft">{(s.created_by && sellers.get(s.created_by)) || "—"}</td>}
                <td className="px-4 py-3 text-xs text-ink-soft">{formatDate(s.created_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!list.length && <p className="p-6 text-ink-soft">No counter sales for these dates.</p>}
      </Card>
    </>
  );
}
