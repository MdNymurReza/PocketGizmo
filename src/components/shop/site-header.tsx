import Link from "next/link";
import { Search } from "lucide-react";
import { getSessionProfile } from "@/lib/supabase/server";
import { AccountMenu } from "./account-menu";
import { Logo, buttonStyles } from "@/components/ui";
import { CartButton } from "./cart-button";
import { MobileNav } from "./mobile-nav";
import { HeaderShell } from "./header-shell";
import { NavLink } from "./nav-link";

const NAV = [
  { href: "/shop", label: "Shop" },
  { href: "/name-keychain", label: "Name Keychain" },
  { href: "/custom-order", label: "Custom Print" },
  { href: "/track", label: "Track Order" },
];

const MOBILE_NAV = [{ href: "/", label: "Home" }, ...NAV, { href: "/stamps", label: "My stamp card" }];

export async function SiteHeader() {
  const { supabase, user, profile } = await getSessionProfile();
  const { data: settings } = await supabase.from("settings").select("free_shipping_over").eq("id", 1).single();
  const freeOver = settings?.free_shipping_over != null ? Number(settings.free_shipping_over) : null;
  const menuUser = user
    ? { name: profile?.full_name ?? "", email: user.email ?? "", isAdmin: profile?.role === "admin", isSupplier: profile?.role === "supplier" }
    : null;

  return (
    <>
      <div className="bg-ink text-white">
        <p className="mx-auto max-w-7xl px-4 py-2 text-center text-xs font-medium tracking-wide sm:px-6">
          {freeOver != null ? (
            <>
              Free delivery <span className="hidden sm:inline">on orders </span>over ৳{freeOver.toLocaleString("en-IN")} · Cash on delivery<span className="hidden sm:inline"> available</span>
            </>
          ) : (
            <>
              Cash on delivery<span className="hidden sm:inline"> across Bangladesh</span> · bKash · Nagad · Rocket
            </>
          )}
        </p>
      </div>
      <HeaderShell>
        <div className="mx-auto flex h-16 max-w-7xl items-center gap-2 px-4 transition-[height] duration-300 group-data-[scrolled]/header:h-14 sm:px-6">
          <MobileNav links={MOBILE_NAV} user={menuUser} />
          <Link href="/" aria-label="PocketGizmo home" className="mr-4 shrink-0 sm:mr-6">
            <Logo priority className="h-12 transition-[height] duration-300 group-data-[scrolled]/header:h-10" />
          </Link>
          <nav className="hidden items-center gap-1 md:flex">
            {NAV.map((n) => (
              <NavLink key={n.href} href={n.href}>{n.label}</NavLink>
            ))}
          </nav>
          <form action="/shop" role="search" className="relative ml-auto hidden w-full max-w-64 lg:block">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-soft" />
            <input
              type="search"
              name="q"
              placeholder="Search products"
              aria-label="Search products"
              className="h-10 w-full rounded-full border border-line bg-surface pr-4 pl-9 text-sm outline-none transition-colors focus:border-ink/30 focus:bg-white"
            />
          </form>
          <div className="ml-auto flex items-center gap-1 lg:ml-3">
            {profile?.role === "admin" && (
              <Link href="/admin" className={buttonStyles({ variant: "secondary", size: "sm", className: "mr-2 hidden sm:inline-flex" })}>
                Admin
              </Link>
            )}
            {profile?.role === "supplier" && (
              <Link href="/supplier" className={buttonStyles({ variant: "secondary", size: "sm", className: "mr-2 hidden sm:inline-flex" })}>
                Print jobs
              </Link>
            )}
            <Link href="/shop" className={buttonStyles({ variant: "ghost", size: "icon", className: "lg:hidden" })} aria-label="Search products">
              <Search className="size-5" strokeWidth={1.75} />
            </Link>
            <AccountMenu user={menuUser} />
            <CartButton />
          </div>
        </div>
      </HeaderShell>
    </>
  );
}
