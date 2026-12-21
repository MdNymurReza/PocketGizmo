"use client";

import { useEffect } from "react";
import Link from "next/link";
import { ArrowLeft, Download, Palette, Printer } from "lucide-react";

/**
 * The bar above a receipt or invoice. It is hidden when printing.
 * For a roll receipt it also sets the printed page to the receipt's exact length, so the printer doesn't feed blank paper.
 */
export function PrintToolbar({
  kind,
  paperMm,
  back,
  pdf,
  design,
  alt,
  autoPrint,
}: {
  kind: "receipt" | "invoice";
  paperMm?: number;
  back?: string | null;
  pdf?: string | null;
  design?: boolean;
  alt?: { href: string; label: string } | null;
  autoPrint?: boolean;
}) {
  useEffect(() => {
    let style: HTMLStyleElement | null = null;
    const size = () => {
      const el = document.getElementById("doc");
      if (!el) return;
      if (!style) {
        style = document.createElement("style");
        document.head.appendChild(style);
      }
      if (kind === "receipt") {
        const mm = Math.ceil((el.getBoundingClientRect().height * 25.4) / 96) + 4;
        style.textContent = `@page { size: ${paperMm ?? 80}mm ${mm}mm; margin: 0 }`;
      } else {
        style.textContent = `@page { size: A4; margin: 0 }`;
      }
    };
    size();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ready = Promise.all([document.fonts?.ready, ...[...document.images].map((i) => (i.complete ? null : new Promise((r) => (i.onload = i.onerror = r))))]);
    ready.then(() => {
      size();
      if (autoPrint) timer = setTimeout(() => window.print(), 250);
    });
    window.addEventListener("beforeprint", size);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("beforeprint", size);
      style?.remove();
    };
  }, [kind, paperMm, autoPrint]);

  const btn = "inline-flex h-10 items-center gap-2 rounded-lg px-3.5 text-sm font-medium ring-1 ring-line bg-white hover:ring-ink/30";
  return (
    <div className="sticky top-0 z-10 border-b border-line bg-white/90 backdrop-blur print:hidden">
      <div className="mx-auto flex max-w-4xl flex-wrap items-center gap-2 px-4 py-2.5">
        {back && (
          <Link href={back} className={btn}>
            <ArrowLeft className="size-4" /> Back
          </Link>
        )}
        <button type="button" onClick={() => window.print()} className="inline-flex h-10 items-center gap-2 rounded-lg bg-ink px-4 text-sm font-medium text-white hover:bg-ink/85">
          <Printer className="size-4" /> Print {kind}
        </button>
        {alt && (
          <Link href={alt.href} className={btn}>
            {alt.label}
          </Link>
        )}
        {pdf && (
          <a href={pdf} className={btn}>
            <Download className="size-4" /> PDF
          </a>
        )}
        {design && (
          <Link href="/admin/documents" className={`${btn} ml-auto`}>
            <Palette className="size-4" /> Change design
          </Link>
        )}
      </div>
      {kind === "receipt" && (
        <p className="mx-auto max-w-4xl px-4 pb-2 text-xs text-ink-soft">
          In the print window pick your receipt printer, set margins to None and turn off headers and footers.
        </p>
      )}
    </div>
  );
}
