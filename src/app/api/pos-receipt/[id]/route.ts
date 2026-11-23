import { NextResponse } from "next/server";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { createClient, requirePosUser } from "@/lib/supabase/server";
import type { Database } from "@/lib/database.types";
import { getStoreSettings } from "@/lib/store-settings";
import { clean, tk, wrapText } from "@/lib/receipt-pdf";
import { posMethodLabel } from "@/lib/pos";
import { variantLabel } from "@/lib/utils";

export const dynamic = "force-dynamic";

const MM = 72 / 25.4;
const W = 80 * MM; // 80 mm receipt roll
const M = 5 * MM;
const ink = rgb(0.05, 0.05, 0.07);
const soft = rgb(0.38, 0.39, 0.43);

type Op = { h: number; draw: (y: number) => void };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Sale = Database["public"]["Tables"]["pos_sales"]["Row"] & { pos_sale_items: Database["public"]["Tables"]["pos_sale_items"]["Row"][] };

/**
 * A counter-sale receipt, 80 mm wide like a supershop slip. ?download=0 opens it in the browser.
 * Opened by the counter (logged in), or by the customer with the sale's secret link (?t=).
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID_RE.test(id)) return new NextResponse("Not found", { status: 404 });
  const token = new URL(request.url).searchParams.get("t");
  let s: Sale | null = null;
  if (token) {
    if (!UUID_RE.test(token)) return new NextResponse("Not found", { status: 404 });
    const supabase = await createClient();
    const { data } = await supabase.rpc("pos_public_receipt", { p_id: id, p_token: token });
    s = data as unknown as Sale | null;
  } else {
    let supabase;
    try {
      ({ supabase } = await requirePosUser());
    } catch {
      return new NextResponse("Not allowed", { status: 403 });
    }
    const { data } = await supabase.from("pos_sales").select("*, pos_sale_items(*)").eq("id", id).maybeSingle();
    s = data;
  }
  if (!s) return new NextResponse("Not found", { status: 404 });
  const store = await getStoreSettings();

  const pdf = await PDFDocument.create();
  pdf.setTitle(`Receipt ${s.sale_number}`);
  pdf.setAuthor(store.storeName);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const inner = W - 2 * M;

  // Lay out first, so the page is exactly as long as the receipt.
  const ops: Op[] = [];
  // The page is made after layout, once its height is known; drawing happens after that.
  const out: { page?: PDFPage } = {};
  const text = (str: string, x: number, y: number, o: { size?: number; f?: PDFFont; color?: typeof ink; align?: "left" | "right" | "center" } = {}) => {
    const size = o.size ?? 8;
    const f = o.f ?? font;
    const t = clean(str);
    const w = f.widthOfTextAtSize(t, size);
    const xx = o.align === "right" ? x - w : o.align === "center" ? x - w / 2 : x;
    out.page!.drawText(t, { x: xx, y, size, font: f, color: o.color ?? ink });
  };
  const line = (str: string, o: Parameters<typeof text>[3] & { gap?: number } = {}) => {
    const size = o.size ?? 8;
    ops.push({ h: size + (o.gap ?? 3), draw: (y) => text(str, o.align === "center" ? W / 2 : o.align === "right" ? W - M : M, y - size, o) });
  };
  const pair = (l: string, r: string, o: { size?: number; f?: PDFFont; color?: typeof ink } = {}) => {
    const size = o.size ?? 8;
    ops.push({ h: size + 4, draw: (y) => { text(l, M, y - size, o); text(r, W - M, y - size, { ...o, align: "right" }); } });
  };
  const rule = (dashed = true) =>
    ops.push({ h: 7, draw: (y) => out.page!.drawLine({ start: { x: M, y: y - 3.5 }, end: { x: W - M, y: y - 3.5 }, thickness: 0.6, color: soft, dashArray: dashed ? [2, 2] : undefined }) });
  const space = (h: number) => ops.push({ h, draw: () => {} });

  line(store.storeName, { size: 14, f: bold, align: "center", gap: 4 });
  if (store.phone) line(store.phone, { align: "center", color: soft });
  const site = (process.env.NEXT_PUBLIC_SITE_URL ?? "").replace(/^https?:\/\//, "").replace(/\/$/, "");
  if (site) line(site, { align: "center", color: soft });
  space(3);
  rule();
  pair(`Sale ${s.sale_number}`, new Date(s.created_at).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Dhaka" }), { f: bold });
  line(s.customer_phone ? `${s.customer_name} · ${s.customer_phone}` : s.customer_name, { color: soft });
  if (s.customer_address) wrapText(s.customer_address, inner, (t) => font.widthOfTextAtSize(t, 8)).forEach((l) => line(l, { color: soft }));
  rule();

  for (const it of s.pos_sale_items) {
    wrapText(it.product_name, inner, (t) => bold.widthOfTextAtSize(t, 8.5)).forEach((l) => line(l, { size: 8.5, f: bold, gap: 2 }));
    const opts = variantLabel(it.variant_options as Record<string, string>);
    pair(`${opts ? `${opts} · ` : ""}${it.quantity} x ${tk(Number(it.unit_price))}`, tk(Number(it.line_total)), { color: soft });
    space(2);
  }
  rule();
  pair("Subtotal", tk(Number(s.subtotal)));
  if (Number(s.discount) > 0) pair("Discount", `-${tk(Number(s.discount))}`);
  if (s.points_used > 0) pair(`Points used (${s.points_used})`, `-${tk(s.points_used)}`);
  space(2);
  pair("TOTAL", tk(Number(s.total)), { size: 12, f: bold });
  space(3);
  pair(`Paid by ${posMethodLabel(s.payment_method)}`, s.trx_id ?? "", { color: soft });
  if (s.cash_received != null) {
    pair("Cash received", tk(Number(s.cash_received)), { color: soft });
    pair("Change", tk(Math.max(0, Number(s.cash_received) - Number(s.total))), { color: soft });
  }
  if (s.status === "voided") {
    space(4);
    line("*** VOIDED ***", { size: 12, f: bold, align: "center", color: rgb(0.8, 0.1, 0.1) });
  }
  if (s.points_earned > 0 && s.status !== "voided") {
    space(3);
    line(`You earned ${s.points_earned} points on this bill`, { align: "center", color: soft });
  }
  rule();
  line("Thank you for shopping with us!", { align: "center", f: bold });
  line("Please keep this receipt.", { align: "center", color: soft });

  const H = ops.reduce((n, o) => n + o.h, 0) + 2 * M;
  out.page = pdf.addPage([W, H]);
  let y = H - M;
  for (const o of ops) {
    o.draw(y);
    y -= o.h;
  }

  const bytes = await pdf.save();
  const download = new URL(request.url).searchParams.get("download") !== "0";
  return new NextResponse(Buffer.from(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="receipt-${s.sale_number}.pdf"`,
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
