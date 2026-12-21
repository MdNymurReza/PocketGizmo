import type { Metadata } from "next";
import Link from "next/link";
import { ShoppingCart } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { Badge, Card, EmptyState, PageTitle } from "@/components/ui";
import { AbandonedActions, AbandonedBulkSms } from "@/components/admin/abandoned-actions";
import { reminderText } from "@/lib/abandoned";
import { smsConfigured } from "@/lib/sms";
import { cn, formatBDT, formatDate, variantLabel } from "@/lib/utils";
import type { AbandonedCheckout } from "@/lib/database.types";

export const metadata: Metadata = { title: "Abandoned checkouts" };

const TABS = [
  { key: "", label: "To follow up" },
  { key: "recovered", label: "Ordered later" },
  { key: "dismissed", label: "Dismissed" },
] as const;

/** Someone may still be typing: don't chase them for half an hour. */
const FRESH_MS = 30 * 60 * 1000;

export default async function AbandonedPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab = "" } = await searchParams;
  const supabase = await createClient();
  const [{ data }, { data: st }] = await Promise.all([
    supabase.rpc("admin_abandoned_checkouts", { p_days: 14 }),
    supabase.from("settings").select("store_name").eq("id", 1).single(),
  ]);
  const all = (data ?? []) as AbandonedCheckout[];
  const now = Date.now();
  const open = all.filter((d) => !d.recovered_order && !d.dismissed_at);
  const recovered = all.filter((d) => d.recovered_order);
  const rows = tab === "recovered" ? recovered : tab === "dismissed" ? all.filter((d) => d.dismissed_at && !d.recovered_order) : open;
  const store = st?.store_name ?? "PocketGizmo";
  const smsReady = smsConfigured();
  const toText = open.filter((d) => !d.sms_sent_at && now - new Date(d.updated_at).getTime() > FRESH_MS).map((d) => d.id);
  const count: Record<string, number> = { "": open.length, recovered: recovered.length };

  return (
    <>
      <PageTitle action={tab === "" && smsReady ? <AbandonedBulkSms ids={toText} /> : undefined}>Abandoned checkouts</PageTitle>
      <p className="-mt-3 mb-5 max-w-2xl text-sm text-ink-soft">
        Shoppers who typed their phone number at checkout but didn&apos;t place the order (last 14 days). A quick call or WhatsApp often saves the sale.
        Once the same number orders, it moves to &ldquo;Ordered later&rdquo; by itself.
      </p>

      <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Card className="py-4">
          <p className="text-xs text-ink-soft">Waiting for follow-up</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{open.length}</p>
        </Card>
        <Card className="py-4">
          <p className="text-xs text-ink-soft">Value left in carts</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{formatBDT(open.reduce((n, d) => n + Number(d.value), 0))}</p>
        </Card>
        <Card className="py-4">
          <p className="text-xs text-ink-soft">Came back and ordered</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">
            {recovered.length}
            {all.length > 0 && <span className="ml-2 text-sm font-normal text-ink-soft">({Math.round((recovered.length / all.length) * 100)}%)</span>}
          </p>
        </Card>
      </div>

      <nav className="mb-4 flex flex-wrap gap-1" aria-label="Filter">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={t.key ? `/admin/abandoned?tab=${t.key}` : "/admin/abandoned"}
            aria-current={tab === t.key ? "page" : undefined}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium",
              tab === t.key ? "bg-white text-ink shadow-xs ring-1 ring-line" : "text-ink-soft hover:text-ink",
            )}
          >
            {t.label}
            {!!count[t.key] && <Badge color={t.key === "" ? "warning" : "neutral"}>{count[t.key]}</Badge>}
          </Link>
        ))}
      </nav>

      <Card className="p-0">
        {rows.length === 0 ? (
          <EmptyState icon={ShoppingCart} title="Nothing here" text={tab === "" ? "No unfinished checkouts right now." : undefined} />
        ) : (
          <ul className="divide-y divide-line">
            {rows.map((d) => {
              const fresh = now - new Date(d.updated_at).getTime() < FRESH_MS;
              return (
                <li key={d.id} className="grid grid-cols-1 gap-3 px-4 py-4 sm:grid-cols-[1fr_auto] sm:items-center">
                  <div className="min-w-0 text-sm">
                    <p className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{d.name || "No name yet"}</span>
                      <span className="font-mono text-ink-soft">{d.phone}</span>
                      {fresh && !d.recovered_order && <Badge color="info">May still be checking out</Badge>}
                      {d.recovered_order && <Badge color="success">Ordered {d.recovered_order}</Badge>}
                      {d.sms_sent_at && <Badge color="neutral">Texted</Badge>}
                      {d.contacted_at && !d.sms_sent_at && <Badge color="neutral">Contacted</Badge>}
                    </p>
                    <p className="mt-1 text-ink-soft">
                      {d.items.map((i) => `${i.qty} × ${i.name}${variantLabel(i.options) ? ` (${variantLabel(i.options)})` : ""}`).join(", ")}
                    </p>
                    <p className="mt-1 text-xs text-ink-soft">
                      {formatBDT(d.value)} · {[d.area, d.district].filter(Boolean).join(", ") || "No address yet"} · {formatDate(d.updated_at)}
                    </p>
                  </div>
                  {!d.recovered_order && (
                    <AbandonedActions
                      id={d.id}
                      phone={d.phone}
                      waText={reminderText(store, d.name, d.items)}
                      smsSent={Boolean(d.sms_sent_at)}
                      smsReady={smsReady}
                      dismissed={Boolean(d.dismissed_at)}
                    />
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </>
  );
}
