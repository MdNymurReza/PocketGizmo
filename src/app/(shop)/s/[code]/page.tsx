import type { Metadata } from "next";
import Link from "next/link";
import { Stamp } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { getStoreSettings } from "@/lib/store-settings";
import { StampCollect } from "@/components/shop/stamp-collect";

export const metadata: Metadata = { title: "Collect your stamp", robots: { index: false } };

export default async function ScanPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const supabase = await createClient();
  const [{ data: status }, { data: s }, store] = await Promise.all([
    supabase.rpc("stamp_code_status", { p_code: code }),
    supabase.from("settings").select("stamps_needed").eq("id", 1).single(),
    getStoreSettings(),
  ]);

  return (
    <div className="mx-auto max-w-md px-4 py-12">
      <div className="text-center">
        <span className="mx-auto grid size-14 place-items-center rounded-full bg-accent/10 text-accent">
          <Stamp className="size-7" />
        </span>
        <h1 className="mt-4 text-2xl font-semibold tracking-tight">Thanks for buying from {store.storeName}!</h1>
        <p className="mt-2 text-ink-soft">
          Every sticker is one stamp. Collect {s?.stamps_needed ?? 5} stamps and spin the wheel for a reward.
        </p>
      </div>

      <div className="mt-8">
        {status === "unused" ? (
          <StampCollect code={code} />
        ) : (
          <div className="rounded-xl border border-line bg-white p-6 text-center">
            <p className="font-medium">
              {status === "used"
                ? "This sticker has already been used."
                : status === "disabled"
                  ? "Stamp cards are paused right now."
                  : "This QR code isn't valid."}
            </p>
            {status === "used" && <StampCollect code={code} usedMode />}
            <Link href="/stamps" className="mt-4 inline-block text-sm text-accent hover:underline">
              Open my stamp card
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
