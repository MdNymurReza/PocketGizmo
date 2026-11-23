"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { Check, Download, Loader2, MessageSquareText, Minus, Plus, Receipt, ScanLine, Trash2, UserRound } from "lucide-react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { createPosSale, findCustomer, sendPosSms } from "@/app/admin/pos/actions";
import { BarcodeScanner } from "@/components/admin/barcode-scanner";
import { Button, Card, Field, Input } from "@/components/ui";
import { ProductImage } from "@/components/shop/product-image";
import { BD_PHONE_RE, normalizePhone } from "@/lib/bd";
import { cn, formatBDT, variantLabel } from "@/lib/utils";

type Line = { variantId: string; name: string; options: Record<string, string>; price: number; stock: number; image: string | null; barcode: string; quantity: number };
type Method = "cash" | "bkash" | "nagad" | "rocket";
type Draft = { name: string; phone: string; address: string; lines: Line[]; discount: string; method: Method; trx: string; cash: string; note: string };

const EMPTY: Draft = { name: "", phone: "", address: "", lines: [], discount: "", method: "cash", trx: "", cash: "", note: "" };
const DRAFT_KEY = "pg-pos-draft";
const METHODS: { value: Method; label: string }[] = [
  { value: "cash", label: "Cash" },
  { value: "bkash", label: "bKash" },
  { value: "nagad", label: "Nagad" },
  { value: "rocket", label: "Rocket" },
];

/** Short beep and buzz so the seller knows a scan worked without looking. */
function feedback(ok: boolean) {
  try {
    navigator.vibrate?.(ok ? 60 : [80, 60, 80]);
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = ok ? 1250 : 320;
    gain.gain.value = 0.12;
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + (ok ? 0.09 : 0.25));
    osc.onended = () => ctx.close();
  } catch {
    /* sound is optional */
  }
}

export function PosTerminal({ smsReady }: { smsReady: boolean }) {
  const [d, setD] = useState<Draft>(EMPTY);
  const [loaded, setLoaded] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [lastScan, setLastScan] = useState<{ text: string; ok: boolean } | null>(null);
  const [code, setCode] = useState("");
  const [done, setDone] = useState<{ id: string; number: string; total: number; change: number } | null>(null);
  const [pending, start] = useTransition();
  const [smsPending, startSms] = useTransition();
  const busy = useRef(new Set<string>());
  const codeRef = useRef<HTMLInputElement>(null);
  const linesRef = useRef<Line[]>([]);
  useEffect(() => {
    linesRef.current = d.lines;
  }, [d.lines]);

  // Keep a half-scanned bill if the page is refreshed by accident.
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(DRAFT_KEY);
      if (saved) setD({ ...EMPTY, ...JSON.parse(saved) });
    } catch {
      /* ignore */
    }
    setLoaded(true);
  }, []);
  useEffect(() => {
    if (!loaded) return;
    try {
      sessionStorage.setItem(DRAFT_KEY, JSON.stringify(d));
    } catch {
      /* ignore */
    }
  }, [d, loaded]);

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));
  const subtotal = d.lines.reduce((n, l) => n + l.price * l.quantity, 0);
  const discount = Math.min(Math.max(0, Number(d.discount) || 0), subtotal);
  const total = subtotal - discount;
  const items = d.lines.reduce((n, l) => n + l.quantity, 0);
  const cash = Number(d.cash) || 0;
  const change = d.method === "cash" && cash > 0 ? cash - total : 0;

  /** Adds a scanned or typed code to the bill. */
  const addCode = useCallback(async (raw: string) => {
    const scanned = raw.trim().toUpperCase();
    if (!scanned || busy.current.has(scanned)) return;
    busy.current.add(scanned);
    try {
      const { data, error } = await createClient().rpc("pos_lookup", { p_code: scanned });
      const v = data?.[0];
      const fail = (text: string) => {
        feedback(false);
        setLastScan({ text, ok: false });
        toast.error(text);
      };
      if (error) return fail(`Couldn't check ${scanned}: ${error.message}`);
      if (!v) return fail(`Unknown barcode ${scanned}`);
      if (!v.available) return fail(`${v.product_name} is not for sale (hidden or switched off)`);
      // Work from the latest bill (a ref, so two quick scans in a row both count).
      const lines = linesRef.current;
      const existing = lines.find((l) => l.variantId === v.variant_id);
      const inBill = existing?.quantity ?? 0;
      if (inBill + 1 > v.stock) {
        return fail(v.stock <= 0 ? `${v.product_name} is out of stock` : `Only ${v.stock} of ${v.product_name} in stock`);
      }
      const line: Line = {
        variantId: v.variant_id,
        name: v.product_name,
        options: (v.options ?? {}) as Record<string, string>,
        price: Number(v.price),
        stock: v.stock,
        image: v.image,
        barcode: v.barcode,
        quantity: inBill + 1,
      };
      // Newest scan goes to the top, like a supershop bill.
      const next = [line, ...lines.filter((l) => l.variantId !== v.variant_id)];
      linesRef.current = next;
      setD((x) => ({ ...x, lines: next }));
      const message = `${v.product_name}${variantLabel(line.options) ? ` (${variantLabel(line.options)})` : ""} · ${formatBDT(line.price)}${inBill ? ` × ${inBill + 1}` : ""}`;
      feedback(true);
      setLastScan({ text: message, ok: true });
      if (!scanning) toast.success(message);
    } finally {
      setTimeout(() => busy.current.delete(scanned), 400);
    }
  }, [scanning]);

  const setQty = (variantId: string, q: number) =>
    setD((x) => ({
      ...x,
      lines: x.lines.flatMap((l) => (l.variantId !== variantId ? [l] : q <= 0 ? [] : [{ ...l, quantity: Math.min(q, l.stock) }])),
    }));

  const lookupCustomer = async () => {
    if (!BD_PHONE_RE.test(normalizePhone(d.phone)) || d.name.trim()) return;
    const c = await findCustomer(d.phone);
    if (c.name) {
      setD((x) => ({ ...x, name: x.name || c.name!, address: x.address || c.address || "" }));
      toast.success(`Welcome back, ${c.name}`);
    }
  };

  const complete = () => {
    if (!d.lines.length) return void toast.error("Scan at least one item");
    if (!d.name.trim()) return void toast.error("Enter the customer's name");
    if (!BD_PHONE_RE.test(normalizePhone(d.phone))) return void toast.error("Enter a valid mobile number (01XXXXXXXXX)");
    if (d.method === "cash" && cash > 0 && cash < total) return void toast.error(`Cash received is less than the total (${formatBDT(total)})`);
    start(async () => {
      const res = await createPosSale({
        customer_name: d.name,
        customer_phone: d.phone,
        customer_address: d.address,
        items: d.lines.map((l) => ({ variant_id: l.variantId, quantity: l.quantity })),
        discount,
        payment_method: d.method,
        trx_id: d.method === "cash" ? undefined : d.trx,
        cash_received: d.method === "cash" && cash > 0 ? cash : undefined,
        note: d.note,
      });
      if (res.error || !res.id) return void toast.error(res.error ?? "Couldn't save the sale");
      setDone({ id: res.id, number: res.number!, total, change: Math.max(0, change) });
      setD(EMPTY);
      try {
        sessionStorage.removeItem(DRAFT_KEY);
      } catch {
        /* ignore */
      }
    });
  };

  if (done) {
    const receipt = `/api/pos-receipt/${done.id}`;
    return (
      <Card className="mx-auto max-w-md text-center">
        <span className="mx-auto grid size-14 place-items-center rounded-full bg-success/10 text-success">
          <Check className="size-7" />
        </span>
        <h2 className="mt-4 text-xl font-semibold">Sale {done.number} saved</h2>
        <p className="mt-1 text-3xl font-semibold tabular-nums">{formatBDT(done.total)}</p>
        {done.change > 0 && <p className="mt-2 rounded-lg bg-warning/10 px-3 py-2 font-medium text-warning">Give back change: {formatBDT(done.change)}</p>}
        <div className="mt-6 grid gap-2">
          <a href={`${receipt}?download=0`} target="_blank" rel="noopener noreferrer" className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-white font-medium ring-1 ring-line hover:ring-ink/30">
            <Receipt className="size-4" /> Open / print receipt
          </a>
          <a href={receipt} className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-white font-medium ring-1 ring-line hover:ring-ink/30">
            <Download className="size-4" /> Download receipt (PDF)
          </a>
          {smsReady && (
            <Button
              variant="secondary"
              size="lg"
              disabled={smsPending}
              onClick={() =>
                startSms(async () => {
                  const r = await sendPosSms(done.id);
                  if (r.error) toast.error(r.error);
                  else toast.success("Receipt sent by SMS");
                })
              }
            >
              {smsPending ? <Loader2 className="size-4 animate-spin" /> : <MessageSquareText className="size-4" />} Send SMS receipt
            </Button>
          )}
          <Button size="lg" variant="accent" className="mt-2" onClick={() => setDone(null)}>
            <ScanLine className="size-4" /> New sale
          </Button>
          <Link href={`/admin/pos/sales/${done.id}`} className="mt-1 text-sm text-ink-soft hover:text-ink">View this sale</Link>
        </div>
      </Card>
    );
  }

  return (
    <div className="grid gap-5 pb-28 lg:grid-cols-[1fr_380px] lg:pb-0">
      <div className="grid h-fit gap-5">
        {/* Scan */}
        <Card className="grid gap-3">
          <Button size="lg" variant="accent" className="h-14 text-lg" onClick={() => setScanning(true)}>
            <ScanLine className="size-6" /> Scan barcode
          </Button>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              addCode(code);
              setCode("");
            }}
          >
            <Input
              ref={codeRef}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="Or type the code (PG100001) / use a USB scanner"
              className="font-mono uppercase"
              autoComplete="off"
              aria-label="Barcode"
            />
            <Button type="submit" variant="secondary" disabled={!code.trim()}>Add</Button>
          </form>
        </Card>

        {/* Bill */}
        <Card className="p-0">
          <div className="flex items-center justify-between border-b border-line px-5 py-3">
            <h2 className="font-semibold">Bill</h2>
            <span className="text-sm text-ink-soft">{items} item{items === 1 ? "" : "s"}</span>
          </div>
          {d.lines.length ? (
            <ul className="divide-y divide-line">
              {d.lines.map((l) => (
                <li key={l.variantId} className="flex items-center gap-3 px-4 py-3 text-sm sm:px-5">
                  <ProductImage src={l.image} alt="" sizes="44px" className="size-11 shrink-0 rounded-md" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{l.name}</p>
                    <p className="truncate text-xs text-ink-soft">
                      {variantLabel(l.options) && `${variantLabel(l.options)} · `}
                      {formatBDT(l.price)} · <span className="font-mono">{l.barcode}</span>
                    </p>
                  </div>
                  <div className="flex h-9 items-center rounded-lg border border-line">
                    <button type="button" className="grid h-full w-8 place-items-center text-ink-soft hover:text-ink" onClick={() => setQty(l.variantId, l.quantity - 1)} aria-label={`One less ${l.name}`}>
                      {l.quantity === 1 ? <Trash2 className="size-3.5 text-danger" /> : <Minus className="size-3.5" />}
                    </button>
                    <span className="w-7 text-center font-medium tabular-nums">{l.quantity}</span>
                    <button type="button" className="grid h-full w-8 place-items-center text-ink-soft hover:text-ink disabled:opacity-30" onClick={() => setQty(l.variantId, l.quantity + 1)} disabled={l.quantity >= l.stock} aria-label={`One more ${l.name}`}>
                      <Plus className="size-3.5" />
                    </button>
                  </div>
                  <span className="w-20 text-right font-semibold tabular-nums">{formatBDT(l.price * l.quantity)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-5 py-10 text-center text-sm text-ink-soft">Scan a package to start the bill.</p>
          )}
          {d.lines.length > 0 && (
            <div className="flex justify-end border-t border-line px-5 py-2">
              <button type="button" className="text-xs text-ink-soft hover:text-danger" onClick={() => confirm("Clear the whole bill?") && set("lines", [])}>
                Clear bill
              </button>
            </div>
          )}
        </Card>
      </div>

      <div className="grid h-fit gap-5">
        {/* Customer */}
        <Card className="grid gap-3">
          <h2 className="flex items-center gap-2 font-semibold"><UserRound className="size-4" /> Customer</h2>
          <Field label="Mobile number">
            <Input value={d.phone} onChange={(e) => set("phone", e.target.value)} onBlur={lookupCustomer} type="tel" inputMode="tel" placeholder="01XXXXXXXXX" autoComplete="off" />
          </Field>
          <Field label="Name">
            <Input value={d.name} onChange={(e) => set("name", e.target.value)} autoComplete="off" />
          </Field>
          <Field label="Address" hint="Optional">
            <Input value={d.address} onChange={(e) => set("address", e.target.value)} autoComplete="off" />
          </Field>
        </Card>

        {/* Payment */}
        <Card className="grid gap-4">
          <h2 className="font-semibold">Payment</h2>
          <div className="grid grid-cols-4 gap-1.5" role="radiogroup" aria-label="Payment method">
            {METHODS.map((m) => (
              <button
                key={m.value}
                type="button"
                role="radio"
                aria-checked={d.method === m.value}
                onClick={() => set("method", m.value)}
                className={cn("h-10 rounded-lg border text-sm font-medium", d.method === m.value ? "border-ink bg-ink text-white" : "border-line hover:border-ink/30")}
              >
                {m.label}
              </button>
            ))}
          </div>
          {d.method === "cash" ? (
            <Field label="Cash received (৳)" hint={change > 0 ? `Change: ${formatBDT(change)}` : "Optional, to work out the change"}>
              <Input type="number" inputMode="decimal" min={0} value={d.cash} onChange={(e) => set("cash", e.target.value)} />
            </Field>
          ) : (
            <Field label="Transaction ID" hint="Optional">
              <Input value={d.trx} onChange={(e) => set("trx", e.target.value)} className="font-mono uppercase" autoComplete="off" />
            </Field>
          )}
          <Field label="Discount (৳)">
            <Input type="number" inputMode="decimal" min={0} max={subtotal} value={d.discount} onChange={(e) => set("discount", e.target.value)} />
          </Field>
          <dl className="grid gap-1.5 border-t border-line pt-3 text-sm">
            <div className="flex justify-between"><dt className="text-ink-soft">Subtotal</dt><dd className="tabular-nums">{formatBDT(subtotal)}</dd></div>
            {discount > 0 && <div className="flex justify-between text-success"><dt>Discount</dt><dd className="tabular-nums">−{formatBDT(discount)}</dd></div>}
            <div className="flex items-baseline justify-between pt-1"><dt className="font-medium">Total</dt><dd className="text-2xl font-semibold tabular-nums">{formatBDT(total)}</dd></div>
          </dl>
          <Button size="lg" className="hidden h-12 lg:inline-flex" disabled={pending || !d.lines.length} onClick={complete}>
            {pending ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />} Complete sale
          </Button>
        </Card>
      </div>

      {/* Phone: total and the main button always in reach */}
      <div className="fixed inset-x-0 bottom-0 z-30 flex items-center gap-3 border-t border-line bg-white px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:hidden">
        <div className="min-w-0 flex-1">
          <p className="text-xs text-ink-soft">{items} item{items === 1 ? "" : "s"}</p>
          <p className="text-xl font-semibold tabular-nums">{formatBDT(total)}</p>
        </div>
        <Button variant="secondary" size="icon" className="size-12" onClick={() => setScanning(true)} aria-label="Scan barcode">
          <ScanLine className="size-5" />
        </Button>
        <Button size="lg" className="h-12" disabled={pending || !d.lines.length} onClick={complete}>
          {pending ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />} Complete
        </Button>
      </div>

      {scanning && (
        <BarcodeScanner
          onCode={addCode}
          onClose={() => setScanning(false)}
          status={
            <div className="flex items-center justify-between gap-3">
              <p className={cn("min-w-0 flex-1 truncate text-sm", lastScan ? (lastScan.ok ? "text-green-400" : "text-red-400") : "text-white/70")}>
                {lastScan ? lastScan.text : "Scan each package. For 2 of the same, move away and scan it again."}
              </p>
              <div className="text-right">
                <p className="text-xs text-white/60">{items} item{items === 1 ? "" : "s"}</p>
                <p className="text-lg font-semibold tabular-nums">{formatBDT(total)}</p>
              </div>
              <button type="button" onClick={() => setScanning(false)} className="h-10 rounded-lg bg-white px-4 text-sm font-semibold text-black">
                Done
              </button>
            </div>
          }
        />
      )}
    </div>
  );
}
