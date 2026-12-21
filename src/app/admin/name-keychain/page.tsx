import type { Metadata } from "next";
import Link from "next/link";
import { ArrowUpRight, Palette } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { Badge, ButtonLink, Card, EmptyState, PageTitle } from "@/components/ui";
import { NameKeychainSettings } from "@/components/admin/name-keychain-settings";
import { NAME_KC_PATH, NAME_KC_SLUG, STYLE_OPTION } from "@/lib/name-keychain";
import { ORDER_STATUS_COLOR } from "@/lib/orders";
import { STATUS_LABEL, formatDay } from "@/lib/utils";

export const metadata: Metadata = { title: "Name keychains" };

export default async function NameKeychainAdminPage() {
  const supabase = await createClient();
  const { data: product } = await supabase
    .from("products")
    .select("id, is_active, product_variants(price, options, is_active)")
    .eq("slug", NAME_KC_SLUG)
    .maybeSingle();
  const [{ data: colours }, { data: orders }] = await Promise.all([
    supabase.from("filaments").select("id, color, hex, in_stock").order("color"),
    product
      ? supabase
          .from("orders")
          .select("order_number, status, created_at, customer_name, order_items!inner(id, details, quantity, variant_options, product_id)")
          .eq("order_items.product_id", product.id)
          .neq("status", "cancelled")
          .order("created_at", { ascending: false })
          .limit(40)
      : Promise.resolve({ data: [] as never[] }),
  ]);

  const items = (orders ?? []).flatMap((o) => o.order_items.map((it) => ({ ...it, orders: o })));
  const variant = (style: string) => product?.product_variants.find((v) => (v.options as Record<string, string>).Style === style);
  const single = variant(STYLE_OPTION.single);
  const layered = variant(STYLE_OPTION.layered);
  const inStock = (colours ?? []).filter((c) => c.in_stock);

  return (
    <>
      <PageTitle
        action={
          <ButtonLink href={NAME_KC_PATH} variant="secondary" size="sm" target="_blank">
            Open the maker <ArrowUpRight className="size-3.5" />
          </ButtonLink>
        }
      >
        Name keychains
      </PageTitle>

      {!product ? (
        <EmptyState title="The name keychain product is missing" text="Apply the latest database update, then reload this page." className="rounded-xl border border-dashed border-line py-12" />
      ) : (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
          <div className="grid gap-6">
            <NameKeychainSettings
              initial={{
                active: product.is_active,
                single: Number(single?.price ?? 0),
                layered: Number(layered?.price ?? 0),
                layeredOn: layered?.is_active ?? true,
              }}
            />

            <Card className="p-0">
              <div className="flex items-center justify-between border-b border-line px-5 py-3">
                <h2 className="font-semibold">To print</h2>
                <span className="text-xs text-ink-soft">Latest 40 orders, cancelled ones hidden</span>
              </div>
              {items.length ? (
                <ul className="divide-y divide-line">
                  {items.map((it) => {
                    const o = it.orders;
                    return (
                      <li key={it.id} className="flex flex-wrap items-start gap-x-4 gap-y-1 px-5 py-3 text-sm">
                        <div className="min-w-0 flex-1">
                          <p className="font-medium break-words">{it.details ?? "No design saved"}</p>
                          <p className="mt-0.5 text-xs text-ink-soft">
                            {(it.variant_options as Record<string, string>).Style} · × {it.quantity} · {o.customer_name} · {formatDay(o.created_at)}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <Badge color={ORDER_STATUS_COLOR[o.status]}>{STATUS_LABEL[o.status]}</Badge>
                          <Link href={`/admin/orders?q=${o.order_number}`} className="text-xs font-medium text-ink-soft hover:text-ink">
                            {o.order_number}
                          </Link>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="px-5 py-10 text-center text-sm text-ink-soft">No name keychain orders yet.</p>
              )}
            </Card>
          </div>

          <Card className="h-fit">
            <h2 className="flex items-center gap-2 font-semibold">
              <Palette className="size-4 text-accent" /> Colours customers can pick
            </h2>
            <p className="mt-1 text-sm text-ink-soft">These come from your filaments. Only the ones marked in stock are shown.</p>
            {inStock.length ? (
              <ul className="mt-4 flex flex-wrap gap-2">
                {inStock.map((c) => (
                  <li key={c.id} className="inline-flex items-center gap-1.5 rounded-full border border-line py-1 pr-2.5 pl-1 text-xs">
                    <span className="size-4 rounded-full border border-ink/15" style={{ background: c.hex ?? "#ccc" }} />
                    {c.color}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-4 rounded-lg bg-warning/5 px-3 py-2 text-sm text-warning">No colours in stock yet. Customers can&apos;t use the maker until you add some.</p>
            )}
            <ButtonLink href="/admin/filaments" variant="secondary" size="sm" className="mt-4">
              Manage filaments
            </ButtonLink>
          </Card>
        </div>
      )}
    </>
  );
}
