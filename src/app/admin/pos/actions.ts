"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin, requirePosUser } from "@/lib/supabase/server";
import { BD_PHONE_RE, normalizePhone } from "@/lib/bd";
import type { PosCustomer } from "@/lib/database.types";
import { posReceiptLink } from "@/lib/pos";
import { sendSms, smsConfigured } from "@/lib/sms";

const phone = z.string().transform(normalizePhone).refine((p) => BD_PHONE_RE.test(p), "Enter a valid mobile number (01XXXXXXXXX)");

const saleSchema = z
  .object({
    walk_in: z.boolean().default(false),
    customer_name: z.string().trim().max(100).default(""),
    customer_phone: z.string().trim().default(""),
    customer_address: z.string().trim().max(300).optional(),
    items: z.array(z.object({ variant_id: z.uuid(), quantity: z.number().int().min(1).max(999) })).min(1, "Scan at least one item").max(200),
    discount: z.number().min(0).max(10_000_000).default(0),
    points: z.number().int().min(0).max(10_000_000).default(0),
    payment_method: z.enum(["cash", "bkash", "nagad", "rocket"]),
    trx_id: z.string().trim().max(40).optional(),
    cash_received: z.number().min(0).max(10_000_000).optional(),
    note: z.string().trim().max(300).optional(),
  })
  .superRefine((v, ctx) => {
    // A walk-in may leave the number empty; anything typed must still be a real number.
    if (v.walk_in && !v.customer_phone) return;
    if (!v.walk_in && !v.customer_name) ctx.addIssue({ code: "custom", message: "Enter the customer's name" });
    if (!phone.safeParse(v.customer_phone).success)
      ctx.addIssue({ code: "custom", message: v.walk_in ? "Enter a valid mobile number (01XXXXXXXXX) or leave it empty" : "Enter a valid mobile number (01XXXXXXXXX)" });
  })
  .transform((v) => ({ ...v, customer_phone: v.customer_phone ? normalizePhone(v.customer_phone) : "" }));

export type PosSaleInput = z.input<typeof saleSchema>;
export type PosSaleResult = { error?: string; id?: string; number?: string; token?: string; pointsEarned?: number; points?: number };

/** Messages raised by the database for the person at the counter; anything else is hidden. */
const KNOWN = /Scan at least|name|mobile number|payment method|only be in the bill|Invalid quantity|no longer for sale|Only \d+ left|Discount|points|Bills over/i;

export async function createPosSale(input: PosSaleInput): Promise<PosSaleResult> {
  try {
    const { supabase } = await requirePosUser();
    const parsed = saleSchema.safeParse(input);
    if (!parsed.success) return { error: parsed.error.issues[0].message };
    const { data, error } = await supabase.rpc("pos_create_sale", { p: parsed.data });
    if (error) return { error: KNOWN.test(error.message) ? error.message : `Couldn't save the sale: ${error.message}` };
    const row = data?.[0];
    if (!row) return { error: "Couldn't save the sale" };
    revalidatePath("/admin/pos/sales");
    revalidatePath("/admin/inventory");
    revalidatePath("/admin/products");
    return { id: row.sale_id, number: row.sale_number, token: row.receipt_token, pointsEarned: row.points_earned, points: row.points_balance };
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

/** Texts the customer a short receipt with a link to the full one. */
export async function sendPosSms(id: string): Promise<{ error?: string }> {
  try {
    const { supabase } = await requirePosUser();
    if (!smsConfigured()) return { error: "SMS isn't set up yet (BulkSMSBD keys missing)" };
    const [{ data: s }, { data: st }] = await Promise.all([
      supabase.from("pos_sales").select("id, sale_number, customer_phone, total, status, receipt_token, points_earned").eq("id", id).single(),
      supabase.from("settings").select("store_name").eq("id", 1).single(),
    ]);
    if (!s) return { error: "Sale not found" };
    if (s.status === "voided") return { error: "This sale is voided" };
    if (!s.customer_phone) return { error: "This sale has no phone number" };
    const message = [
      `${st?.store_name ?? "PocketGizmo"}: Thank you for shopping! Bill ${s.sale_number}, total Tk${Math.round(Number(s.total)).toLocaleString("en-US")}.`,
      s.points_earned > 0 ? `You earned ${s.points_earned} points.` : "",
      `Receipt: ${posReceiptLink(s.id, s.receipt_token)}`,
    ]
      .filter(Boolean)
      .join(" ");
    const res = await sendSms(s.customer_phone, message);
    await supabase.from("sms_log").insert({ phone: s.customer_phone, event: "pos_sale", message, ok: res.ok, error: res.error ?? null });
    return res.ok ? {} : { error: res.error ?? "SMS failed" };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

/** Who this phone belongs to: last name and address, points and what they bought before (counter and website). */
export async function findCustomer(input: string): Promise<PosCustomer | null> {
  try {
    const { supabase } = await requirePosUser();
    const p = normalizePhone(input);
    if (!BD_PHONE_RE.test(p)) return null;
    const { data } = await supabase.rpc("pos_customer", { p_phone: p });
    return (data as PosCustomer | null) ?? null;
  } catch {
    return null;
  }
}

const cashSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date"),
  opening: z.number().min(0, "Amounts can't be negative").max(10_000_000),
  counted: z.number().min(0, "Amounts can't be negative").max(10_000_000),
  note: z.string().trim().max(300).default(""),
});

/** Saves an end-of-day cash count. The expected amount is worked out by the database. */
export async function saveCashCount(input: z.input<typeof cashSchema>): Promise<{ error?: string; difference?: number }> {
  try {
    const { supabase } = await requirePosUser();
    const parsed = cashSchema.safeParse(input);
    if (!parsed.success) return { error: parsed.error.issues[0].message };
    const d = parsed.data;
    const { data, error } = await supabase.rpc("pos_save_cash_count", { p_date: d.date, p_opening: d.opening, p_counted: d.counted, p_note: d.note });
    if (error) return { error: error.message };
    revalidatePath("/admin/pos/cash");
    return { difference: Number(data?.difference ?? 0) };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

/** Gives or takes away counter (staff) access for an account. */
export async function setStaff(email: string, on: boolean): Promise<{ error?: string }> {
  try {
    const { supabase } = await requireAdmin();
    const parsed = z.email("Enter a valid email").safeParse(email.trim());
    if (!parsed.success) return { error: parsed.error.issues[0].message };
    const { error } = await supabase.rpc("admin_set_staff", { p_email: parsed.data, p_on: on });
    if (error) return { error: error.message };
    revalidatePath("/admin/pos/staff");
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}
