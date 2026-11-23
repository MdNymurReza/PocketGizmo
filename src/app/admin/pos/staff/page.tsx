import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { requireAdmin } from "@/lib/supabase/server";
import { PageTitle } from "@/components/ui";
import { StaffManager } from "@/components/admin/staff-manager";

export const metadata: Metadata = { title: "Counter staff" };

export default async function StaffPage() {
  const { supabase } = await requireAdmin();
  const { data } = await supabase.rpc("admin_list_staff");
  return (
    <>
      <Link href="/admin/pos" className="mb-4 inline-flex items-center gap-1 text-sm text-ink-soft hover:text-ink">
        <ChevronLeft className="size-4" /> Counter
      </Link>
      <PageTitle>Counter staff</PageTitle>
      <StaffManager staff={data ?? []} />
    </>
  );
}
