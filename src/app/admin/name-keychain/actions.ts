"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/supabase/server";
import { NAME_KC_SLUG, STYLE_OPTION } from "@/lib/name-keychain";

const schema = z.object({
  active: z.boolean(),
  single: z.number().min(1, "Enter a price for single colour").max(100000),
  layered: z.number().min(1, "Enter a price for two-colour").max(100000),
  layeredOn: z.boolean(),
});

export async function saveNameKeychain(input: z.infer<typeof schema>): Promise<{ error?: string }> {
  try {
    const { supabase } = await requireAdmin();
    const p = schema.safeParse(input);
    if (!p.success) return { error: p.error.issues[0].message };
    const { data: product } = await supabase.from("products").select("id").eq("slug", NAME_KC_SLUG).single();
    if (!product) return { error: "The name keychain product is missing. Run the latest database update." };

    if (p.data.active) {
      const { count } = await supabase.from("filaments").select("id", { count: "exact", head: true }).eq("in_stock", true);
      if (!count) return { error: "Add at least one in-stock filament colour before turning the maker on" };
    }

    const updates = [
      supabase.from("product_variants").update({ price: p.data.single, is_active: true }).eq("product_id", product.id).eq("options->>Style", STYLE_OPTION.single),
      supabase.from("product_variants").update({ price: p.data.layered, is_active: p.data.layeredOn }).eq("product_id", product.id).eq("options->>Style", STYLE_OPTION.layered),
      supabase.from("products").update({ is_active: p.data.active, base_price: p.data.single, preorder_enabled: true }).eq("id", product.id),
    ];
    for (const r of await Promise.all(updates)) if (r.error) return { error: r.error.message };

    revalidatePath("/admin/name-keychain");
    revalidatePath("/name-keychain");
    revalidatePath("/");
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}
