"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Calculator, Check, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { saveCashCount } from "@/app/admin/pos/actions";
import { Button, Card, Field, Input } from "@/components/ui";
import { cn, formatBDT } from "@/lib/utils";

const NOTES = [1000, 500, 200, 100, 50, 20, 10, 5, 2, 1];

export function CashCountForm({ date, today, cashSales, cashBills, lastFloat }: { date: string; today: string; cashSales: number; cashBills: number; lastFloat: number }) {
  const router = useRouter();
  const [opening, setOpening] = useState(lastFloat ? String(lastFloat) : "");
  const [counted, setCounted] = useState("");
  const [byNotes, setByNotes] = useState(false);
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [note, setNote] = useState("");
  const [pending, start] = useTransition();

  const notesTotal = NOTES.reduce((n, v) => n + v * (Math.max(0, Math.floor(Number(notes[v]) || 0))), 0);
  const countedValue = byNotes ? notesTotal : Number(counted) || 0;
  const hasCount = byNotes ? notesTotal > 0 : counted.trim() !== "";
  const expected = (Number(opening) || 0) + cashSales;
  const diff = countedValue - expected;

  const save = () => {
    if (!hasCount) return void toast.error("Enter the cash you counted");
    start(async () => {
      const res = await saveCashCount({ date, opening: Number(opening) || 0, counted: countedValue, note });
      if (res.error) return void toast.error(res.error);
      const d = res.difference ?? 0;
      if (d === 0) toast.success("Saved. The drawer matches.");
      else toast.warning(`Saved. The drawer is ${d > 0 ? "over" : "short"} by ${formatBDT(Math.abs(d))}.`);
      setCounted("");
      setNotes({});
      setNote("");
      router.refresh();
    });
  };

  return (
    <Card className="grid h-fit gap-4">
      <label className="grid gap-1 text-sm">
        <span className="font-medium">Day</span>
        <Input type="date" value={date} max={today} onChange={(e) => e.target.value && router.push(`/admin/pos/cash?date=${e.target.value}`)} className="w-44" />
      </label>

      <div className="rounded-lg bg-surface p-3 text-sm">
        <p className="text-ink-soft">Cash from counter sales{date === today ? " so far" : ""}</p>
        <p className="text-xl font-semibold tabular-nums">{formatBDT(cashSales)}</p>
        <p className="text-xs text-ink-soft">{cashBills} cash bill{cashBills === 1 ? "" : "s"}. bKash, Nagad and Rocket aren&apos;t counted here.</p>
      </div>

      <Field label="Change in the drawer at the start (৳)" hint="The float you started the day with">
        <Input type="number" inputMode="decimal" min={0} value={opening} onChange={(e) => setOpening(e.target.value)} />
      </Field>

      <div className="grid gap-2">
        <div className="flex items-center justify-between">
          <span className="text-sm font-medium">Cash in the drawer now</span>
          <button type="button" onClick={() => setByNotes((b) => !b)} className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline">
            <Calculator className="size-3.5" /> {byNotes ? "Type the total" : "Count by notes"}
          </button>
        </div>
        {byNotes ? (
          <div className="grid grid-cols-2 gap-2">
            {NOTES.map((v) => (
              <label key={v} className="flex items-center gap-2 text-sm">
                <span className="w-12 text-right text-ink-soft tabular-nums">৳{v} ×</span>
                <Input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  value={notes[v] ?? ""}
                  onChange={(e) => setNotes((n) => ({ ...n, [v]: e.target.value }))}
                  className="h-9"
                  aria-label={`Number of ${v} taka notes`}
                />
              </label>
            ))}
            <p className="col-span-2 text-right text-sm">
              Total <span className="font-semibold tabular-nums">{formatBDT(notesTotal)}</span>
            </p>
          </div>
        ) : (
          <Input type="number" inputMode="decimal" min={0} value={counted} onChange={(e) => setCounted(e.target.value)} placeholder="Count every note and coin" aria-label="Cash counted" />
        )}
      </div>

      <dl className="grid gap-1.5 border-t border-line pt-3 text-sm">
        <div className="flex justify-between"><dt className="text-ink-soft">Should be in the drawer</dt><dd className="tabular-nums">{formatBDT(expected)}</dd></div>
        <div className="flex justify-between"><dt className="text-ink-soft">Counted</dt><dd className="tabular-nums">{hasCount ? formatBDT(countedValue) : "—"}</dd></div>
        {hasCount && (
          <div className={cn("flex items-baseline justify-between rounded-lg px-3 py-2 font-semibold", diff === 0 ? "bg-success/10 text-success" : diff < 0 ? "bg-danger/10 text-danger" : "bg-warning/10 text-warning")}>
            <dt>{diff === 0 ? "Matches" : diff < 0 ? "Short" : "Over"}</dt>
            <dd className="text-lg tabular-nums">{diff === 0 ? <Check className="size-5" /> : formatBDT(Math.abs(diff))}</dd>
          </div>
        )}
      </dl>

      <Field label="Note" hint="Optional, e.g. took ৳500 out for supplies">
        <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
      </Field>

      <Button size="lg" disabled={pending || !hasCount} onClick={save}>
        {pending ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />} Save count
      </Button>
    </Card>
  );
}
