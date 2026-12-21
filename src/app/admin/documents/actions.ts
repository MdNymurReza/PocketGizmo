"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/supabase/server";

const opt = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Keep it under ${max} characters`)
    .transform((v) => v || null);

const schema = z.object({
  business_address: opt(300),
  business_bin: opt(30),
  receipt_template: z.enum(["classic", "modern", "compact"]),
  receipt_paper: z.union([z.literal(58), z.literal(80)]),
  receipt_show_logo: z.boolean(),
  receipt_show_qr: z.boolean(),
  receipt_footer: opt(200),
  invoice_template: z.enum(["classic", "modern", "bold", "minimal"]),
  invoice_accent: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Pick a colour"),
  invoice_terms: opt(600),
});

export type DocumentSettingsInput = z.input<typeof schema>;

export async function saveDocumentSettings(input: DocumentSettingsInput): Promise<{ error?: string }> {
  try {
    const { supabase } = await requireAdmin();
    const p = schema.safeParse(input);
    if (!p.success) return { error: p.error.issues[0].message };
    const { error } = await supabase.from("settings").update(p.data).eq("id", 1);
    if (error) return { error: error.message };
    revalidatePath("/admin/documents");
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}
