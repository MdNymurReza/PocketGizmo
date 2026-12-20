import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { Badge, Card, PageTitle } from "@/components/ui";
import { COVER_DAYS, URGENCY_COLOR, URGENCY_LABEL, restockPlan } from "@/lib/restock";
import { cn, variantLabel } from "@/lib/utils";
import type { RestockRow } from "@/lib/database.types";

export const metadata: Metadata = { title: "Restock forecast" };

const PERIODS = [30, 60, 90] as const;

export default async function RestockPage({ searchParams }: { searchParams: Promise<{ days?: string; all?: string }> }) {
  const sp = await searchParams;
  const days = PERIODS.includes(Number(sp.days) as 30) ? Number(sp.days) : 30;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_restock_forecast", { p_days: days });
  if (error) return <p className="text-danger">Couldn&apos;t load the forecast: {error.message}</p>;
  const plan = restockPlan((data ?? []) as RestockRow[]);
  const showAll = sp.all === "1";
  const rows = showAll ? plan : plan.filter((r) => r.urgency !== "ok");
  const q = (p: Record<string, string | undefined>) => {
    const s = new URLSearchParams(Object.entries({ days: String(days), all: showAll ? "1" : undefined, ...p }).filter(([, v]) => v) as [string, string][]);
    return `/admin/inventory/restock?${s}`;
  };

  return (
    <>
      <PageTitle>Restock forecast</PageTitle>
      <p className="-mt-3 mb-5 max-w-2xl text-sm text-ink-soft">
        How fast each item sells (website orders + counter sales) and how many days the stock will last. &ldquo;Make&rdquo; is how many to print so
        you have about {COVER_DAYS} days of stock.
      </p>

      <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
        <span className="text-ink-soft">Based on the last</span>
        {PERIODS.map((p) => (
          <Link
            key={p}
            href={q({ days: String(p) })}
            className={cn("rounded-md px-3 py-1.5 font-medium", p === days ? "bg-white text-ink shadow-xs ring-1 ring-line" : "text-ink-soft hover:text-ink")}
          >
            {p} days
          </Link>
        ))}
        <Link href={q({ all: showAll ? undefined : "1" })} className="ml-auto text-ink-soft underline hover:text-ink">
          {showAll ? "Only what needs restocking" : "Show everything that sells"}
        </Link>
      </div>

      <Card className="overflow-x-auto p-0">
        <table className="w-full min-w-[720px] text-left text-sm">
          <thead className="border-b border-line bg-surface text-xs text-ink-soft">
            <tr>
              <th className="px-4 py-3 font-medium">Item</th>
              <th className="px-4 py-3 text-right font-medium">In stock</th>
              <th className="px-4 py-3 text-right font-medium">Sold ({days} d)</th>
              <th className="px-4 py-3 text-right font-medium">Per week</th>
              <th className="px-4 py-3 text-right font-medium">Lasts</th>
              <th className="px-4 py-3 text-right font-medium">Make</th>
              <th className="px-4 py-3 font-medium">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((r) => (
              <tr key={r.variant_id} className="hover:bg-surface">
                <td className="px-4 py-3">
                  <Link href={`/admin/products/${r.product_id}`} className="font-medium hover:text-accent">{r.product_name}</Link>
                  <p className="text-xs text-ink-soft">{[variantLabel(r.options), r.sku].filter(Boolean).join(" · ")}</p>
                </td>
                <td className="px-4 py-3 text-right tabular-nums">{r.stock}</td>
                <td className="px-4 py-3 text-right tabular-nums">{r.sold}</td>
                <td className="px-4 py-3 text-right tabular-nums">{r.sold ? (r.per_day * 7).toFixed(1) : "—"}</td>
                <td className="px-4 py-3 text-right tabular-nums">{r.days_left === null ? "—" : r.stock <= 0 ? "0 days" : `${Math.floor(r.days_left)} days`}</td>
                <td className="px-4 py-3 text-right font-semibold tabular-nums">{r.suggest || "—"}</td>
                <td className="px-4 py-3"><Badge color={URGENCY_COLOR[r.urgency]}>{URGENCY_LABEL[r.urgency]}</Badge></td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <p className="p-8 text-center text-ink-soft">Nothing needs restocking right now.</p>}
      </Card>
    </>
  );
}
