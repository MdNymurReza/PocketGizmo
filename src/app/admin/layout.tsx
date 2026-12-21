import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { ArrowUpRight, LogOut } from "lucide-react";
import { getSessionProfile, staffMayOpen } from "@/lib/supabase/server";
import { logout } from "@/app/(shop)/(auth)/actions";
import { Logo } from "@/components/ui";
import { AdminNav } from "@/components/admin/admin-nav";
import { AdminMobileBar } from "@/components/admin/admin-mobile-bar";

export const metadata: Metadata = { title: { default: "Admin", template: "%s · Admin · PocketGizmo" }, robots: { index: false } };

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const { supabase, user, profile } = await getSessionProfile();
  if (!user) redirect("/login?next=/admin");
  const staff = profile?.role === "staff";
  if (profile?.role !== "admin" && !staff) redirect("/account");
  if (staff) {
    // Counter staff only get the POS pages.
    const path = (await headers()).get("x-pathname") ?? "";
    if (!staffMayOpen(path)) redirect("/admin/pos");
  }

  // Counts for the sidebar badges: things that are waiting on the admin.
  const [pendingOrders, newRequests, pendingReviews, printedJobs] = staff ? [{ count: 0 }, { count: 0 }, { count: 0 }, { count: 0 }] : await Promise.all([
    supabase.from("orders").select("id", { count: "exact", head: true }).eq("status", "pending"),
    supabase.from("custom_requests").select("id", { count: "exact", head: true }).eq("status", "new"),
    supabase.from("reviews").select("id", { count: "exact", head: true }).eq("status", "pending"),
    supabase.from("print_jobs").select("id", { count: "exact", head: true }).eq("status", "printed"),
  ]);
  const badges = {
    "/admin/orders": pendingOrders.count ?? 0,
    "/admin/custom-requests": newRequests.count ?? 0,
    "/admin/reviews": pendingReviews.count ?? 0,
    "/admin/supplier": printedJobs.count ?? 0,
  };

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[240px_1fr] print:block">
      <AdminMobileBar badges={badges} staff={staff} who={profile?.full_name || user.email || ""} />
      <aside className="hidden border-line bg-white print:hidden lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col lg:border-r">
        <div className="flex items-center justify-between gap-2 p-4">
          <Link href={staff ? "/admin/pos" : "/admin"} aria-label="Admin home" className="flex items-center gap-2">
            <Logo priority className="h-11" />
            <span className="rounded bg-surface-2 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-ink-soft uppercase">{staff ? "Counter" : "Admin"}</span>
          </Link>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <AdminNav badges={badges} staff={staff} />
        </div>
        <div className="shrink-0 border-t border-line p-4">
          <Link href="/" className="inline-flex items-center gap-1.5 text-sm text-ink-soft hover:text-ink">
            View store <ArrowUpRight className="size-3.5" />
          </Link>
          <div className="mt-4 flex items-center justify-between gap-2">
            <p className="min-w-0 truncate text-xs text-ink-soft" title={user.email ?? undefined}>
              {profile?.full_name || user.email}
            </p>
            <form action={logout}>
              <button type="submit" className="grid size-8 place-items-center rounded-md text-ink-soft hover:bg-surface hover:text-ink" aria-label="Sign out" title="Sign out">
                <LogOut className="size-4" />
              </button>
            </form>
          </div>
        </div>
      </aside>
      <main className="min-w-0 bg-surface px-4 py-6 sm:px-8 lg:py-8 print:bg-white print:p-0">{children}</main>
    </div>
  );
}
