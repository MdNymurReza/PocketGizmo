"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { motion } from "motion/react";
import { AlertTriangle, Check, Download, FileText, Gift, Globe, Loader2, MessageCircle, MessageSquareText, Minus, Plus, Receipt, ScanLine, Store, Trash2, UserRound, X } from "lucide-react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { createPosSale, findCustomer, sendPosSms } from "@/app/admin/pos/actions";
import { BarcodeScanner } from "@/components/admin/barcode-scanner";
import { Button, Card, Field, Input } from "@/components/ui";
import { ProductImage } from "@/components/shop/product-image";
import type { PosCustomer } from "@/lib/database.types";
import { BD_PHONE_RE, normalizePhone } from "@/lib/bd";
import { posReceiptLink, whatsappReceipt } from "@/lib/pos";
import { cn, formatBDT, formatDate, variantLabel } from "@/lib/utils";

type Line = { variantId: string; name: string; options: Record<string, string>; price: number; stock: number; image: string | null; barcode: string; quantity: number };
type Method = "cash" | "bkash" | "nagad" | "rocket";
type Draft = { walkIn: boolean; name: string; phone: string; address: string; lines: Line[]; discount: string; points: string; method: Method; trx: string; cash: string; note: string };
type Flash = { key: number; ok: boolean; image?: string | null; title: string; sub?: string; price?: number; qty?: number; warn?: string };
type Done = { id: string; number: string; token: string; total: number; change: number; phone: string | null; pointsEarned: number; points: number | null };

export type PosConfig = {
  smsReady: boolean;
  storeName: string;
  pointsEnabled: boolean;
  pointsPer: number;
  pointsMaxPct: number;
  walkinMax: number | null;
};

const EMPTY: Draft = { walkIn: false, name: "", phone: "", address: "", lines: [], discount: "", points: "", method: "cash", trx: "", cash: "", note: "" };
const DRAFT_KEY = "pg-pos-draft";
const METHODS: { value: Method; label: string }[] = [
  { value: "cash", label: "Cash" },
  { value: "bkash", label: "bKash" },
  { value: "nagad", label: "Nagad" },
  { value: "rocket", label: "Rocket" },
];
const QUICK_DISCOUNTS = [
  ["5", "5%"],
  ["10", "10%"],
  ["r10", "Round to ৳10"],
  ["r50", "Round to ৳50"],
  ["none", "None"],
] as const;

/** Short beep and buzz so the seller knows a scan worked without looking. A warning gets two notes. */
function feedback(kind: "ok" | "warn" | "error") {
  try {
    navigator.vibrate?.(kind === "ok" ? 60 : kind === "warn" ? [60, 50, 60] : [80, 60, 80]);
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const tone = (freq: number, at: number, len: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = freq;
      gain.gain.value = 0.12;
      osc.connect(gain).connect(ctx.destination);
      osc.start(ctx.currentTime + at);
      osc.stop(ctx.currentTime + at + len);
      return osc;
    };
    let last: OscillatorNode;
    if (kind === "error") last = tone(320, 0, 0.25);
    else if (kind === "warn") {
      tone(1250, 0, 0.08);
      last = tone(880, 0.12, 0.1);
    } else last = tone(1250, 0, 0.09);
    last.onended = () => ctx.close();
  } catch {
    /* sound is optional */
  }
}

export function PosTerminal({ config }: { config: PosConfig }) {
  const [d, setD] = useState<Draft>(EMPTY);
  const [loaded, setLoaded] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [lastScan, setLastScan] = useState<{ text: string; ok: boolean } | null>(null);
  const [flash, setFlash] = useState<Flash | null>(null);
  const [code, setCode] = useState("");
  const [customer, setCustomer] = useState<{ phone: string; data: PosCustomer | null } | null>(null);
  const [lookingUp, setLookingUp] = useState(false);
  const [done, setDone] = useState<Done | null>(null);
  const [pending, start] = useTransition();
  const [smsPending, startSms] = useTransition();
  const busy = useRef(new Set<string>());
  const linesRef = useRef<Line[]>([]);
  const flashKey = useRef(0);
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

  // The big confirmation card goes away by itself; warnings stay a little longer.
  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash((f) => (f?.key === flash.key ? null : f)), flash.warn || !flash.ok ? 2200 : 1300);
    return () => clearTimeout(t);
  }, [flash]);

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));
  const phoneKey = normalizePhone(d.phone);
  const phoneOk = BD_PHONE_RE.test(phoneKey);
  const known = customer && customer.phone === phoneKey ? customer.data : null;
  const returning = !!known && known.counter.count + known.web.count > 0;

  const subtotal = d.lines.reduce((n, l) => n + l.price * l.quantity, 0);
  const discount = Math.min(Math.max(0, Math.round(Number(d.discount) || 0)), subtotal);
  const pointsBalance = Math.max(0, known?.points ?? 0);
  const pointsMax = config.pointsEnabled && phoneOk ? Math.max(0, Math.min(pointsBalance, Math.floor(((subtotal - discount) * config.pointsMaxPct) / 100))) : 0;
  const points = Math.min(Math.max(0, Math.floor(Number(d.points) || 0)), pointsMax);
  const total = subtotal - discount - points;
  const items = d.lines.reduce((n, l) => n + l.quantity, 0);
  const cash = Number(d.cash) || 0;
  const change = d.method === "cash" && cash > 0 ? cash - total : 0;
  const willEarn = config.pointsEnabled && phoneOk && config.pointsPer > 0 ? Math.floor(Math.max(0, total) / config.pointsPer) : 0;
  const walkinTooBig = d.walkIn && !phoneOk && config.walkinMax != null && total > config.walkinMax;

  /** Adds a scanned or typed code to the bill. */
  const addCode = useCallback(
    async (raw: string) => {
      const scanned = raw.trim().toUpperCase();
      if (!scanned || busy.current.has(scanned)) return;
      busy.current.add(scanned);
      try {
        const { data, error } = await createClient().rpc("pos_lookup", { p_code: scanned });
        const v = data?.[0];
        const fail = (text: string, extra?: Partial<Flash>) => {
          feedback("error");
          setLastScan({ text: extra?.sub ? `${text}: ${extra.sub}` : text, ok: false });
          setFlash({ key: ++flashKey.current, ok: false, title: text, ...extra });
        };
        if (error) return fail(`Couldn't check ${scanned}`, { sub: error.message });
        if (!v) return fail("Unknown barcode", { sub: scanned });
        if (!v.available) return fail("Not for sale", { sub: `${v.product_name} is hidden or switched off`, image: v.image });
        // Work from the latest bill (a ref, so two quick scans in a row both count).
        const lines = linesRef.current;
        const inBill = lines.find((l) => l.variantId === v.variant_id)?.quantity ?? 0;
        if (inBill + 1 > v.stock) {
          return fail(v.stock <= 0 ? "Out of stock" : `Only ${v.stock} in stock`, { sub: v.product_name, image: v.image });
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

        const left = v.stock - line.quantity;
        const warn = left <= 0 ? "That was the last one in stock" : left <= Math.max(0, v.low_stock) ? `Only ${left} left after this sale. Time to restock.` : undefined;
        const opts = variantLabel(line.options);
        feedback(warn ? "warn" : "ok");
        setLastScan({ text: `${v.product_name}${opts ? ` (${opts})` : ""} · ${formatBDT(line.price)}${inBill ? ` × ${line.quantity}` : ""}`, ok: true });
        setFlash({ key: ++flashKey.current, ok: true, image: v.image, title: v.product_name, sub: opts, price: line.price, qty: line.quantity, warn });
      } finally {
        setTimeout(() => busy.current.delete(scanned), 400);
      }
    },
    [],
  );

  const setQty = (variantId: string, q: number) =>
    setD((x) => ({
      ...x,
      lines: x.lines.flatMap((l) => (l.variantId !== variantId ? [l] : q <= 0 ? [] : [{ ...l, quantity: Math.min(q, l.stock) }])),
    }));

  const lookupCustomer = async (raw: string) => {
    const p = normalizePhone(raw);
    if (!BD_PHONE_RE.test(p) || customer?.phone === p) return;
    setLookingUp(true);
    const c = await findCustomer(p);
    setLookingUp(false);
    setCustomer({ phone: p, data: c });
    if (c?.name && c.counter.count + c.web.count > 0) {
      setD((x) => (normalizePhone(x.phone) !== p ? x : { ...x, name: x.name || c.name || "", address: x.address || c.address || "" }));
    }
  };

  /** Quick discounts: a percentage of the bill, or knock off the loose change. */
  const quickDiscount = (kind: (typeof QUICK_DISCOUNTS)[number][0]) => {
    const base = subtotal - points;
    const value = kind === "5" ? Math.round(subtotal * 0.05) : kind === "10" ? Math.round(subtotal * 0.1) : kind === "r10" ? base % 10 : kind === "r50" ? base % 50 : 0;
    set("discount", value ? String(value) : "");
  };

  const complete = () => {
    if (!d.lines.length) return void toast.error("Scan at least one item");
    if (!d.walkIn && !d.name.trim()) return void toast.error("Enter the customer's name, or tick Walk-in");
    if ((!d.walkIn || d.phone.trim()) && !phoneOk) return void toast.error(d.walkIn ? "Fix the mobile number or leave it empty" : "Enter a valid mobile number (01XXXXXXXXX)");
    if (walkinTooBig) return void toast.error(`Bills over ${formatBDT(config.walkinMax!)} need the customer's phone number`);
    if (d.method === "cash" && cash > 0 && cash < total) return void toast.error(`Cash received is less than the total (${formatBDT(total)})`);
    start(async () => {
      const res = await createPosSale({
        walk_in: d.walkIn,
        customer_name: d.walkIn ? "" : d.name,
        customer_phone: d.phone,
        customer_address: d.walkIn ? "" : d.address,
        items: d.lines.map((l) => ({ variant_id: l.variantId, quantity: l.quantity })),
        discount,
        points,
        payment_method: d.method,
        trx_id: d.method === "cash" ? undefined : d.trx,
        cash_received: d.method === "cash" && cash > 0 ? cash : undefined,
        note: d.note,
      });
      if (res.error || !res.id) return void toast.error(res.error ?? "Couldn't save the sale");
      setDone({
        id: res.id,
        number: res.number!,
        token: res.token!,
        total,
        change: Math.max(0, change),
        phone: phoneOk ? phoneKey : null,
        pointsEarned: res.pointsEarned ?? 0,
        points: phoneOk ? (res.points ?? null) : null,
      });
      setD(EMPTY);
      setCustomer(null);
      try {
        sessionStorage.removeItem(DRAFT_KEY);
      } catch {
        /* ignore */
      }
    });
  };

  if (done) {
    const receipt = `/api/pos-receipt/${done.id}`;
    const wa = whatsappReceipt({ phone: done.phone, store: config.storeName, number: done.number, total: done.total, link: posReceiptLink(done.id, done.token), points: done.points });
    return (
      <Card className="mx-auto max-w-md text-center">
        <span className="mx-auto grid size-14 place-items-center rounded-full bg-success/10 text-success">
          <Check className="size-7" />
        </span>
        <h2 className="mt-4 text-xl font-semibold">Sale {done.number} saved</h2>
        <p className="mt-1 text-3xl font-semibold tabular-nums">{formatBDT(done.total)}</p>
        {done.change > 0 && <p className="mt-2 rounded-lg bg-warning/10 px-3 py-2 font-medium text-warning">Give back change: {formatBDT(done.change)}</p>}
        {done.pointsEarned > 0 && (
          <p className="mt-2 flex items-center justify-center gap-1.5 text-sm text-ink-soft">
            <Gift className="size-4 text-accent" /> Earned {done.pointsEarned} points{done.points != null && ` · balance ${Math.max(0, done.points)}`}
          </p>
        )}
        <div className="mt-6 grid gap-2">
          <a href={wa} target="_blank" rel="noopener noreferrer" className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-[#25D366] font-medium text-white hover:brightness-95">
            <MessageCircle className="size-4" /> Send receipt on WhatsApp
          </a>
          <a href={`/print/receipt/${done.id}?print=1`} target="_blank" rel="noopener noreferrer" className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-ink font-medium text-white hover:bg-ink/85">
            <Receipt className="size-4" /> Print receipt
          </a>
          <div className="grid grid-cols-2 gap-2">
            <a href={`/print/invoice/sale/${done.id}`} target="_blank" rel="noopener noreferrer" className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-white text-sm font-medium ring-1 ring-line hover:ring-ink/30">
              <FileText className="size-4" /> A4 invoice
            </a>
            <a href={receipt} className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-white text-sm font-medium ring-1 ring-line hover:ring-ink/30">
              <Download className="size-4" /> PDF
            </a>
          </div>
          {config.smsReady && done.phone && (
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
    <div className="grid grid-cols-1 gap-5 pb-28 lg:grid-cols-[1fr_380px] lg:pb-0">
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
              {d.lines.map((l) => {
                const left = l.stock - l.quantity;
                return (
                  <li key={l.variantId} className="flex items-center gap-3 px-4 py-3 text-sm sm:px-5">
                    <ProductImage src={l.image} alt="" sizes="44px" className="size-11 shrink-0 rounded-md" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{l.name}</p>
                      <p className="truncate text-xs text-ink-soft">
                        {variantLabel(l.options) && `${variantLabel(l.options)} · `}
                        {formatBDT(l.price)} · <span className="font-mono">{l.barcode}</span>
                      </p>
                      {left <= 2 && <p className="text-xs font-medium text-warning">{left <= 0 ? "Last one in stock" : `${left} left in stock`}</p>}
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
                );
              })}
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

        {returning && known && <CustomerHistory c={known} />}
      </div>

      <div className="grid h-fit gap-5">
        {/* Customer */}
        <Card className="grid gap-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 font-semibold"><UserRound className="size-4" /> Customer</h2>
            <label className="inline-flex cursor-pointer items-center gap-2 text-sm">
              <input type="checkbox" className="size-4 accent-accent" checked={d.walkIn} onChange={(e) => set("walkIn", e.target.checked)} />
              Walk-in
            </label>
          </div>
          <Field label="Mobile number" hint={d.walkIn ? "Optional. Add it to give points or send the receipt." : undefined}>
            <div className="relative">
              <Input
                value={d.phone}
                onChange={(e) => {
                  set("phone", e.target.value);
                  lookupCustomer(e.target.value);
                }}
                onBlur={() => lookupCustomer(d.phone)}
                type="tel"
                inputMode="tel"
                placeholder="01XXXXXXXXX"
                autoComplete="off"
              />
              {lookingUp && <Loader2 className="absolute top-1/2 right-3 size-4 -translate-y-1/2 animate-spin text-ink-soft" />}
            </div>
          </Field>
          {phoneOk && customer?.phone === phoneKey && (
            <p className="-mt-1 text-xs text-ink-soft">
              {returning ? (
                <>
                  <span className="font-medium text-success">Returning customer</span> · {known!.counter.count + known!.web.count} purchase
                  {known!.counter.count + known!.web.count === 1 ? "" : "s"}
                  {config.pointsEnabled && ` · ${pointsBalance} points`}
                </>
              ) : (
                <>New customer{config.pointsEnabled && pointsBalance > 0 && ` · ${pointsBalance} points`}</>
              )}
            </p>
          )}
          {!d.walkIn && (
            <>
              <Field label="Name">
                <Input value={d.name} onChange={(e) => set("name", e.target.value)} autoComplete="off" />
              </Field>
              <Field label="Address" hint="Optional">
                <Input value={d.address} onChange={(e) => set("address", e.target.value)} autoComplete="off" />
              </Field>
            </>
          )}
          {walkinTooBig && (
            <p className="flex gap-2 rounded-lg bg-warning/10 p-3 text-sm text-warning">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" /> Bills over {formatBDT(config.walkinMax!)} need the customer&apos;s phone number.
            </p>
          )}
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
          <div className="grid gap-1.5">
            <Field label="Discount (৳)">
              <Input type="number" inputMode="decimal" min={0} max={subtotal} value={d.discount} onChange={(e) => set("discount", e.target.value)} />
            </Field>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_DISCOUNTS.map(([k, label]) => (
                <button key={k} type="button" disabled={!subtotal} onClick={() => quickDiscount(k)} className="h-8 rounded-full border border-line px-3 text-xs font-medium hover:border-ink/30 disabled:opacity-40">
                  {label}
                </button>
              ))}
            </div>
          </div>
          {pointsMax > 0 && (
            <div className="grid gap-2 rounded-lg bg-accent/5 p-3">
              <div className="flex items-center justify-between gap-2 text-sm">
                <span className="inline-flex items-center gap-1.5 font-medium"><Gift className="size-4 text-accent" /> {pointsBalance} points</span>
                <button type="button" className="text-xs font-medium text-accent hover:underline" onClick={() => set("points", points ? "" : String(pointsMax))}>
                  {points ? "Don't use" : `Use ${pointsMax} (−${formatBDT(pointsMax)})`}
                </button>
              </div>
              <Input type="number" inputMode="numeric" min={0} max={pointsMax} value={d.points} onChange={(e) => set("points", e.target.value)} placeholder={`Up to ${pointsMax} points on this bill`} aria-label="Points to use" />
            </div>
          )}
          <dl className="grid gap-1.5 border-t border-line pt-3 text-sm">
            <div className="flex justify-between"><dt className="text-ink-soft">Subtotal</dt><dd className="tabular-nums">{formatBDT(subtotal)}</dd></div>
            {discount > 0 && <div className="flex justify-between text-success"><dt>Discount</dt><dd className="tabular-nums">−{formatBDT(discount)}</dd></div>}
            {points > 0 && <div className="flex justify-between text-success"><dt>Points ({points})</dt><dd className="tabular-nums">−{formatBDT(points)}</dd></div>}
            <div className="flex items-baseline justify-between pt-1"><dt className="font-medium">Total</dt><dd className="text-2xl font-semibold tabular-nums">{formatBDT(total)}</dd></div>
            {willEarn > 0 && <p className="text-right text-xs text-ink-soft">Customer earns {willEarn} points</p>}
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

      {flash && <ScanFlash f={flash} onClose={() => setFlash(null)} />}
    </div>
  );
}

/** A big card after each scan: the photo, name and price, so a wrong item is easy to spot. */
function ScanFlash({ f, onClose }: { f: Flash; onClose: () => void }) {
  return (
    <div className="pointer-events-none fixed inset-x-0 top-[18%] z-[60] flex justify-center px-4" role="status" aria-live="assertive">
      <motion.div
        key={f.key}
        initial={{ opacity: 0, scale: 0.9 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.15 }}
        className={cn(
          "pointer-events-auto relative w-full max-w-xs rounded-2xl bg-white p-4 text-center text-ink shadow-2xl ring-4",
          !f.ok ? "ring-danger" : f.warn ? "ring-warning" : "ring-success",
        )}
      >
        <button type="button" onClick={onClose} className="absolute top-2 right-2 grid size-7 place-items-center rounded-full text-ink-soft hover:bg-surface" aria-label="Close">
          <X className="size-4" />
        </button>
        {f.image !== undefined ? (
          <ProductImage src={f.image ?? null} alt="" sizes="128px" className="mx-auto size-32 rounded-xl" />
        ) : (
          !f.ok && (
            <span className="mx-auto grid size-14 place-items-center rounded-full bg-danger/10 text-danger">
              <X className="size-7" />
            </span>
          )
        )}
        <p className={cn("mt-3 line-clamp-2 font-semibold", !f.ok && "text-danger")}>{f.title}</p>
        {f.sub && <p className="text-sm text-ink-soft">{f.sub}</p>}
        {f.ok && f.price != null && (
          <p className="mt-1 text-2xl font-semibold tabular-nums">
            {formatBDT(f.price)}
            {!!f.qty && f.qty > 1 && <span className="ml-1 text-base font-medium text-ink-soft">× {f.qty}</span>}
          </p>
        )}
        {f.warn && (
          <p className="mt-2 flex items-center justify-center gap-1.5 rounded-lg bg-warning/10 px-2 py-1.5 text-sm font-medium text-warning">
            <AlertTriangle className="size-4 shrink-0" /> {f.warn}
          </p>
        )}
      </motion.div>
    </div>
  );
}

/** What this customer bought before, at the counter and on the website. */
function CustomerHistory({ c }: { c: PosCustomer }) {
  const [all, setAll] = useState(false);
  const list = all ? c.recent : c.recent.slice(0, 3);
  return (
    <Card className="p-0">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line px-5 py-3">
        <h2 className="font-semibold">Past purchases{c.name ? ` · ${c.name}` : ""}</h2>
        <p className="text-xs text-ink-soft">
          Counter {c.counter.count} · {formatBDT(c.counter.total)} &nbsp;|&nbsp; Website {c.web.count} · {formatBDT(c.web.total)}
        </p>
      </div>
      <ul className="divide-y divide-line">
        {list.map((r) => (
          <li key={`${r.source}-${r.number}`} className="flex items-start gap-3 px-5 py-2.5 text-sm">
            {r.source === "counter" ? <Store className="mt-0.5 size-4 shrink-0 text-ink-soft" aria-label="Counter" /> : <Globe className="mt-0.5 size-4 shrink-0 text-ink-soft" aria-label="Website" />}
            <div className="min-w-0 flex-1">
              <p className="truncate">{r.items ?? "—"}</p>
              <p className="text-xs text-ink-soft">
                {r.number} · {formatDate(r.at)}
                {(r.status === "voided" || r.status === "cancelled") && <span className="ml-1 text-danger">({r.status})</span>}
              </p>
            </div>
            <span className="shrink-0 font-medium tabular-nums">{formatBDT(r.total)}</span>
          </li>
        ))}
      </ul>
      {c.recent.length > 3 && (
        <button type="button" onClick={() => setAll((a) => !a)} className="w-full border-t border-line px-5 py-2 text-xs font-medium text-ink-soft hover:text-ink">
          {all ? "Show less" : `Show all ${c.recent.length}`}
        </button>
      )}
    </Card>
  );
}
