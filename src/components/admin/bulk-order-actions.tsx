"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Loader2, Printer, Truck, XCircle } from "lucide-react";
import { toast } from "sonner";
import { bookCarrybeeBulk, type BulkBookResult } from "@/app/admin/orders/actions";
import { Button, Card, Input } from "@/components/ui";

/** The id of the (empty) form the order checkboxes belong to, so the table can stay a server component. */
export const BULK_FORM = "bulk-orders";

const boxes = () => Array.from(document.querySelectorAll<HTMLInputElement>(`input[name="ids"][form="${BULK_FORM}"]`));

/** Select several orders, then book them all with Carrybee or print their packing labels. */
export function BulkOrderActions() {
  const router = useRouter();
  const [selected, setSelected] = useState<string[]>([]);
  const [total, setTotal] = useState(0);
  const [weight, setWeight] = useState("500");
  const [results, setResults] = useState<BulkBookResult[] | null>(null);
  const [pending, start] = useTransition();

  // Follow the checkboxes in the table (they are plain inputs rendered on the server).
  useEffect(() => {
    const sync = () => {
      const all = boxes();
      setTotal(all.length);
      setSelected(all.filter((b) => b.checked).map((b) => b.value));
    };
    sync();
    document.addEventListener("change", sync);
    return () => document.removeEventListener("change", sync);
  }, []);

  const toggleAll = (on: boolean) => {
    boxes().forEach((b) => (b.checked = on));
    setSelected(on ? boxes().map((b) => b.value) : []);
  };

  const book = () => {
    const w = Number(weight);
    if (!Number.isInteger(w) || w < 1) return void toast.error("Enter the parcel weight in grams");
    start(async () => {
      const res = await bookCarrybeeBulk(selected, w);
      if (res.error) return void toast.error(res.error);
      const r = res.results ?? [];
      setResults(r);
      const ok = r.filter((x) => x.ok).length;
      if (ok) toast.success(`${ok} parcel(s) booked with Carrybee`);
      if (ok < r.length) toast.warning(`${r.length - ok} order(s) need a look`);
      toggleAll(false);
      router.refresh();
    });
  };

  const labels = () => window.open(`/admin/orders/labels?ids=${selected.join(",")}`, "_blank", "noopener");

  if (!total) return null;

  return (
    <div className="mb-3 grid gap-3">
      <form id={BULK_FORM} onSubmit={(e) => e.preventDefault()} hidden />
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-white px-3 py-2 text-sm">
        <label className="inline-flex items-center gap-2 font-medium">
          <input
            type="checkbox"
            className="size-4 accent-accent"
            checked={selected.length > 0 && selected.length === total}
            ref={(el) => {
              if (el) el.indeterminate = selected.length > 0 && selected.length < total;
            }}
            onChange={(e) => toggleAll(e.target.checked)}
          />
          {selected.length ? `${selected.length} selected` : "Select orders"}
        </label>
        {selected.length > 0 && (
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-xs text-ink-soft">
              Weight (g)
              <Input value={weight} onChange={(e) => setWeight(e.target.value.replace(/\D/g, ""))} inputMode="numeric" className="h-8 w-20" />
            </label>
            <Button size="sm" disabled={pending} onClick={book}>
              {pending ? <Loader2 className="size-4 animate-spin" /> : <Truck className="size-4" />} Book with Carrybee
            </Button>
            <Button size="sm" variant="secondary" onClick={labels}>
              <Printer className="size-4" /> Packing labels
            </Button>
          </div>
        )}
      </div>

      {results && results.length > 0 && (
        <Card className="text-sm">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">Booking results</h2>
            <button type="button" className="text-xs text-ink-soft hover:text-ink" onClick={() => setResults(null)}>
              Close
            </button>
          </div>
          <ul className="mt-3 divide-y divide-line">
            {results.map((r) => (
              <li key={r.id} className="flex items-center gap-2 py-2">
                {r.ok ? <CheckCircle2 className="size-4 shrink-0 text-success" /> : <XCircle className="size-4 shrink-0 text-danger" />}
                <a href={`/admin/orders/${r.id}`} className="font-medium hover:text-accent">{r.order_number}</a>
                <span className="text-ink-soft">{r.ok ? `Consignment ${r.tracking}` : r.error}</span>
              </li>
            ))}
          </ul>
          {results.some((r) => r.ok) && (
            <Button
              size="sm"
              variant="secondary"
              className="mt-3"
              onClick={() => window.open(`/admin/orders/labels?ids=${results.filter((r) => r.ok).map((r) => r.id).join(",")}`, "_blank", "noopener")}
            >
              <Printer className="size-4" /> Print labels for the booked ones
            </Button>
          )}
        </Card>
      )}
    </div>
  );
}
