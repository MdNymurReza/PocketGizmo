import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { PageTitle } from "@/components/ui";
import { LabelPrinter, type LabelVariant } from "@/components/admin/label-printer";
import { variantLabel } from "@/lib/utils";

export const metadata: Metadata = { title: "Barcode labels" };

export default async function BarcodesPage({ searchParams }: { searchParams: Promise<{ product?: string }> }) {
  const { product } = await searchParams;
  const supabase = await createClient();
  const { data } = await supabase
    .from("products")
    .select("id, name, is_active, product_variants(id, options, price, stock, barcode, is_active, sort_order)")
    .order("name");

  const variants: LabelVariant[] = (data ?? []).flatMap((p) =>
    [...p.product_variants]
      .filter((v) => v.is_active)
      .sort((a, b) => a.sort_order - b.sort_order)
      .map((v) => ({
        id: v.id,
        productId: p.id,
        name: p.name,
        variant: variantLabel(v.options as Record<string, string>),
        price: Number(v.price),
        stock: v.stock,
        barcode: v.barcode,
        hidden: !p.is_active,
      })),
  );

  return (
    <>
      <div className="print:hidden">
        <PageTitle>Barcode labels</PageTitle>
      </div>
      <LabelPrinter variants={variants} initialProduct={product ?? null} />
    </>
  );
}
