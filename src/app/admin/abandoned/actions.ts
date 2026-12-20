"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/supabase/server";
import { sendSms, smsConfigured } from "@/lib/sms";
import { reminderText } from "@/lib/abandoned";
import type { DraftItem } from "@/lib/database.types";

type Result = { error?: string };
const ids = z.array(z.uuid()).min(1).max(100);
const fail = (e: unknown): Result => ({ error: e instanceof Error ? e.message : String(e) });

export async function markAbandoned(input: string[], what: "contacted" | "dismissed" | "reopen"): Promise<Result> {
  try {
    const { supabase } = await requireAdmin();
    const list = ids.parse(input);
    const now = new Date().toISOString();
    const patch = what === "contacted" ? { contacted_at: now } : what === "dismissed" ? { dismissed_at: now } : { dismissed_at: null, contacted_at: null };
    const { error } = await supabase.from("checkout_drafts").update(patch).in("id", list);
    if (error) return { error: error.message };
    revalidatePath("/admin/abandoned");
    return {};
  } catch (e) {
    return fail(e);
  }
}

/** Texts each shopper once. Returns how many were sent. */
export async function sendAbandonedSms(input: string[]): Promise<Result & { sent?: number; failed?: number }> {
  try {
    const { supabase } = await requireAdmin();
    const list = ids.parse(input);
    if (!smsConfigured()) return { error: "SMS is not set up (BulkSMSBD keys missing)" };
    const [{ data: drafts, error }, { data: st }] = await Promise.all([
      supabase.from("checkout_drafts").select("id, name, phone, items, sms_sent_at").in("id", list),
      supabase.from("settings").select("store_name").eq("id", 1).single(),
    ]);
    if (error) return { error: error.message };
    let sent = 0;
    let failed = 0;
    for (const d of drafts ?? []) {
      if (d.sms_sent_at) continue;
      const message = reminderText(st?.store_name ?? "PocketGizmo", d.name, d.items as unknown as DraftItem[]);
      const res = await sendSms(d.phone, message);
      await supabase.from("sms_log").insert({ phone: d.phone, event: "abandoned", message, ok: res.ok, error: res.error ?? null });
      if (res.ok) {
        sent++;
        await supabase.from("checkout_drafts").update({ sms_sent_at: new Date().toISOString(), contacted_at: new Date().toISOString() }).eq("id", d.id);
      } else failed++;
    }
    revalidatePath("/admin/abandoned");
    return { sent, failed };
  } catch (e) {
    return fail(e);
  }
}
