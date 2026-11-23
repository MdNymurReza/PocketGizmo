import "server-only";
import type { createClient } from "@/lib/supabase/server";

/** Names of the people who rang up these sales (admins can read every profile). */
export async function sellerNames(supabase: Awaited<ReturnType<typeof createClient>>, ids: (string | null)[]) {
  const unique = [...new Set(ids.filter((x): x is string => !!x))];
  if (!unique.length) return new Map<string, string>();
  const { data } = await supabase.from("profiles").select("id, full_name").in("id", unique);
  return new Map((data ?? []).map((p) => [p.id, p.full_name || "Staff"]));
}
