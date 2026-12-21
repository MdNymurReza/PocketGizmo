import type { Metadata } from "next";
import { Palette, Printer, Truck, Type } from "lucide-react";
import { createClient, getSessionProfile } from "@/lib/supabase/server";
import { NameKeychainBuilder } from "@/components/shop/name-keychain-builder";
import { EmptyState, ButtonLink } from "@/components/ui";
import { kcFontVars } from "@/lib/name-keychain-fonts";
import { NAME_KC_SLUG, STYLE_OPTION, type KcColor, type KcStyle } from "@/lib/name-keychain";

export const metadata: Metadata = {
  title: "Make your own name keychain",
  description: "Type a name, pick a font and colours, and see your 3D-printed keychain live before you order. Cash on delivery across Bangladesh.",
};

export default async function NameKeychainPage() {
  const supabase = await createClient();
  const [{ data: product }, { data: filaments }, session] = await Promise.all([
    supabase
      .from("products")
      .select("id, is_active, product_variants(id, price, options, is_active, sort_order)")
      .eq("slug", NAME_KC_SLUG)
      .maybeSingle(),
    supabase.from("filaments").select("id, color, hex, material").eq("in_stock", true).order("color"),
    getSessionProfile(),
  ]);
  const isAdmin = session.profile?.role === "admin";

  // One swatch per colour name, even if the colour exists in several materials.
  const seen = new Set<string>();
  const colors: KcColor[] = [];
  for (const f of filaments ?? []) {
    const k = f.color.trim().toLowerCase();
    if (!f.hex || seen.has(k)) continue;
    seen.add(k);
    colors.push({ id: f.id, name: f.color.trim(), hex: f.hex, material: f.material ?? "" });
  }

  const variants: Partial<Record<KcStyle, { id: string; price: number; options: Record<string, string> }>> = {};
  for (const v of product?.product_variants ?? []) {
    if (!v.is_active) continue;
    const opts = v.options as Record<string, string>;
    const style = (Object.keys(STYLE_OPTION) as KcStyle[]).find((s) => STYLE_OPTION[s] === opts.Style);
    if (style) variants[style] = { id: v.id, price: Number(v.price), options: opts };
  }

  const ready = product && (product.is_active || isAdmin) && variants.single && colors.length > 0;

  return (
    <div className={`${kcFontVars} mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-10`}>
      <header className="mb-5 max-w-2xl sm:mb-8">
        <p className="text-sm font-medium text-accent">Name keychain maker</p>
        <h1 className="mt-1 text-3xl font-semibold sm:text-4xl">Your name, printed your way</h1>
        <p className="mt-2 hidden text-ink-soft sm:block">
          Type a name, try the fonts and colours, and watch your keychain change as you go. We 3D-print exactly what you design.
        </p>
      </header>

      {isAdmin && product && !product.is_active && (
        <p className="mb-6 rounded-lg border border-warning/30 bg-warning/5 px-4 py-3 text-sm text-warning">
          Only you can see this page: the name keychain is switched off. Set the prices and turn it on in Admin → Name keychains.
        </p>
      )}

      {ready ? (
        <NameKeychainBuilder productId={product.id} variants={variants} colors={colors} />
      ) : (
        <EmptyState
          icon={Type}
          title="The name keychain maker is almost ready"
          text={
            isAdmin && colors.length === 0
              ? "Add your filament colours in Admin → Filaments (and mark them in stock) so customers can pick them."
              : "We're setting it up. In the meantime, we can make one for you as a custom order."
          }
          action={<ButtonLink href={isAdmin ? "/admin/filaments" : "/custom-order"}>{isAdmin ? "Add filament colours" : "Request a custom print"}</ButtonLink>}
          className="rounded-xl border border-dashed border-line py-16"
        />
      )}

      <section className="mt-16 grid grid-cols-1 gap-4 border-t border-line pt-10 sm:grid-cols-2 lg:grid-cols-4" aria-label="How it works">
        {[
          { icon: Type, title: "Type your name", text: "Up to two lines, in a font that suits you." },
          { icon: Palette, title: "Pick your colours", text: "Real filament colours that we have in stock." },
          { icon: Printer, title: "We print it", text: "Made for you after you order, checked by hand." },
          { icon: Truck, title: "Pay on delivery", text: "Cash on delivery, or bKash, Nagad and Rocket." },
        ].map(({ icon: Icon, title, text }) => (
          <div key={title} className="flex gap-3 rounded-xl bg-surface p-4">
            <Icon className="mt-0.5 size-5 shrink-0 text-accent" strokeWidth={1.75} />
            <div>
              <p className="text-sm font-semibold">{title}</p>
              <p className="mt-0.5 text-sm text-ink-soft">{text}</p>
            </div>
          </div>
        ))}
      </section>
    </div>
  );
}
