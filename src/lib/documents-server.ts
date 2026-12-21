import "server-only";
import QRCode from "qrcode";
import { createClient, requireAdmin, requirePosUser } from "@/lib/supabase/server";
import { siteUrl } from "@/lib/notify";
import type { TrackedOrder } from "@/lib/orders";
import { DOC_SETTINGS_SELECT, docFromOrder, docFromSale, docFromTracked, docSettings, type DocData } from "@/lib/documents";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function getDocSettings() {
  const supabase = await createClient();
  const { data } = await supabase.from("settings").select(DOC_SETTINGS_SELECT).eq("id", 1).maybeSingle();
  return docSettings(data);
}

export const qrSvg = (url: string | null) => (url ? QRCode.toString(url, { type: "svg", margin: 0, errorCorrectionLevel: "M" }) : Promise.resolve(null));

export const saleReceiptPath = (id: string, token: string) => `/print/receipt/${id}?t=${token}`;
export const saleInvoicePath = (id: string, token?: string) => `/print/invoice/sale/${id}${token ? `?t=${token}` : ""}`;
export const orderInvoicePath = (number: string, token?: string) => `/print/invoice/order/${encodeURIComponent(number)}${token ? `?t=${token}` : ""}`;

/**
 * A counter sale. With the sale's secret token anyone can open it (the customer's QR / WhatsApp link);
 * without it only the counter (admin or staff) can.
 */
export async function loadSaleDoc(id: string, token: string | undefined): Promise<{ doc: DocData; staff: boolean } | null> {
  if (!UUID_RE.test(id)) return null;
  if (token) {
    if (!UUID_RE.test(token)) return null;
    const supabase = await createClient();
    const { data } = await supabase.rpc("pos_public_receipt", { p_id: id, p_token: token });
    if (!data) return null;
    const s = data as unknown as Parameters<typeof docFromSale>[0];
    return { doc: docFromSale({ ...s, note: null }, siteUrl(saleReceiptPath(id, token))), staff: false };
  }
  let supabase;
  try {
    ({ supabase } = await requirePosUser());
  } catch {
    return null;
  }
  const { data } = await supabase.from("pos_sales").select("*, pos_sale_items(*)").eq("id", id).maybeSingle();
  if (!data) return null;
  return { doc: docFromSale(data, siteUrl(saleReceiptPath(id, data.receipt_token))), staff: true };
}

/**
 * An online order. Admins see the full contact details; with the tracking token the customer sees their own copy
 * without the phone number and street address.
 */
export async function loadOrderDoc(number: string, token: string | undefined): Promise<{ doc: DocData; staff: boolean } | null> {
  if (!number || number.length > 40) return null;
  try {
    const { supabase } = await requireAdmin();
    const { data } = await supabase.from("orders").select("*, order_items(*)").eq("order_number", number).maybeSingle();
    if (data) return { doc: docFromOrder(data, siteUrl(`/order/${encodeURIComponent(number)}?t=${data.tracking_token}`)), staff: true };
  } catch {
    /* not an admin: fall through to the customer's copy */
  }
  if (!token || !UUID_RE.test(token)) return null;
  const supabase = await createClient();
  const { data } = await supabase.rpc("track_order", { p_order_number: number, p_phone: "", p_token: token });
  if (!data) return null;
  return { doc: docFromTracked(data as unknown as TrackedOrder, siteUrl(`/order/${encodeURIComponent(number)}?t=${token}`)), staff: false };
}
