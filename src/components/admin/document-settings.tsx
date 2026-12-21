"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { Check, ExternalLink } from "lucide-react";
import { toast } from "sonner";
import { saveDocumentSettings } from "@/app/admin/documents/actions";
import { Button, Card, Checkbox, Field, Input, Textarea } from "@/components/ui";
import { InvoiceView } from "@/components/documents/invoice-view";
import { ReceiptView } from "@/components/documents/receipt-view";
import { INVOICE_TEMPLATES, RECEIPT_TEMPLATES, SAMPLE_DOC, type DocSettings } from "@/lib/documents";
import { cn } from "@/lib/utils";

const ACCENTS = ["#7c3aed", "#4f46e5", "#2563eb", "#0891b2", "#0d9488", "#16a34a", "#ea580c", "#e11d48", "#27272a"];
const INVOICE_SAMPLE = { ...SAMPLE_DOC, kind: "order" as const, number: "PG-10245", adjustments: [...SAMPLE_DOC.adjustments, { label: "Delivery", amount: 70 }], total: 970, paid: 970, cash: null };

/** Shrinks a full-size document to the width of its card. */
function Fit({ width, max = 1, children }: { width: number; max?: number; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.3);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setScale(Math.min(max, (el.clientWidth - 24) / width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [width, max]);
  return (
    <div ref={box} className="absolute inset-0">
      <div className="absolute top-3 left-1/2 origin-top shadow-md" style={{ transform: `translateX(-50%) scale(${scale})` }}>
        {children}
      </div>
    </div>
  );
}

export function DocumentSettingsForm({ initial, qr }: { initial: DocSettings; qr: string | null }) {
  const [v, setV] = useState(initial);
  const [pending, start] = useTransition();
  const set = <K extends keyof DocSettings>(k: K, val: DocSettings[K]) => setV((o) => ({ ...o, [k]: val }));

  const save = () =>
    start(async () => {
      const r = await saveDocumentSettings({
        business_address: v.address ?? "",
        business_bin: v.bin ?? "",
        receipt_template: v.receiptTemplate,
        receipt_paper: v.receiptPaper,
        receipt_show_logo: v.receiptShowLogo,
        receipt_show_qr: v.receiptShowQr,
        receipt_footer: v.receiptFooter ?? "",
        invoice_template: v.invoiceTemplate,
        invoice_accent: v.accent,
        invoice_terms: v.terms ?? "",
      });
      if (r.error) toast.error(r.error);
      else toast.success("Saved. New receipts and invoices use these designs.");
    });

  return (
    <div className="grid grid-cols-1 gap-6 pb-24">
      {/* ---------- Receipt ---------- */}
      <Card className="grid gap-5">
        <div>
          <h2 className="font-semibold">Till receipt</h2>
          <p className="text-sm text-ink-soft">Printed on your thermal receipt printer after a counter sale.</p>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {RECEIPT_TEMPLATES.map((t) => {
            const on = v.receiptTemplate === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => set("receiptTemplate", t.key)}
                aria-pressed={on}
                className={cn("group relative rounded-xl border p-3 text-left transition", on ? "border-accent ring-2 ring-accent/30" : "border-line hover:border-ink/30")}
              >
                <div className="relative h-80 overflow-hidden rounded-lg bg-surface-2">
                  <Fit width={v.receiptPaper === 58 ? 181 : 272} max={0.8}>
                    <ReceiptView doc={SAMPLE_DOC} s={v} qr={qr} template={t.key} />
                  </Fit>
                  <div className="absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-surface-2 to-transparent" />
                </div>
                <div className="mt-3 flex items-center justify-between gap-2">
                  <p className="font-semibold">{t.name}</p>
                  {on && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-accent px-2 py-0.5 text-xs font-medium text-white">
                      <Check className="size-3" /> Selected
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-ink-soft">{t.text}</p>
              </button>
            );
          })}
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Paper width">
            <div className="flex gap-2">
              {([80, 58] as const).map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => set("receiptPaper", w)}
                  className={cn("h-11 flex-1 rounded-lg border text-sm font-medium sm:h-10", v.receiptPaper === w ? "border-ink bg-ink text-white" : "border-line hover:border-ink/30")}
                >
                  {w} mm
                </button>
              ))}
            </div>
          </Field>
          <Field label="Bottom message" hint="Shown at the end of every receipt.">
            <Input value={v.receiptFooter ?? ""} maxLength={200} placeholder="Thank you for shopping with us!" onChange={(e) => set("receiptFooter", e.target.value)} />
          </Field>
        </div>
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          <Checkbox label="Print the logo" checked={v.receiptShowLogo} onChange={(e) => set("receiptShowLogo", e.target.checked)} />
          <Checkbox label="Print a QR code to the digital receipt" checked={v.receiptShowQr} onChange={(e) => set("receiptShowQr", e.target.checked)} />
        </div>
        <Link
          href={`/print/sample?kind=receipt&design=${v.receiptTemplate}&paper=${v.receiptPaper}`}
          target="_blank"
          className="inline-flex w-fit items-center gap-1.5 text-sm font-medium text-accent hover:underline"
        >
          Test print the {RECEIPT_TEMPLATES.find((t) => t.key === v.receiptTemplate)?.name} receipt <ExternalLink className="size-3.5" />
        </Link>
      </Card>

      {/* ---------- Invoice ---------- */}
      <Card className="grid gap-5">
        <div>
          <h2 className="font-semibold">A4 invoice</h2>
          <p className="text-sm text-ink-soft">For online orders and counter sales. Print it, save it as PDF or send it to a customer.</p>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {INVOICE_TEMPLATES.map((t) => {
            const on = v.invoiceTemplate === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => set("invoiceTemplate", t.key)}
                aria-pressed={on}
                className={cn("relative rounded-xl border p-3 text-left transition", on ? "border-accent ring-2 ring-accent/30" : "border-line hover:border-ink/30")}
              >
                <div className="relative aspect-[210/310] overflow-hidden rounded-lg bg-surface-2">
                  <Fit width={794}>
                    <InvoiceView doc={INVOICE_SAMPLE} s={v} qr={qr} template={t.key} />
                  </Fit>
                </div>
                <div className="mt-3 flex items-center justify-between gap-2">
                  <p className="font-semibold">{t.name}</p>
                  {on && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-accent px-2 py-0.5 text-xs font-medium text-white">
                      <Check className="size-3" /> Selected
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-ink-soft">{t.text}</p>
              </button>
            );
          })}
        </div>
        <Field label="Brand colour" hint="Used by the Modern and Bold invoices.">
          <div className="flex flex-wrap items-center gap-2">
            {ACCENTS.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={c}
                onClick={() => set("accent", c)}
                className={cn("grid size-9 place-items-center rounded-full ring-offset-2 transition", v.accent.toLowerCase() === c && "ring-2 ring-ink")}
                style={{ background: c }}
              >
                {v.accent.toLowerCase() === c && <Check className="size-4 text-white" />}
              </button>
            ))}
            <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-full border border-line pr-3 pl-1 text-sm">
              <input type="color" value={v.accent} onChange={(e) => set("accent", e.target.value)} className="size-7 cursor-pointer rounded-full border-0 bg-transparent p-0" />
              Custom
            </label>
          </div>
        </Field>
        <Field label="Terms or notes" hint="Optional. Printed at the bottom of every invoice, e.g. your return policy.">
          <Textarea value={v.terms ?? ""} maxLength={600} onChange={(e) => set("terms", e.target.value)} />
        </Field>
        <Link
          href={`/print/sample?kind=invoice&design=${v.invoiceTemplate}&accent=${encodeURIComponent(v.accent)}`}
          target="_blank"
          className="inline-flex w-fit items-center gap-1.5 text-sm font-medium text-accent hover:underline"
        >
          Open the {INVOICE_TEMPLATES.find((t) => t.key === v.invoiceTemplate)?.name} invoice full size <ExternalLink className="size-3.5" />
        </Link>
      </Card>

      {/* ---------- Business details ---------- */}
      <Card className="grid gap-4">
        <div>
          <h2 className="font-semibold">Business details on documents</h2>
          <p className="text-sm text-ink-soft">
            Shop name, phone and email come from{" "}
            <Link href="/admin/settings" className="font-medium text-accent hover:underline">
              Settings
            </Link>
            .
          </p>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Shop address" hint="Optional.">
            <Textarea className="min-h-20" maxLength={300} value={v.address ?? ""} onChange={(e) => set("address", e.target.value)} />
          </Field>
          <Field label="BIN (VAT registration number)" hint="Leave empty if your business isn't VAT registered.">
            <Input value={v.bin ?? ""} maxLength={30} onChange={(e) => set("bin", e.target.value)} />
          </Field>
        </div>
      </Card>

      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-white/95 backdrop-blur lg:left-[240px]">
        <div className="mx-auto flex max-w-6xl items-center justify-end gap-3 px-4 py-3 sm:px-8">
          <p className="mr-auto hidden text-sm text-ink-soft sm:block">
            Receipt: <b className="text-ink">{RECEIPT_TEMPLATES.find((t) => t.key === v.receiptTemplate)?.name}</b> · Invoice:{" "}
            <b className="text-ink">{INVOICE_TEMPLATES.find((t) => t.key === v.invoiceTemplate)?.name}</b>
          </p>
          <Button onClick={save} disabled={pending}>
            {pending ? "Saving…" : "Save designs"}
          </Button>
        </div>
      </div>
    </div>
  );
}
