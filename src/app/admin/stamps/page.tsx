import type { Metadata } from "next";
import Link from "next/link";
import { Printer, Search } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { Badge, Card, Input, PageTitle } from "@/components/ui";
import { StampDesk } from "@/components/admin/stamp-desk";
import { BatchCreator, DeleteBatchButton, RewardManager, StampSettings } from "@/components/admin/stamp-admin";
import { CopyButton } from "@/components/copy-button";
import { CARD_STATUS_COLOR, CARD_STATUS_LABEL } from "@/lib/stamps";
import { siteUrl } from "@/lib/notify";
import { formatDate } from "@/lib/utils";

export const metadata: Metadata = { title: "Stamp cards" };

const SCAN_RESULT: Record<string, { label: string; color: "success" | "danger" | "warning" | "neutral" }> = {
  ok: { label: "Stamp added", color: "success" },
  used: { label: "Already used", color: "danger" },
  invalid: { label: "Invalid code", color: "danger" },
  card_full: { label: "Card full", color: "warning" },
  claim_first: { label: "Reward unclaimed", color: "warning" },
  disabled: { label: "Cards off", color: "neutral" },
};

type Summary = { codes: number; codes_used: number; customers: number; collecting: number; ready: number; won: number; claimed: number; scans_7d: number };

export default async function StampsAdminPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q = "" } = await searchParams;
  const supabase = await createClient();
  const digits = q.replace(/\D/g, "").slice(-11);
  let cardsQuery = supabase
    .from("stamp_cards")
    .select("id, token, phone, name, stamps, needed, status, reward_label, claim_code, won_at, claimed_at, updated_at")
    .order("updated_at", { ascending: false })
    .limit(50);
  if (q.trim()) cardsQuery = digits.length >= 3 ? cardsQuery.ilike("phone", `%${digits}%`) : cardsQuery.ilike("claim_code", `%${q.trim()}%`);

  const [{ data: s }, { data: rewards }, { data: batches }, { data: cards }, { data: scans }, { data: summary }, { data: products }] = await Promise.all([
    supabase.from("settings").select("stamps_enabled, stamps_needed").eq("id", 1).single(),
    supabase.from("stamp_rewards").select("id, label, kind, value, weight, color, active").order("sort_order").order("created_at"),
    supabase.from("stamp_batches").select("id, label, count, created_at, products(name)").order("created_at", { ascending: false }).limit(20),
    cardsQuery,
    supabase.from("stamp_scans").select("id, code, phone, result, via, note, created_at").order("created_at", { ascending: false }).limit(30),
    supabase.rpc("admin_stamp_summary"),
    supabase.from("products").select("id, name").eq("is_active", true).order("name"),
  ]);
  const batchIds = (batches ?? []).map((b) => b.id);
  const { data: used } = batchIds.length
    ? await supabase.from("stamp_codes").select("batch_id").in("batch_id", batchIds).not("used_at", "is", null)
    : { data: [] as { batch_id: string | null }[] };
  const usedBy = new Map<string, number>();
  (used ?? []).forEach((u) => u.batch_id && usedBy.set(u.batch_id, (usedBy.get(u.batch_id) ?? 0) + 1));
  const sum = (summary ?? {}) as Summary;

  return (
    <div className="grid gap-6">
      <PageTitle>Stamp cards</PageTitle>
      <p className="-mt-9 max-w-2xl text-sm text-ink-soft">
        Stick a QR sticker on each product. Customers scan it, type their number and get a stamp. A full card unlocks a spin of the reward wheel.
      </p>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
        {[
          ["Customers", sum.customers ?? 0],
          ["Stickers used", `${sum.codes_used ?? 0} / ${sum.codes ?? 0}`],
          ["Waiting to spin / claim", `${sum.ready ?? 0} / ${sum.won ?? 0}`],
          ["Scans this week", sum.scans_7d ?? 0],
        ].map(([label, value]) => (
          <Card key={label} className="py-4">
            <p className="text-xs text-ink-soft">{label}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
          </Card>
        ))}
      </div>

      <StampDesk />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <StampSettings enabled={s?.stamps_enabled ?? false} needed={s?.stamps_needed ?? 5} />
        <RewardManager rewards={rewards ?? []} />
      </div>

      <Card className="text-sm">
        <h2 className="font-semibold">QR stickers</h2>
        <p className="mt-1 mb-4 text-ink-soft">Each code works once. Make a batch, print it on sticker paper or a label printer, and stick one on each product.</p>
        <BatchCreator products={products ?? []} />
        {(batches ?? []).length > 0 && (
          <ul className="mt-5 divide-y divide-line border-t border-line">
            {(batches ?? []).map((b) => (
              <li key={b.id} className="flex flex-wrap items-center gap-3 py-2.5">
                <span className="min-w-0 flex-1">
                  <span className="font-medium">{b.label || "Untitled batch"}</span>
                  <span className="ml-2 text-xs text-ink-soft">
                    {b.products?.name ? `${b.products.name} · ` : ""}
                    {formatDate(b.created_at)}
                  </span>
                </span>
                <span className="text-xs text-ink-soft tabular-nums">
                  {usedBy.get(b.id) ?? 0} / {b.count} used
                </span>
                <Link href={`/admin/stamps/print/${b.id}`} className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline">
                  <Printer className="size-3.5" /> Print
                </Link>
                {!usedBy.get(b.id) && <DeleteBatchButton id={b.id} />}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card className="overflow-x-auto p-0 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 p-4">
          <h2 className="font-semibold">Customers&apos; cards</h2>
          <form className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-soft" />
            <Input name="q" defaultValue={q} placeholder="Phone or claim code" className="pl-9" aria-label="Search cards" />
          </form>
        </div>
        <table className="w-full min-w-[720px] text-left">
          <thead className="border-y border-line bg-surface text-xs text-ink-soft">
            <tr>
              <th className="px-4 py-2 font-medium">Customer</th>
              <th className="px-4 py-2 font-medium">Stamps</th>
              <th className="px-4 py-2 font-medium">Status</th>
              <th className="px-4 py-2 font-medium">Reward</th>
              <th className="px-4 py-2 font-medium">Updated</th>
              <th className="px-4 py-2 font-medium">Card link</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {(cards ?? []).map((c) => (
              <tr key={c.id}>
                <td className="px-4 py-2.5">
                  <p className="font-mono">{c.phone}</p>
                  {c.name && <p className="text-xs text-ink-soft">{c.name}</p>}
                </td>
                <td className="px-4 py-2.5 tabular-nums">
                  {c.stamps} / {c.needed}
                </td>
                <td className="px-4 py-2.5">
                  <Badge color={CARD_STATUS_COLOR[c.status]}>{CARD_STATUS_LABEL[c.status]}</Badge>
                </td>
                <td className="px-4 py-2.5">
                  {c.reward_label ? (
                    <>
                      <p>{c.reward_label}</p>
                      {c.claim_code && <p className="font-mono text-xs text-ink-soft">{c.claim_code}</p>}
                    </>
                  ) : (
                    <span className="text-ink-soft">—</span>
                  )}
                </td>
                <td className="px-4 py-2.5 text-xs text-ink-soft">{formatDate(c.updated_at)}</td>
                <td className="px-4 py-2.5">
                  <CopyButton value={siteUrl(`/stamps/${c.token}`)} label="Copy the customer's private card link" />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!cards?.length && <p className="p-6 text-center text-ink-soft">{q ? "No cards match." : "No cards yet."}</p>}
      </Card>

      <Card className="text-sm">
        <h2 className="font-semibold">Latest scans</h2>
        <ul className="mt-3 divide-y divide-line">
          {(scans ?? []).map((x) => (
            <li key={x.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
              <Badge color={SCAN_RESULT[x.result]?.color ?? "neutral"}>{SCAN_RESULT[x.result]?.label ?? x.result}</Badge>
              <span className="font-mono">{x.phone ?? "—"}</span>
              {x.code && <span className="font-mono text-xs text-ink-soft">{x.code}</span>}
              <span className="text-xs text-ink-soft">{x.via === "staff" ? "by staff" : "scanned"}</span>
              {x.note && <span className="text-xs text-ink-soft">“{x.note}”</span>}
              <span className="ml-auto text-xs text-ink-soft">{formatDate(x.created_at)}</span>
            </li>
          ))}
          {!scans?.length && <li className="py-3 text-ink-soft">No scans yet.</li>}
        </ul>
      </Card>
    </div>
  );
}
