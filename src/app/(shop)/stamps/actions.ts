"use server";

import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import type { SpinResult, StampResult } from "@/lib/stamps";

/** A customer scanned a sticker and typed their number. */
export async function collectStamp(code: string, phone: string, name: string): Promise<StampResult> {
  const c = z.string().trim().min(4).max(40).safeParse(code);
  if (!c.success) return { ok: false, error: "invalid" };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("stamp_collect", { p_code: c.data, p_phone: phone.slice(0, 20), p_name: name.slice(0, 60) });
  if (error) return { ok: false, error: "invalid" };
  return data as unknown as StampResult;
}

/** Spins the wheel for a full card. The server picks the reward. */
export async function spinCard(token: string): Promise<{ result?: SpinResult; error?: string }> {
  if (!z.uuid().safeParse(token).success) return { error: "Card not found" };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("stamp_spin", { p_token: token });
  if (error) return { error: /stamps first|not set up|not found/i.test(error.message) ? error.message : "Couldn't spin, please try again" };
  return { result: data as unknown as SpinResult };
}
