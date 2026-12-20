import type { Metadata } from "next";
import { StampCardFinder } from "@/components/shop/stamp-card";

export const metadata: Metadata = { title: "My stamp card", robots: { index: false } };

export default function StampsPage() {
  return (
    <div className="mx-auto max-w-md px-4 py-12 text-center">
      <StampCardFinder />
    </div>
  );
}
