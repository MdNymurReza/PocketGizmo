import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { requirePosUser } from "@/lib/supabase/server";
import { sellerNames } from "@/lib/pos-staff";
import { Card, PageTitle } from "@/components/ui";
import { CashCountForm } from "@/components/admin/cash-count-form";
import { cn, formatBDT, formatDate } from "@/lib/utils";

export const metadata: Metadata = { title: "Cash count" };

const YMD = /^\d{4}-\d{2}-\d{2}$/;

export default async function CashCountPage({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const sp = await searchParams;
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Dhaka" });
  const date = sp.date && YMD.test(sp.date) && sp.date <= today ? sp.date : today;
  const { supabase, isAdmin } = await requirePosUser();
  const [{ data: day }, { data: counts }] = await Promise.all([
    supabase.rpc("pos_cash_day", { p_date: date }),
    supabase.from("pos_cash_counts").select("*").order("business_date", { ascending: false }).order("created_at", { ascending: false }).limit(30),
  ]);
  const list = counts ?? [];
  const names = isAdmin ? await sellerNames(supabase, list.map((c) => c.created_by)) : null;
  // Start from the float used last time, since most shops keep the same change in the drawer.
  const lastFloat = list[0] ? Number(list[0].opening_float) : 0;

  return (
    <>
      <Link href="/admin/pos" className="mb-4 inline-flex items-center gap-1 text-sm text-ink-soft hover:text-ink">
        <ChevronLeft className="size-4" /> Counter
      </Link>
      <PageTitle>Cash count</PageTitle>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[420px_1fr]">
        <CashCountForm
          key={date}
          date={date}
          today={today}
          cashSales={Number(day?.cash_sales ?? 0)}
          cashBills={Number(day?.cash_bills ?? 0)}
          lastFloat={lastFloat}
        />

        <Card className="h-fit overflow-x-auto p-0">
          <h2 className="border-b border-line px-5 py-3 font-semibold">Past counts</h2>
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead className="border-b border-line bg-surface text-xs text-ink-soft">
              <tr>
                <th className="px-4 py-2 font-medium">Day</th>
                <th className="px-4 py-2 text-right font-medium">Expected</th>
                <th className="px-4 py-2 text-right font-medium">Counted</th>
                <th className="px-4 py-2 text-right font-medium">Difference</th>
                {names && <th className="px-4 py-2 font-medium">By</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {list.map((c) => {
                const diff = Number(c.difference);
                return (
                  <tr key={c.id}>
                    <td className="px-4 py-2">
                      {new Date(`${c.business_date}T00:00:00+06:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Dhaka" })}
                      <span className="block text-xs text-ink-soft">counted {formatDate(c.created_at)}</span>
                      {c.note && <span className="block text-xs text-ink-soft">{c.note}</span>}
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums">
                      {formatBDT(c.expected)}
                      <span className="block text-xs text-ink-soft">{c.cash_bills} cash bills + {formatBDT(c.opening_float)} float</span>
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums">{formatBDT(c.counted)}</td>
                    <td className={cn("px-4 py-2 text-right font-medium tabular-nums", diff < 0 ? "text-danger" : diff > 0 ? "text-warning" : "text-success")}>
                      {diff === 0 ? "Matches" : `${diff > 0 ? "+" : "−"}${formatBDT(Math.abs(diff))}`}
                    </td>
                    {names && <td className="px-4 py-2 text-xs text-ink-soft">{(c.created_by && names.get(c.created_by)) || "—"}</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!list.length && <p className="p-6 text-ink-soft">No counts yet. Count the drawer at the end of the day.</p>}
        </Card>
      </div>
    </>
  );
}
