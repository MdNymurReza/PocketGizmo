import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { StampCard } from "@/components/shop/stamp-card";
import type { StampCardView } from "@/lib/stamps";

export const metadata: Metadata = { title: "My stamp card", robots: { index: false } };

export default async function StampCardPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ new?: string; msg?: string }> }) {
  const { token } = await params;
  const { new: isNew, msg } = await searchParams;
  if (!z.uuid().safeParse(token).success) notFound();
  const supabase = await createClient();
  const { data } = await supabase.rpc("stamp_card", { p_token: token });
  if (!data) notFound();
  return (
    <div className="mx-auto max-w-lg px-4 py-10">
      <StampCard token={token} card={data as unknown as StampCardView} justStamped={isNew === "1"} message={msg} />
    </div>
  );
}
