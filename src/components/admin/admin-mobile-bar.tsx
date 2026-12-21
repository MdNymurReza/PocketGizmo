"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { ArrowUpRight, LogOut, Menu, X } from "lucide-react";
import { logout } from "@/app/(shop)/(auth)/actions";
import { buttonStyles, Logo } from "@/components/ui";
import { EASE } from "@/components/motion";
import { AdminNav } from "./admin-nav";

/** Admin on phones and tablets: a slim top bar and a slide-out menu with every admin page. */
export function AdminMobileBar({ badges, staff, who }: { badges: Record<string, number>; staff: boolean; who: string }) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const path = usePathname();
  useEffect(() => setMounted(true), []);
  useEffect(() => setOpen(false), [path]);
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

  const waiting = Object.values(badges).reduce((a, b) => a + b, 0);

  const drawer = (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[60] lg:hidden" role="dialog" aria-modal="true" aria-label="Admin menu">
          <motion.button
            type="button"
            aria-label="Close menu"
            className="absolute inset-0 bg-ink/40 backdrop-blur-[2px]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setOpen(false)}
          />
          <motion.div
            initial={{ x: "-100%" }}
            animate={{ x: 0 }}
            exit={{ x: "-100%" }}
            transition={{ duration: 0.28, ease: EASE }}
            className="absolute inset-y-0 left-0 flex w-[82%] max-w-xs flex-col bg-white shadow-2xl"
          >
            <div className="flex h-14 shrink-0 items-center justify-between border-b border-line px-3">
              <span className="flex items-center gap-2 pl-1">
                <Logo className="h-9" />
                <span className="rounded bg-surface-2 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-ink-soft uppercase">{staff ? "Counter" : "Admin"}</span>
              </span>
              <button type="button" className={buttonStyles({ variant: "ghost", size: "icon" })} onClick={() => setOpen(false)} aria-label="Close menu">
                <X className="size-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto overscroll-contain pt-1">
              <AdminNav badges={badges} staff={staff} vertical />
            </div>
            <div className="shrink-0 border-t border-line p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
              <Link href="/" className="flex items-center gap-1.5 rounded-md px-3 py-2 text-sm text-ink-soft hover:bg-surface hover:text-ink">
                View store <ArrowUpRight className="size-3.5" />
              </Link>
              <div className="mt-1 flex items-center justify-between gap-2 px-3">
                <p className="min-w-0 truncate text-xs text-ink-soft">{who}</p>
                <form action={logout}>
                  <button type="submit" className="flex items-center gap-1.5 rounded-md px-2 py-2 text-sm text-ink-soft hover:bg-surface hover:text-ink">
                    <LogOut className="size-4" /> Sign out
                  </button>
                </form>
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );

  return (
    <header className="sticky top-0 z-40 flex h-14 items-center gap-2 border-b border-line bg-white/95 px-2 backdrop-blur-md print:hidden lg:hidden">
      <button type="button" onClick={() => setOpen(true)} className={buttonStyles({ variant: "ghost", size: "icon", className: "relative" })} aria-label="Open admin menu" aria-expanded={open}>
        <Menu className="size-5" />
        {waiting > 0 && <span className="absolute top-2 right-2 size-2 rounded-full bg-accent ring-2 ring-white" aria-label={`${waiting} things waiting`} />}
      </button>
      <Link href={staff ? "/admin/pos" : "/admin"} aria-label="Admin home" className="flex items-center gap-2">
        <Logo priority className="h-9" />
        <span className="rounded bg-surface-2 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-ink-soft uppercase">{staff ? "Counter" : "Admin"}</span>
      </Link>
      <Link href="/" className="ml-auto inline-flex items-center gap-1 rounded-md px-2 py-2 text-sm text-ink-soft hover:text-ink">
        Store <ArrowUpRight className="size-3.5" />
      </Link>
      {mounted && createPortal(drawer, document.body)}
    </header>
  );
}
