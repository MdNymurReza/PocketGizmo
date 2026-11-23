"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/supabase/server";
import { BD_PHONE_RE, normalizePhone } from "@/lib/bd";
import { sendSms, smsConfigured } from "@/lib/sms";

const saleSchema = z.object({
  customer_name: z.string().trim().min(1, "Enter the customer's name").max(100),
  customer_phone: z.string().transform(normalizePhone).refine((p) => BD_PHONE_RE.test(p), "Enter a valid mobile number (01XXXXXXXXX)"),
  customer_address: z.string().trim().max(300).optional(),
  items: z.array(z.object({ variant_id: z.uuid(), quantity: z.number().int().min(1).max(999) })).min(1, "Scan at least one item").max(200),
  discount: z.number().min(0).max(10_000_000).default(0),
  payment_method: z.enum(["cash", "bkash", "nagad", "rocket"]),
  trx_id: z.string().trim().max(40).optional(),
  cash_received: z.number().min(0).max(10_000_000).optional(),
  note: z.string().trim().max(300).optional(),
});

export type PosSaleInput = z.input<typeof saleSchema>;

/** Messages raised by the database for the person at the counter; anything else is hidden. */
const KNOWN = /Scan at least|name|mobile number|payment method|only be in the bill|Invalid quantity|no longer for sale|Only \d+ left|Discount/i;

export async function createPosSale(input: PosSaleInput): Promise<{ error?: string; id?: string; number?: string }> {
  try {
    const { supabase } = await requireAdmin();
    const parsed = saleSchema.safeParse(input);
    if (!parsed.success) return { error: parsed.error.issues[0].message };
    const { data, error } = await supabase.rpc("pos_create_sale", { p: parsed.data });
    if (error) return { error: KNOWN.test(error.message) ? error.message : `Couldn't save the sale: ${error.message}` };
    const row = data?.[0];
    if (!row) return { error: "Couldn't save the sale" };
    revalidatePath("/admin/pos/sales");
    revalidatePath("/admin/inventory");
    revalidatePath("/admin/products");
    return { id: row.sale_id, number: row.sale_number };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

export async function voidPosSale(id: string, reason: string): Promise<{ error?: string }> {
  try {
    const { supabase } = await requireAdmin();
    if (!z.uuid().safeParse(id).success) return { error: "Invalid sale" };
    const { error } = await supabase.rpc("pos_void_sale", { p_sale: id, p_reason: reason.slice(0, 300) });
    if (error) return { error: error.message };
    revalidatePath("/admin/pos/sales");
    revalidatePath(`/admin/pos/sales/${id}`);
    revalidatePath("/admin/inventory");
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

/** Texts the customer a short receipt. */
export async function sendPosSms(id: string): Promise<{ error?: string }> {
  try {
    const { supabase } = await requireAdmin();
    if (!smsConfigured()) return { error: "SMS isn't set up yet (BulkSMSBD keys missing)" };
    const [{ data: s }, { data: st }] = await Promise.all([
      supabase.from("pos_sales").select("sale_number, customer_phone, total, status").eq("id", id).single(),
      supabase.from("settings").select("store_name").eq("id", 1).single(),
    ]);
    if (!s) return { error: "Sale not found" };
    if (s.status === "voided") return { error: "This sale is voided" };
    const message = `${st?.store_name ?? "PocketGizmo"}: Thank you for shopping! Sale ${s.sale_number}, total Tk${Math.round(Number(s.total)).toLocaleString("en-US")}.`;
    const res = await sendSms(s.customer_phone, message);
    await supabase.from("sms_log").insert({ phone: s.customer_phone, event: "pos_sale", message, ok: res.ok, error: res.error ?? null });
    return res.ok ? {} : { error: res.error ?? "SMS failed" };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

/** Name and address the customer gave last time, from the counter or the website. */
export async function findCustomer(phone: string): Promise<{ name?: string; address?: string }> {
  try {
    const { supabase } = await requireAdmin();
    const p = normalizePhone(phone);
    if (!BD_PHONE_RE.test(p)) return {};
    const [{ data: pos }, { data: web }] = await Promise.all([
      supabase.from("pos_sales").select("customer_name, customer_address, created_at").eq("customer_phone", p).order("created_at", { ascending: false }).limit(1).maybeSingle(),
      supabase.from("orders").select("customer_name, ship_line, ship_area, ship_district, created_at").eq("customer_phone", p).order("created_at", { ascending: false }).limit(1).maybeSingle(),
    ]);
    const latest = pos && (!web || pos.created_at > web.created_at) ? { name: pos.customer_name, address: pos.customer_address ?? undefined } : web ? { name: web.customer_name, address: `${web.ship_line}, ${web.ship_area}, ${web.ship_district}` } : {};
    return latest;
  } catch {
    return {};
  }
}
