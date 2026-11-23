import type { Metadata } from "next";
import Link from "next/link";
import { History, Tag } from "lucide-react";
import { PageTitle } from "@/components/ui";
import { PosTerminal } from "@/components/admin/pos-terminal";
import { smsConfigured } from "@/lib/sms";

export const metadata: Metadata = { title: "POS" };

export default function PosPage() {
  return (
    <>
      <PageTitle
        action={
          <div className="flex gap-3 text-sm">
            <Link href="/admin/barcodes" className="inline-flex items-center gap-1.5 text-ink-soft hover:text-ink"><Tag className="size-4" /> Labels</Link>
            <Link href="/admin/pos/sales" className="inline-flex items-center gap-1.5 text-ink-soft hover:text-ink"><History className="size-4" /> Sales</Link>
          </div>
        }
      >
        Counter sale
      </PageTitle>
      <PosTerminal smsReady={smsConfigured()} />
    </>
  );
}
