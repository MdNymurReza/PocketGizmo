"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "motion/react";
import { BadgePercent, BarChart3, ShoppingCart, TrendingUp, Receipt, Stamp, Type, Barcode, Boxes, Coins, History, ScanLine, CalendarHeart, FileText, Package, Palette, PenTool, Printer, ReceiptText, Settings, Star, Store, Tags, TicketPercent } from "lucide-react";
import { cn } from "@/lib/utils";

const GROUPS = [
  { label: null, links: [
      { href: "/admin", label: "Dashboard", icon: BarChart3, exact: true },
      { href: "/admin/reports", label: "Monthly report", icon: FileText },
    ] },
  {
    label: "Sales",
    links: [
      { href: "/admin/orders", label: "Orders", icon: ReceiptText },
      { href: "/admin/abandoned", label: "Abandoned carts", icon: ShoppingCart },
      { href: "/admin/pos", label: "POS / Counter", icon: ScanLine },
      { href: "/admin/stall", label: "Stall orders", icon: Store },
      { href: "/admin/custom-requests", label: "Custom requests", icon: PenTool },
      { href: "/admin/supplier", label: "Supplier", icon: Printer },
      { href: "/admin/reviews", label: "Reviews", icon: Star },
    ],
  },
  {
    label: "Catalog",
    links: [
      { href: "/admin/products", label: "Products", icon: Package },
      { href: "/admin/categories", label: "Categories", icon: Tags },
      { href: "/admin/inventory", label: "Inventory", icon: Boxes, exact: true },
      { href: "/admin/inventory/restock", label: "Restock forecast", icon: TrendingUp },
      { href: "/admin/barcodes", label: "Barcode labels", icon: Barcode },
      { href: "/admin/filaments", label: "Filaments", icon: Palette },
    ],
  },
  {
    label: "Store",
    links: [
      { href: "/admin/coupons", label: "Coupons", icon: TicketPercent },
      { href: "/admin/deals", label: "Deals", icon: BadgePercent },
      { href: "/admin/collections", label: "Collections", icon: CalendarHeart },
      { href: "/admin/name-keychain", label: "Name keychains", icon: Type },
      { href: "/admin/stamps", label: "Stamp cards", icon: Stamp },
      { href: "/admin/documents", label: "Receipts & invoices", icon: Receipt },
      { href: "/admin/settings", label: "Settings", icon: Settings },
    ],
  },
] as const;

/** What counter staff see: selling, their own sales and the cash count. */
const STAFF_GROUPS = [
  {
    label: "Counter",
    links: [
      { href: "/admin/pos", label: "New sale", icon: ScanLine, exact: true },
      { href: "/admin/pos/sales", label: "My sales", icon: History },
      { href: "/admin/pos/cash", label: "Cash count", icon: Coins },
    ],
  },
] as const;

/** Admin menu, grouped by job. A sidebar on desktop, a scrollable row on mobile. */
export function AdminNav({ badges = {}, staff = false, vertical = false }: { badges?: Record<string, number>; staff?: boolean; vertical?: boolean }) {
  const path = usePathname();
  const groups: readonly { label: string | null; links: readonly { href: string; label: string; icon: typeof ScanLine; exact?: boolean }[] }[] = staff ? STAFF_GROUPS : GROUPS;
  return (
    <nav aria-label="Admin" className={cn("flex px-3 pb-3", vertical ? "flex-col" : "gap-1 overflow-x-auto lg:flex-col lg:gap-0 lg:overflow-visible")}>
      {groups.map((group, gi) => (
        <div key={gi} className={cn("flex shrink-0", vertical ? "flex-col gap-0.5" : "gap-1 lg:flex-col lg:gap-0.5")} role="group" aria-label={group.label ?? undefined}>
          {group.label && (
            <p className={cn("px-3 pt-5 pb-1.5 text-[11px] font-semibold tracking-wider text-ink-soft/80 uppercase", !vertical && "hidden lg:block")}>{group.label}</p>
          )}
          {group.links.map(({ href, label, icon: Icon, ...rest }) => {
            const active = rest.exact ? path === href : path.startsWith(href);
            const badge = badges[href] ?? 0;
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative flex shrink-0 items-center gap-2.5 rounded-md px-3 text-sm font-medium transition-colors",
                  vertical ? "py-2.5" : "py-2",
                  active ? "text-ink" : "text-ink-soft hover:bg-surface hover:text-ink",
                )}
              >
                {active && (
                  <motion.span
                    layoutId={vertical ? "admin-nav-active-m" : "admin-nav-active"}
                    className="absolute inset-0 rounded-md bg-surface-2"
                    transition={{ type: "spring", stiffness: 500, damping: 40 }}
                  />
                )}
                <Icon className="relative size-4" strokeWidth={1.75} />
                <span className="relative">{label}</span>
                {badge > 0 && (
                  <span
                    className="relative ml-auto grid h-5 min-w-5 place-items-center rounded-full bg-accent px-1.5 text-[11px] font-semibold text-white tabular-nums"
                    aria-label={`${badge} waiting`}
                  >
                    {badge}
                  </span>
                )}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}
