"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { Check, Minus, Plus, ShoppingBag, Sparkles, Users, X, Zap } from "lucide-react";
import { toast } from "sonner";
import { PREORDER_MAX, useCart } from "@/lib/cart-store";
import { Button } from "@/components/ui";
import { cn, formatBDT } from "@/lib/utils";
import {
  ALLOWED_HINT,
  GOOD_PAIRS,
  KC_FONTS,
  MAX_CHARS,
  NAME_KC_SLUG,
  cleanLine,
  designSummary,
  fontOf,
  type KcColor,
  type KcFontKey,
  type KcStyle,
  type NameDesign,
} from "@/lib/name-keychain";
import { KeychainPreview } from "./keychain-preview";

type Variant = { id: string; price: number; options: Record<string, string> };

export function NameKeychainBuilder({
  productId,
  variants,
  colors,
}: {
  productId: string;
  variants: Partial<Record<KcStyle, Variant>>;
  colors: KcColor[];
}) {
  const router = useRouter();
  const add = useCart((s) => s.add);
  const styles = (["single", "layered"] as const).filter((s) => variants[s] && (s === "single" || colors.length >= 2));

  const byName = (n: string) => colors.find((c) => c.name.toLowerCase().includes(n));
  const [style, setStyle] = useState<KcStyle>(styles.includes("layered") ? "layered" : "single");
  const [line1, setLine1] = useState("");
  const [line2, setLine2] = useState("");
  const [showLine2, setShowLine2] = useState(false);
  const [font, setFont] = useState<KcFontKey>("wave");
  const [base, setBase] = useState<KcColor>(byName("purple") ?? byName("black") ?? colors[0]);
  const [letter, setLetter] = useState<KcColor>(() => {
    const first = byName("purple") ?? byName("black") ?? colors[0];
    return colors.find((c) => c.id !== first?.id && c.name.toLowerCase().includes("white")) ?? colors.find((c) => c.id !== first?.id) ?? colors[0];
  });
  const [qty, setQty] = useState(1);
  const [friendsOpen, setFriendsOpen] = useState(false);
  const [friends, setFriends] = useState("");
  const [stripped, setStripped] = useState(false);
  const [added, setAdded] = useState(false);

  const variant = variants[style]!;
  const layered = style === "layered";
  const f = fontOf(font);
  const lines = [line1, showLine2 ? line2 : ""];

  const friendNames = useMemo(
    () =>
      [...new Set(friends.split(/[\n,]+/).map((n) => cleanLine(n).trim()).filter(Boolean))].slice(0, 30),
    [friends],
  );

  const pairs = useMemo(
    () =>
      GOOD_PAIRS.map(([a, b]) => [byName(a), byName(b)] as const)
        .filter((p): p is readonly [KcColor, KcColor] => Boolean(p[0] && p[1] && p[0].id !== p[1].id))
        .slice(0, 6),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [colors],
  );

  const onName = (v: string, set: (s: string) => void) => {
    const clean = cleanLine(v);
    setStripped(clean.length < Math.min(v.replace(/\s{2,}/g, " ").length, MAX_CHARS));
    set(clean);
  };

  const designFor = (first: string): NameDesign => ({
    lines: [first, showLine2 ? line2 : ""],
    font,
    style,
    base,
    letter: layered ? letter : null,
  });

  const count = (line1.trim() ? 1 : 0) + friendNames.filter((n) => n.toLowerCase() !== line1.trim().toLowerCase()).length;
  const total = variant.price * (friendNames.length ? count : qty);

  const addAll = (goToCart: boolean) => {
    if (!line1.trim()) {
      toast.error("Type a name first");
      document.getElementById("kc-name")?.focus();
      return;
    }
    if (layered && base.id === letter.id) {
      toast.error("Pick two different colours for a two-colour keychain");
      return;
    }
    const names = [line1.trim(), ...friendNames.filter((n) => n.toLowerCase() !== line1.trim().toLowerCase())];
    for (const n of names) {
      const design = designFor(n);
      const details = designSummary(design);
      add(
        {
          variantId: variant.id,
          productId,
          slug: NAME_KC_SLUG,
          name: "Name keychain",
          options: variant.options,
          image: null,
          price: variant.price,
          stock: PREORDER_MAX,
          preorder: true,
          ready: 0,
          details,
          lineId: `nk:${details}`,
          design,
        },
        names.length > 1 ? 1 : qty,
      );
    }
    if (goToCart) return router.push("/cart");
    toast.success(names.length > 1 ? `${names.length} name keychains added` : "Name keychain added", {
      description: names.join(", "),
      action: { label: "View cart", onClick: () => router.push("/cart") },
    });
    setAdded(true);
    setTimeout(() => setAdded(false), 1600);
    setFriends("");
    setFriendsOpen(false);
    setQty(1);
  };

  const step = (n: number, title: string, hint?: React.ReactNode) => (
    <div className="mb-3 flex items-baseline justify-between gap-3">
      <h2 className="flex items-center gap-2.5 font-semibold">
        <span className="grid size-6 place-items-center rounded-full bg-ink text-xs text-white">{n}</span>
        {title}
      </h2>
      {hint && <span className="text-xs text-ink-soft">{hint}</span>}
    </div>
  );

  const swatches = (value: KcColor, set: (c: KcColor) => void, label: string, avoid?: KcColor) => (
    <div>
      <p className="mb-2 text-sm">
        <span className="text-ink-soft">{label}:</span> <span className="font-medium">{value.name}</span>
        {value.material && <span className="text-ink-soft"> · {value.material}</span>}
      </p>
      <div className="flex flex-wrap gap-2.5" role="radiogroup" aria-label={label}>
        {colors.map((c) => {
          const on = c.id === value.id;
          const clash = avoid?.id === c.id;
          return (
            <button
              key={c.id}
              type="button"
              role="radio"
              aria-checked={on}
              aria-label={`${c.name}${c.material ? ` ${c.material}` : ""}${clash ? " (same as the other colour)" : ""}`}
              title={c.name}
              onClick={() => set(c)}
              className={cn(
                "relative size-10 rounded-full border border-ink/15 shadow-inner transition-transform hover:scale-105",
                on && "ring-2 ring-accent ring-offset-2",
                clash && !on && "opacity-40",
              )}
              style={{ background: c.hex }}
            >
              {on && <Check className="absolute inset-0 m-auto size-4 text-white mix-blend-difference" strokeWidth={3} />}
            </button>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:gap-12">
      {/* Preview: pinned under the header on phones, sticky column on desktop */}
      <div className="sticky top-14 z-20 -mx-4 bg-white/95 px-4 pt-2 pb-3 backdrop-blur-md sm:mx-0 sm:px-0 lg:top-24 lg:h-fit lg:bg-transparent lg:p-0 lg:backdrop-blur-none">
        <div className="relative overflow-hidden rounded-2xl border border-line bg-[#efedf6] bg-[linear-gradient(#e2dfec_1px,transparent_1px),linear-gradient(90deg,#e2dfec_1px,transparent_1px)] bg-[size:22px_22px] p-4 sm:p-8">
          <div className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-accent/10 to-transparent" />
          <p className="relative mb-1 flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-ink-soft uppercase">
            <span className="size-1.5 animate-pulse rounded-full bg-success" /> Live preview
          </p>
          <div className="relative mx-auto grid h-[22vh] max-w-xl place-items-center sm:h-64 lg:h-80">
            <KeychainPreview
              lines={lines}
              fontCss={f.css}
              base={base?.hex ?? "#7c3aed"}
              letter={letter?.hex}
              layered={layered}
              className="max-h-full"
            />
          </div>
          <div className="relative mt-1 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-soft">
            <span>
              {f.label} · {layered ? `${base?.name} + ${letter?.name}` : base?.name}
            </span>
            <span className="font-semibold text-ink tabular-nums">{formatBDT(variant.price)}</span>
          </div>
        </div>
        <p className="mt-3 hidden text-xs text-ink-soft lg:block">
          The preview is a close guide. Your keychain is printed in the real filament colours you pick.
        </p>
      </div>

      <div className="min-w-0 space-y-9 pb-24 lg:pb-0">
        {styles.length > 1 && (
          <section>
            {step(1, "Choose a style")}
            <div className="grid grid-cols-2 gap-3">
              {styles.map((s) => {
                const v = variants[s]!;
                const on = style === s;
                return (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setStyle(s)}
                    aria-pressed={on}
                    className={cn(
                      "rounded-xl border p-4 text-left transition-colors",
                      on ? "border-ink bg-ink text-white" : "border-line bg-white hover:border-ink/30",
                    )}
                  >
                    <span className="flex items-center gap-1.5">
                      <span className="size-4 rounded-full border border-white/40" style={{ background: base?.hex }} />
                      {s === "layered" && <span className="-ml-2.5 size-4 rounded-full border border-white/40" style={{ background: letter?.hex }} />}
                    </span>
                    <span className="mt-2 block font-semibold">{s === "single" ? "Single colour" : "Two-colour"}</span>
                    <span className={cn("block text-xs", on ? "text-white/70" : "text-ink-soft")}>
                      {s === "single" ? "One solid colour" : "Letters pop on a coloured base"}
                    </span>
                    <span className="mt-2 block font-semibold tabular-nums">{formatBDT(v.price)}</span>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        <section>
          {step(styles.length > 1 ? 2 : 1, "Type the name", `${line1.length}/${MAX_CHARS}`)}
          <input
            id="kc-name"
            value={line1}
            onChange={(e) => onName(e.target.value, setLine1)}
            placeholder="e.g. Samiha"
            autoComplete="off"
            autoCapitalize="words"
            enterKeyHint="done"
            maxLength={MAX_CHARS + 4}
            className="h-14 w-full rounded-xl border-2 border-line bg-white px-4 text-xl font-semibold outline-none transition-colors placeholder:font-normal placeholder:text-ink-soft/50 focus:border-accent"
            aria-describedby="kc-name-hint"
          />
          <AnimatePresence initial={false}>
            {showLine2 && (
              <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
                <div className="relative mt-2">
                  <input
                    value={line2}
                    onChange={(e) => onName(e.target.value, setLine2)}
                    placeholder="2nd line, e.g. 10 or Class 5"
                    autoComplete="off"
                    maxLength={MAX_CHARS + 4}
                    className="h-12 w-full rounded-xl border border-line bg-white px-4 pr-11 outline-none focus:border-accent"
                    aria-label="Second line"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setShowLine2(false);
                      setLine2("");
                    }}
                    className="absolute top-1/2 right-2 grid size-8 -translate-y-1/2 place-items-center rounded-md text-ink-soft hover:bg-surface"
                    aria-label="Remove second line"
                  >
                    <X className="size-4" />
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
          <div className="mt-2 flex items-start justify-between gap-3">
            <p id="kc-name-hint" className={cn("text-xs", stripped ? "text-warning" : "text-ink-soft")}>
              {stripped ? `Only ${ALLOWED_HINT}.` : `Up to ${MAX_CHARS} letters per line, in English.`}
            </p>
            {!showLine2 && (
              <button type="button" onClick={() => setShowLine2(true)} className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-accent hover:underline">
                <Plus className="size-3.5" /> 2nd line
              </button>
            )}
          </div>
        </section>

        <section>
          {step(styles.length > 1 ? 3 : 2, "Pick a font", f.label)}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            {KC_FONTS.map((x) => {
              const on = font === x.key;
              return (
                <button
                  key={x.key}
                  type="button"
                  onClick={() => setFont(x.key)}
                  aria-pressed={on}
                  className={cn(
                    "group relative flex h-20 flex-col justify-between overflow-hidden rounded-xl border px-3 py-2 text-left transition-colors",
                    on ? "border-accent bg-accent/5 ring-1 ring-accent" : "border-line bg-white hover:border-ink/30",
                  )}
                >
                  <span className="truncate text-2xl leading-tight" style={{ fontFamily: x.css }}>
                    {line1.trim() || "Your name"}
                  </span>
                  <span className={cn("text-[11px] font-medium", on ? "text-accent" : "text-ink-soft")}>{x.label}</span>
                  {on && <Check className="absolute top-2 right-2 size-4 text-accent" strokeWidth={2.5} />}
                </button>
              );
            })}
          </div>
        </section>

        <section>
          {step(styles.length > 1 ? 4 : 3, layered ? "Pick two colours" : "Pick a colour")}
          {layered && pairs.length > 0 && (
            <div className="mb-5">
              <p className="mb-2 flex items-center gap-1.5 text-sm text-ink-soft">
                <Sparkles className="size-3.5 text-accent" /> Try these
              </p>
              <div className="flex flex-wrap gap-2">
                {pairs.map(([a, b]) => {
                  const on = base.id === a.id && letter.id === b.id;
                  return (
                    <button
                      key={a.id + b.id}
                      type="button"
                      onClick={() => {
                        setBase(a);
                        setLetter(b);
                      }}
                      className={cn(
                        "inline-flex items-center gap-2 rounded-full border py-1.5 pr-3 pl-1.5 text-xs font-medium transition-colors",
                        on ? "border-ink bg-ink text-white" : "border-line bg-white hover:border-ink/30",
                      )}
                    >
                      <span className="relative flex">
                        <span className="size-5 rounded-full border border-ink/15" style={{ background: a.hex }} />
                        <span className="-ml-2 size-5 rounded-full border border-ink/15" style={{ background: b.hex }} />
                      </span>
                      {a.name} + {b.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          <div className="space-y-5">
            {swatches(base, setBase, layered ? "Base colour" : "Colour", layered ? letter : undefined)}
            {layered && swatches(letter, setLetter, "Letter colour", base)}
          </div>
        </section>

        <section>
          {step(styles.length > 1 ? 5 : 4, "How many?")}
          {!friendNames.length && (
            <div className="flex items-center justify-between gap-4 rounded-xl border border-line p-3">
              <div className="flex h-11 items-center rounded-lg border border-line">
                <button type="button" className="grid h-full w-11 place-items-center text-ink-soft hover:text-ink disabled:opacity-30" onClick={() => setQty((q) => Math.max(1, q - 1))} disabled={qty <= 1} aria-label="One less">
                  <Minus className="size-4" />
                </button>
                <span className="w-8 text-center font-semibold tabular-nums">{qty}</span>
                <button type="button" className="grid h-full w-11 place-items-center text-ink-soft hover:text-ink disabled:opacity-30" onClick={() => setQty((q) => Math.min(PREORDER_MAX, q + 1))} disabled={qty >= PREORDER_MAX} aria-label="One more">
                  <Plus className="size-4" />
                </button>
              </div>
              <p className="text-right text-sm text-ink-soft">
                Same name, {qty} piece{qty === 1 ? "" : "s"}
              </p>
            </div>
          )}

          <div className="mt-3 rounded-xl border border-dashed border-accent/40 bg-accent/5 p-4">
            {!friendsOpen ? (
              <button type="button" onClick={() => setFriendsOpen(true)} className="flex w-full items-center gap-3 text-left">
                <span className="grid size-9 shrink-0 place-items-center rounded-full bg-white text-accent shadow-xs">
                  <Users className="size-4" />
                </span>
                <span>
                  <span className="block text-sm font-semibold">One for each friend?</span>
                  <span className="block text-xs text-ink-soft">Same font and colours, a different name on each. Great for groups and gifts.</span>
                </span>
              </button>
            ) : (
              <div>
                <label htmlFor="kc-friends" className="text-sm font-semibold">
                  More names, one per line
                </label>
                <textarea
                  id="kc-friends"
                  value={friends}
                  onChange={(e) => setFriends(e.target.value)}
                  rows={4}
                  placeholder={"Rafi\nNabil\nTasnim"}
                  className="mt-2 w-full rounded-lg border border-line bg-white px-3 py-2 outline-none focus:border-accent"
                />
                <div className="mt-2 flex items-center justify-between gap-3 text-xs text-ink-soft">
                  <span>
                    {friendNames.length ? `${count} keychain${count === 1 ? "" : "s"} in total, one of each name` : "Each name becomes its own keychain."}
                  </span>
                  <button
                    type="button"
                    className="font-medium text-ink hover:underline"
                    onClick={() => {
                      setFriends("");
                      setFriendsOpen(false);
                    }}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Order: inline on desktop, fixed bar on phones */}
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white/95 px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] shadow-[0_-8px_24px_-12px_rgba(11,11,15,0.18)] backdrop-blur-md lg:static lg:rounded-2xl lg:border lg:p-5 lg:shadow-none" data-buybar>
          <div className="mx-auto flex max-w-xl items-center gap-3 lg:max-w-none">
            <div className="min-w-0 flex-1">
              <p className="text-xs text-ink-soft">
                {friendNames.length ? `${count} keychains` : `${qty} × ${formatBDT(variant.price)}`} · pay on delivery
              </p>
              <p className="text-xl font-semibold tabular-nums">{formatBDT(total)}</p>
            </div>
            <Button variant="accent" className={cn("h-12 shrink-0 px-4 sm:px-5", added && "bg-success hover:bg-success")} onClick={() => addAll(false)}>
              {added ? <Check className="size-4" /> : <ShoppingBag className="size-4" />}
              <span>{added ? "Added" : "Add to cart"}</span>
            </Button>
            <Button className="hidden h-12 shrink-0 px-5 sm:inline-flex" onClick={() => addAll(true)}>
              <Zap className="size-4" /> Buy now
            </Button>
          </div>
        </div>
        <p className="hidden text-center text-xs text-ink-soft lg:block">
          Printed for you after you order. <Link href="/shipping-policy" className="underline">Delivery info</Link>
        </p>
      </div>
    </div>
  );
}
