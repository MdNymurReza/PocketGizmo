"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { ChevronRight, LogIn, LogOut, Menu, Printer, Search, ShieldCheck, UserPlus, X } from "lucide-react";
import { logout } from "@/app/(shop)/(auth)/actions";
import { buttonStyles, Logo } from "@/components/ui";
import { EASE } from "@/components/motion";
import { ACCOUNT_LINKS } from "./account-nav";
import { cn } from "@/lib/utils";

type MenuUser = { name: string; email: string; isAdmin: boolean; isSupplier?: boolean } | null;

/** Phone menu: a full-height drawer with search, the shop pages and the customer's account. */
export function MobileNav({ links, user }: { links: { href: string; label: string }[]; user: MenuUser }) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const path = usePathname();
  useEffect(() => setMounted(true), []);
  useEffect(() => setOpen(false), [path]);

  // Keep the page behind still and let Escape close the menu.
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const row = (active: boolean) =>
    cn(
      "flex items-center justify-between rounded-lg px-3 py-3 text-[15px] font-medium transition-colors",
      active ? "bg-surface-2 text-ink" : "text-ink hover:bg-surface",
    );
  const isActive = (href: string) => (href === "/account" ? path === href : path.startsWith(href));

  const drawer = (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[60] md:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <motion.button
            type="button"
            aria-label="Close menu"
            className="absolute inset-0 bg-ink/40 backdrop-blur-[2px]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setOpen(false)}
          />
          <motion.nav
            aria-label="Main"
            initial={{ x: "-100%" }}
            animate={{ x: 0 }}
            exit={{ x: "-100%" }}
            transition={{ duration: 0.28, ease: EASE }}
            className="absolute inset-y-0 left-0 flex w-[86%] max-w-sm flex-col bg-white shadow-2xl"
          >
            <div className="flex h-16 shrink-0 items-center justify-between border-b border-line px-4">
              <Link href="/" aria-label="PocketGizmo home" onClick={() => setOpen(false)}>
                <Logo className="h-10" />
              </Link>
              <button type="button" className={buttonStyles({ variant: "ghost", size: "icon" })} onClick={() => setOpen(false)} aria-label="Close menu">
                <X className="size-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto overscroll-contain px-3 py-4">
              <form action="/shop" className="relative mb-4 px-1" role="search">
                <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-ink-soft" />
                <input
                  type="search"
                  name="q"
                  placeholder="Search products"
                  aria-label="Search products"
                  enterKeyHint="search"
                  className="h-11 w-full rounded-lg border border-line bg-surface pr-3 pl-10 text-base outline-none focus:border-ink/30 focus:bg-white"
                />
              </form>

              <ul>
                {links.map((l) => (
                  <li key={l.href}>
                    <Link href={l.href} className={row(isActive(l.href))}>
                      {l.label}
                      <ChevronRight className="size-4 text-ink-soft" />
                    </Link>
                  </li>
                ))}
              </ul>

              <div className="mt-4 border-t border-line pt-4">
                {user ? (
                  <>
                    <div className="mb-2 px-3">
                      <p className="truncate text-sm font-semibold">{user.name || "My account"}</p>
                      <p className="truncate text-xs text-ink-soft">{user.email}</p>
                    </div>
                    <ul>
                      {ACCOUNT_LINKS.map(({ href, label, icon: Icon }) => (
                        <li key={href}>
                          <Link href={href} className={cn(row(isActive(href)), "justify-start gap-3 py-2.5 text-sm")}>
                            <Icon className="size-4 text-ink-soft" strokeWidth={1.75} /> {label}
                          </Link>
                        </li>
                      ))}
                      {user.isSupplier && (
                        <li>
                          <Link href="/supplier" className={cn(row(false), "justify-start gap-3 py-2.5 text-sm")}>
                            <Printer className="size-4 text-ink-soft" strokeWidth={1.75} /> Print jobs
                          </Link>
                        </li>
                      )}
                      {user.isAdmin && (
                        <li>
                          <Link href="/admin" className={cn(row(false), "justify-start gap-3 py-2.5 text-sm")}>
                            <ShieldCheck className="size-4 text-ink-soft" strokeWidth={1.75} /> Store admin
                          </Link>
                        </li>
                      )}
                    </ul>
                  </>
                ) : (
                  <div className="grid grid-cols-2 gap-2 px-1">
                    <Link href="/login" className={buttonStyles({ variant: "secondary", className: "w-full" })}>
                      <LogIn className="size-4" /> Log in
                    </Link>
                    <Link href="/signup" className={buttonStyles({ className: "w-full" })}>
                      <UserPlus className="size-4" /> Sign up
                    </Link>
                  </div>
                )}
              </div>
            </div>

            {user && (
              <form action={logout} className="shrink-0 border-t border-line p-3">
                <button type="submit" className={cn(row(false), "w-full justify-start gap-3 text-sm text-ink-soft")}>
                  <LogOut className="size-4" strokeWidth={1.75} /> Log out
                </button>
              </form>
            )}
          </motion.nav>
        </div>
      )}
    </AnimatePresence>
  );

  return (
    <div className="-ml-2 md:hidden">
      <button
        type="button"
        className={buttonStyles({ variant: "ghost", size: "icon" })}
        onClick={() => setOpen(true)}
        aria-label="Open menu"
        aria-expanded={open}
      >
        <Menu className="size-5" />
      </button>
      {mounted && createPortal(drawer, document.body)}
    </div>
  );
}
