import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import QRCode from "qrcode";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { PageTitle } from "@/components/ui";
import { PrintButton } from "@/components/admin/print-button";
import { siteUrl } from "@/lib/notify";
import { stampPath } from "@/lib/stamps";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Print QR stickers" };

const SIZES = {
  "25": { label: "A4 · 25 mm stickers", mm: 25, sheet: true },
  "30": { label: "A4 · 30 mm stickers", mm: 30, sheet: true },
  "40": { label: "A4 · 40 mm stickers", mm: 40, sheet: true },
  l4030: { label: "Label printer 40 × 30 mm", mm: 26, sheet: false, w: 40, h: 30 },
  l5030: { label: "Label printer 50 × 30 mm", mm: 26, sheet: false, w: 50, h: 30 },
} as const;
type Size = keyof typeof SIZES;

export default async function PrintStampsPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ size?: string; unused?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  if (!z.uuid().safeParse(id).success) notFound();
  const size: Size = sp.size && sp.size in SIZES ? (sp.size as Size) : "30";
  const onlyUnused = sp.unused !== "0";
  const supabase = await createClient();
  let q = supabase.from("stamp_codes").select("code, used_at").eq("batch_id", id).order("created_at").limit(1000);
  if (onlyUnused) q = q.is("used_at", null);
  const [{ data: batch }, { data: codes }, { data: st }] = await Promise.all([
    supabase.from("stamp_batches").select("label, count").eq("id", id).single(),
    q,
    supabase.from("settings").select("store_name").eq("id", 1).single(),
  ]);
  if (!batch) notFound();

  const stickers = await Promise.all(
    (codes ?? []).map(async (c) => ({
      code: c.code,
      svg: await QRCode.toString(siteUrl(stampPath(c.code)), { type: "svg", margin: 0, errorCorrectionLevel: "M" }),
    })),
  );
  const s = SIZES[size];
  const label = !s.sheet ? (s as { w: number; h: number }) : null;
  const href = (p: Record<string, string>) => `/admin/stamps/print/${id}?${new URLSearchParams({ size, unused: onlyUnused ? "1" : "0", ...p })}`;

  return (
    <>
      <style>{`@media print { @page { size: ${label ? `${label.w}mm ${label.h}mm` : "A4"}; margin: ${label ? "0" : "8mm"} } html, body { background: #fff !important } }`}</style>
      <div className="print:hidden">
        <PageTitle>Print QR stickers</PageTitle>
        <p className="-mt-3 mb-4 text-sm text-ink-soft">
          {batch.label || "Untitled batch"} · {stickers.length} sticker(s){onlyUnused ? " not used yet" : ""}. Each one leads to {siteUrl("/s/…")}.
        </p>
        <div className="mb-6 flex flex-wrap items-center gap-2">
          {(Object.keys(SIZES) as Size[]).map((k) => (
            <Link
              key={k}
              href={href({ size: k })}
              className={cn("rounded-md px-3 py-1.5 text-sm font-medium", k === size ? "bg-white text-ink shadow-xs ring-1 ring-line" : "text-ink-soft hover:text-ink")}
            >
              {SIZES[k].label}
            </Link>
          ))}
          <Link href={href({ unused: onlyUnused ? "0" : "1" })} className="text-sm text-ink-soft underline hover:text-ink">
            {onlyUnused ? "Include used ones" : "Only unused"}
          </Link>
          <span className="ml-auto flex items-center gap-3">
            <Link href="/admin/stamps" className="text-sm text-ink-soft hover:text-ink">
              Back
            </Link>
            <PrintButton label={`Print ${stickers.length}`} />
          </span>
        </div>
        <p className="mb-4 text-xs text-ink-soft">Test-scan one printed sticker with your phone before sticking them all.</p>
      </div>

      <div className={cn(label ? "grid gap-3 print:block" : "flex flex-wrap gap-[3mm]")}>
        {stickers.map((x) => (
          <div
            key={x.code}
            className={cn(
              "flex flex-col items-center justify-center gap-[1mm] bg-white text-black",
              label ? "border border-dashed border-ink/30 print:break-after-page print:border-0" : "rounded-[2mm] border border-dashed border-ink/30 p-[2mm] print:border-ink/20",
            )}
            style={label ? { width: `${label.w}mm`, height: `${label.h}mm` } : { width: `${s.mm + 4}mm` }}
          >
            <div style={{ width: `${label ? 20 : s.mm}mm`, height: `${label ? 20 : s.mm}mm` }} className="[&>svg]:size-full" dangerouslySetInnerHTML={{ __html: x.svg }} />
            <p className="text-center text-[2.4mm] leading-tight font-semibold">Scan for a stamp</p>
            <p className="font-mono text-[2mm] leading-none tracking-wider">{x.code}</p>
            {s.mm >= 30 && <p className="text-[2mm] leading-none">{st?.store_name ?? "PocketGizmo"}</p>}
          </div>
        ))}
      </div>
    </>
  );
}
