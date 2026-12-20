"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin, requirePosUser } from "@/lib/supabase/server";
import type { StampResult } from "@/lib/stamps";

type Result = { error?: string };
const fail = (e: unknown): Result => ({ error: e instanceof Error ? e.message : String(e) });
const done = () => {
  revalidatePath("/admin/stamps");
};

export async function saveStampSettings(input: { enabled: boolean; needed: number }): Promise<Result> {
  try {
    const { supabase } = await requireAdmin();
    const p = z.object({ enabled: z.boolean(), needed: z.number().int().min(1, "At least 1 stamp").max(50, "At most 50 stamps") }).safeParse(input);
    if (!p.success) return { error: p.error.issues[0].message };
    if (p.data.enabled) {
      const { count } = await supabase.from("stamp_rewards").select("id", { count: "exact", head: true }).eq("active", true).gt("weight", 0);
      if (!count) return { error: "Add at least one reward before turning stamp cards on" };
    }
    const { error } = await supabase.from("settings").update({ stamps_enabled: p.data.enabled, stamps_needed: p.data.needed }).eq("id", 1);
    if (error) return { error: error.message };
    done();
    return {};
  } catch (e) {
    return fail(e);
  }
}

const rewardSchema = z
  .object({
    id: z.uuid().optional(),
    label: z.string().trim().min(1, "Name the reward").max(60),
    kind: z.enum(["gift", "percent", "fixed", "none"]),
    value: z.number().min(0).max(1_000_000),
    weight: z.number().int().min(0).max(1000),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable(),
    active: z.boolean(),
  })
  .superRefine((v, ctx) => {
    if (v.kind === "percent" && (v.value <= 0 || v.value > 100)) ctx.addIssue({ code: "custom", path: ["value"], message: "Percent must be between 1 and 100" });
    if (v.kind === "fixed" && v.value <= 0) ctx.addIssue({ code: "custom", path: ["value"], message: "Enter the taka amount" });
  });

export async function saveReward(input: z.input<typeof rewardSchema>): Promise<Result> {
  try {
    const { supabase } = await requireAdmin();
    const p = rewardSchema.safeParse(input);
    if (!p.success) return { error: p.error.issues[0].message };
    const { id, ...row } = p.data;
    const value = row.kind === "gift" || row.kind === "none" ? 0 : row.value;
    const { error } = id
      ? await supabase.from("stamp_rewards").update({ ...row, value }).eq("id", id)
      : await supabase.from("stamp_rewards").insert({ ...row, value });
    if (error) return { error: error.message };
    done();
    return {};
  } catch (e) {
    return fail(e);
  }
}

export async function deleteReward(id: string): Promise<Result> {
  try {
    const { supabase } = await requireAdmin();
    if (!z.uuid().safeParse(id).success) return { error: "Invalid reward" };
    const { error } = await supabase.from("stamp_rewards").delete().eq("id", id);
    if (error) return { error: error.message };
    done();
    return {};
  } catch (e) {
    return fail(e);
  }
}

export async function createBatch(input: { label: string; count: number; productId: string | null }): Promise<Result & { id?: string }> {
  try {
    const { supabase } = await requireAdmin();
    const p = z
      .object({ label: z.string().trim().max(80), count: z.number().int().min(1, "At least 1 code").max(1000, "At most 1000 codes at a time"), productId: z.uuid().nullable() })
      .safeParse(input);
    if (!p.success) return { error: p.error.issues[0].message };
    const { data, error } = await supabase.rpc("admin_stamp_batch", { p_label: p.data.label, p_count: p.data.count, p_product: p.data.productId });
    if (error) return { error: error.message };
    done();
    return { id: data };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteBatch(id: string): Promise<Result> {
  try {
    const { supabase } = await requireAdmin();
    if (!z.uuid().safeParse(id).success) return { error: "Invalid batch" };
    const { count } = await supabase.from("stamp_codes").select("id", { count: "exact", head: true }).eq("batch_id", id).not("used_at", "is", null);
    if (count) return { error: "Some codes in this batch were already used, so it can't be deleted" };
    const { error } = await supabase.from("stamp_batches").delete().eq("id", id);
    if (error) return { error: error.message };
    done();
    return {};
  } catch (e) {
    return fail(e);
  }
}

// ---------------------------------------------------------------- counter / stall (admin + staff)

export async function giveStamp(input: { phone: string; name: string; code: string; note: string }): Promise<StampResult & { message?: string }> {
  try {
    const { supabase } = await requirePosUser();
    const { data, error } = await supabase.rpc("stamp_give", {
      p_phone: input.phone.slice(0, 20),
      p_name: input.name.slice(0, 60),
      p_code: input.code.slice(0, 200),
      p_note: input.note.slice(0, 200),
    });
    if (error) return { ok: false, message: error.message };
    done();
    return data as unknown as StampResult;
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) };
  }
}

export type VerifyResult =
  | { type: "qr"; code: string; used: boolean; used_at: string | null; used_via: string | null; phone: string | null; batch: string | null; created_at: string; card: { stamps: number; needed: number; status: string; name: string | null } | null }
  | { type: "claim"; code: string; status: string; reward: string; kind: string; value: number; phone: string; name: string | null; won_at: string; claimed_at: string | null }
  | { type: "none"; code: string };

export async function verifyStampCode(code: string): Promise<{ result?: VerifyResult; error?: string }> {
  try {
    const { supabase } = await requirePosUser();
    if (!code.trim()) return { error: "Enter or scan a code" };
    const { data, error } = await supabase.rpc("stamp_verify", { p_code: code.slice(0, 300) });
    if (error) return { error: error.message };
    return { result: data as unknown as VerifyResult };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

export async function markRewardClaimed(claimCode: string): Promise<Result> {
  try {
    const { supabase } = await requirePosUser();
    const { error } = await supabase.rpc("stamp_mark_claimed", { p_claim_code: claimCode.slice(0, 40) });
    if (error) return { error: error.message };
    done();
    return {};
  } catch (e) {
    return fail(e);
  }
}
