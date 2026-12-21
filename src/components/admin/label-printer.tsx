"use client";

import { useEffect, useMemo, useState } from "react";
import { Printer, Search } from "lucide-react";
import { BarcodeSvg } from "@/components/admin/barcode-svg";
import { Button, Card, Input } from "@/components/ui";
import { cn, formatBDT } from "@/lib/utils";

export type LabelVariant = { id: string; productId: string; name: string; variant: string; price: number; stock: number; barcode: string; hidden: boolean };

/** Common thermal label rolls. Width × height in mm. */
const SIZES = [
  { key: "50x30", w: 50, h: 30 },
  { key: "40x30", w: 40, h: 30 },
  { key: "38x25", w: 38, h: 25 },
  { key: "60x40", w: 60, h: 40 },
] as const;
type SizeKey = (typeof SIZES)[number]["key"];
const SIZE_KEY = "pg-label-size";
const PRICE_KEY = "pg-label-price";

export function LabelPrinter({ variants, initialProduct }: { variants: LabelVariant[]; initialProduct: string | null }) {
  const [q, setQ] = useState("");
  const [copies, setCopies] = useState<Record<string, number>>(() =>
    initialProduct ? Object.fromEntries(variants.filter((v) => v.productId === initialProduct).map((v) => [v.id, 1])) : {},
  );
  const [sizeKey, setSizeKey] = useState<SizeKey>("50x30");
  const [showPrice, setShowPrice] = useState(true);

  useEffect(() => {
    try {
      const s = localStorage.getItem(SIZE_KEY) as SizeKey | null;
      if (s && SIZES.some((x) => x.key === s)) setSizeKey(s);
      if (localStorage.getItem(PRICE_KEY) === "0") setShowPrice(false);
    } catch {
      /* ignore */
    }
  }, []);
  const pickSize = (k: SizeKey) => {
    setSizeKey(k);
    try {
      localStorage.setItem(SIZE_KEY, k);
    } catch {
      /* ignore */
    }
  };
  const togglePrice = (on: boolean) => {
    setShowPrice(on);
    try {
      localStorage.setItem(PRICE_KEY, on ? "1" : "0");
    } catch {
      /* ignore */
    }
  };

  const size = SIZES.find((s) => s.key === sizeKey)!;
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return variants.filter((v) => !t || `${v.name} ${v.variant} ${v.barcode}`.toLowerCase().includes(t));
  }, [variants, q]);
  const labels = variants.flatMap((v) => Array.from({ length: Math.min(500, copies[v.id] ?? 0) }, () => v));
  const setCopy = (id: string, n: number) => setCopies((c) => ({ ...c, [id]: Math.max(0, Math.min(500, Math.floor(n) || 0)) }));
  const fill = (fn: (v: LabelVariant) => number) => setCopies((c) => ({ ...c, ...Object.fromEntries(list.map((v) => [v.id, fn(v)])) }));

  return (
    <>
      {/* One label per page, the size of the label roll: what thermal printer drivers expect. */}
      <style>{`@media print { @page { size: ${size.w}mm ${size.h}mm; margin: 0 } html, body { margin: 0 !important; background: #fff !important } }`}</style>

      <div className="grid grid-cols-1 gap-6 print:hidden xl:grid-cols-[1fr_340px]">
        <Card className="p-0">
          <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
            <div className="relative min-w-48 flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-soft" />
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search product, color or code" className="pl-9" />
            </div>
            <Button variant="secondary" size="sm" onClick={() => fill((v) => Math.max(0, v.stock))}>1 per item in stock</Button>
            <Button variant="secondary" size="sm" onClick={() => fill(() => 1)}>1 each</Button>
            <Button variant="ghost" size="sm" onClick={() => fill(() => 0)}>Clear</Button>
          </div>
          <div className="max-h-[65vh] overflow-auto">
            <table className="w-full text-left text-sm">
              <thead className="sticky top-0 bg-surface text-xs text-ink-soft">
                <tr>
                  <th className="px-4 py-2 font-medium">Product</th>
                  <th className="px-4 py-2 font-medium">Code</th>
                  <th className="px-4 py-2 text-right font-medium">Stock</th>
                  <th className="px-4 py-2 text-right font-medium">Labels</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {list.map((v) => (
                  <tr key={v.id} className={cn((copies[v.id] ?? 0) > 0 && "bg-accent/5")}>
                    <td className="px-4 py-2">
                      <span className="font-medium">{v.name}</span>
                      {v.hidden && <span className="ml-1.5 text-xs text-ink-soft">(hidden)</span>}
                      <span className="block text-xs text-ink-soft">{[v.variant, formatBDT(v.price)].filter(Boolean).join(" · ")}</span>
                    </td>
                    <td className="px-4 py-2 font-mono text-xs">{v.barcode}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{v.stock}</td>
                    <td className="px-4 py-2 text-right">
                      <Input
                        type="number"
                        min={0}
                        max={500}
                        value={copies[v.id] ?? 0}
                        onChange={(e) => setCopy(v.id, Number(e.target.value))}
                        className="ml-auto h-8 w-20 text-right"
                        aria-label={`Labels for ${v.name} ${v.variant}`}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!list.length && <p className="p-6 text-ink-soft">No products match.</p>}
          </div>
        </Card>

        <div className="grid h-fit gap-4">
          <Card className="grid gap-4 text-sm">
            <div>
              <p className="font-medium">Label size</p>
              <div className="mt-2 grid grid-cols-4 gap-1.5">
                {SIZES.map((s) => (
                  <button
                    key={s.key}
                    type="button"
                    onClick={() => pickSize(s.key)}
                    className={cn("h-9 rounded-lg border text-xs font-medium", s.key === sizeKey ? "border-ink bg-ink text-white" : "border-line hover:border-ink/30")}
                  >
                    {s.w}×{s.h}
                  </button>
                ))}
              </div>
            </div>
            <label className="inline-flex items-center gap-2">
              <input type="checkbox" className="size-4 accent-accent" checked={showPrice} onChange={(e) => togglePrice(e.target.checked)} />
              Show price on the label
            </label>
            <div className="grid place-items-center rounded-lg bg-surface p-4">
              {labels[0] || list[0] ? (
                <Label v={labels[0] ?? list[0]} w={size.w} h={size.h} showPrice={showPrice} className="bg-white shadow-sm ring-1 ring-line" />
              ) : (
                <p className="text-ink-soft">Preview</p>
              )}
            </div>
            <Button size="lg" variant="accent" disabled={!labels.length} onClick={() => window.print()}>
              <Printer className="size-4" /> Print {labels.length} label{labels.length === 1 ? "" : "s"}
            </Button>
            <ul className="list-disc space-y-1 pl-4 text-xs text-ink-soft">
              <li>In the print window pick your label printer, set paper size to {size.w} × {size.h} mm, margins to None and scale to 100%.</li>
              <li>Turn off &ldquo;Headers and footers&rdquo;.</li>
              <li>Print 1 label first to check it lines up.</li>
            </ul>
          </Card>
        </div>
      </div>

      {/* What actually prints */}
      <div className="hidden print:block">
        {labels.map((v, i) => (
          <Label key={i} v={v} w={size.w} h={size.h} showPrice={showPrice} className="break-after-page" />
        ))}
      </div>
    </>
  );
}

function Label({ v, w, h, showPrice, className }: { v: LabelVariant; w: number; h: number; showPrice: boolean; className?: string }) {
  const small = h < 28;
  return (
    <div
      className={cn("flex flex-col overflow-hidden bg-white text-black", className)}
      style={{ width: `${w}mm`, height: `${h}mm`, padding: "1.5mm 2mm", boxSizing: "border-box", fontFamily: "Arial, Helvetica, sans-serif" }}
    >
      <p className="line-clamp-2 leading-tight font-bold" style={{ fontSize: small ? "6.5pt" : "7.5pt" }}>{v.name}</p>
      <p className="flex justify-between gap-1 leading-tight" style={{ fontSize: small ? "6pt" : "7pt" }}>
        <span className="truncate">{v.variant}</span>
        {showPrice && <span className="shrink-0 font-bold">Tk {v.price.toLocaleString("en-US")}</span>}
      </p>
      <div className="mt-auto flex min-h-0 flex-1 items-end justify-center pt-0.5">
        <BarcodeSvg value={v.barcode} height={60} barWidth={2} className="h-full max-h-[12mm] w-full" />
      </div>
      <p className="text-center leading-none tracking-wider" style={{ fontSize: "6.5pt", fontFamily: "monospace" }}>{v.barcode}</p>
    </div>
  );
}
