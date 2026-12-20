import type { Metadata } from "next";
import Link from "next/link";
import { Coins, History, Tag, Users } from "lucide-react";
import { PageTitle } from "@/components/ui";
import { PosTerminal } from "@/components/admin/pos-terminal";
import { StampDesk } from "@/components/admin/stamp-desk";
import { requirePosUser } from "@/lib/supabase/server";
import { smsConfigured } from "@/lib/sms";

export const metadata: Metadata = { title: "POS" };

export default async function PosPage() {
  const { supabase, isAdmin } = await requirePosUser();
  const { data: s } = await supabase
    .from("settings")
    .select("store_name, points_enabled, points_spend_per_point, points_max_pct, pos_walkin_max, stamps_enabled")
    .eq("id", 1)
    .single();
  const link = "inline-flex items-center gap-1.5 text-ink-soft hover:text-ink";
  return (
    <>
      <PageTitle
        action={
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
            {isAdmin && <Link href="/admin/barcodes" className={link}><Tag className="size-4" /> Labels</Link>}
            <Link href="/admin/pos/sales" className={link}><History className="size-4" /> {isAdmin ? "Sales" : "My sales"}</Link>
            <Link href="/admin/pos/cash" className={link}><Coins className="size-4" /> Cash count</Link>
            {isAdmin && <Link href="/admin/pos/staff" className={link}><Users className="size-4" /> Staff</Link>}
          </div>
        }
      >
        Counter sale
      </PageTitle>
      <PosTerminal
        config={{
          smsReady: smsConfigured(),
          storeName: s?.store_name ?? "PocketGizmo",
          pointsEnabled: s?.points_enabled ?? false,
          pointsPer: Number(s?.points_spend_per_point ?? 100),
          pointsMaxPct: Number(s?.points_max_pct ?? 0),
          walkinMax: s?.pos_walkin_max != null ? Number(s.pos_walkin_max) : null,
        }}
      />
      {s?.stamps_enabled && (
        <div className="mt-6">
          <StampDesk compact />
        </div>
      )}
    </>
  );
}
