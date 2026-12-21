"use client";

import { useState, useTransition } from "react";
import { CheckCircle2, Loader2, ScanLine, Search, Stamp, XCircle } from "lucide-react";
import { toast } from "sonner";
import { giveStamp, markRewardClaimed, verifyStampCode, type VerifyResult } from "@/app/admin/stamps/actions";
import { BarcodeScanner } from "@/components/admin/barcode-scanner";
import { Badge, Button, Card, Field, Input } from "@/components/ui";
import { CARD_STATUS_LABEL, STAMP_ERROR } from "@/lib/stamps";
import { cn, formatBDT, formatDate } from "@/lib/utils";

/** The sticker's code from a scanned QR (a full link) or typed text. */
const codeFrom = (raw: string) => {
  const t = raw.trim();
  const m = t.match(/\/s\/([A-Za-z0-9]+)\/?$/);
  return (m ? m[1] : t).toUpperCase();
};

/** Give a stamp to a customer who bought at the stall/counter, or check a sticker / claim code. */
export function StampDesk({ compact = false }: { compact?: boolean }) {
  const [tab, setTab] = useState<"give" | "check">("give");
  const [scanFor, setScanFor] = useState<null | "give" | "check">(null);
  const [form, setForm] = useState({ phone: "", name: "", code: "", note: "" });
  const [check, setCheck] = useState("");
  const [result, setResult] = useState<VerifyResult | null>(null);
  const [last, setLast] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const give = (e?: React.FormEvent) => {
    e?.preventDefault();
    start(async () => {
      const r = await giveStamp({ ...form, code: form.code ? codeFrom(form.code) : "" });
      if (r.ok) {
        const msg = `Stamp added for ${form.phone}: ${r.stamps}/${r.needed}${r.status === "ready" ? " (card full, they can spin now)" : ""}`;
        toast.success(msg);
        setLast(msg);
        setForm({ phone: "", name: "", code: "", note: "" });
        return;
      }
      toast.error(r.message ?? (r.error ? STAMP_ERROR[r.error] : "Couldn't add the stamp"));
    });
  };

  const verify = (raw: string) =>
    start(async () => {
      const r = await verifyStampCode(codeFrom(raw));
      if (r.error) return void toast.error(r.error);
      setResult(r.result ?? null);
    });

  const claim = (code: string) =>
    start(async () => {
      const r = await markRewardClaimed(code);
      if (r.error) return void toast.error(r.error);
      toast.success("Reward marked as handed over. Their next card can start.");
      verify(code);
    });

  return (
    <Card className={cn("text-sm", compact && "p-4")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-semibold">
          <Stamp className="size-4 text-accent" /> Stamp cards
        </h2>
        <div className="flex gap-1 rounded-lg bg-surface p-1">
          {(["give", "check"] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={cn("rounded-md px-3 py-1 text-xs font-medium", tab === t ? "bg-white shadow-xs" : "text-ink-soft hover:text-ink")}
            >
              {t === "give" ? "Give a stamp" : "Check a code"}
            </button>
          ))}
        </div>
      </div>

      {tab === "give" ? (
        <form onSubmit={give} className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Customer's mobile">
            <Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} type="tel" inputMode="tel" placeholder="01XXXXXXXXX" required />
          </Field>
          <Field label="Name" hint="Optional">
            <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={60} />
          </Field>
          <Field label="Sticker code" hint="Scan the product's QR so the sticker can't be used again. Leave empty for a stamp without a sticker.">
            <div className="flex gap-2">
              <Input value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} placeholder="e.g. 82JAB7XJQV" className="font-mono" />
              <Button type="button" variant="secondary" onClick={() => setScanFor("give")} aria-label="Scan sticker">
                <ScanLine className="size-4" />
              </Button>
            </div>
          </Field>
          <Field label="Note" hint="Optional, e.g. stall sale">
            <Input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} maxLength={200} />
          </Field>
          <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
            <Button type="submit" disabled={pending}>
              {pending ? <Loader2 className="size-4 animate-spin" /> : <Stamp className="size-4" />} Add stamp
            </Button>
            {last && <span className="text-xs text-success">{last}</span>}
          </div>
        </form>
      ) : (
        <div className="mt-4 grid gap-3">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              verify(check);
            }}
            className="flex gap-2"
          >
            <Input value={check} onChange={(e) => setCheck(e.target.value)} placeholder="Sticker code or claim code (WIN…)" className="font-mono" />
            <Button type="button" variant="secondary" onClick={() => setScanFor("check")} aria-label="Scan code">
              <ScanLine className="size-4" />
            </Button>
            <Button type="submit" disabled={pending}>
              <Search className="size-4" /> Check
            </Button>
          </form>
          {result && <VerifyView r={result} pending={pending} onClaim={claim} onUseForStamp={(code) => { setForm((f) => ({ ...f, code })); setTab("give"); }} />}
        </div>
      )}

      {scanFor && (
        <BarcodeScanner
          onClose={() => setScanFor(null)}
          onCode={(raw) => {
            const code = codeFrom(raw);
            if (scanFor === "give") setForm((f) => ({ ...f, code }));
            else {
              setCheck(code);
              verify(code);
            }
            setScanFor(null);
          }}
        />
      )}
    </Card>
  );
}

function VerifyView({ r, pending, onClaim, onUseForStamp }: { r: VerifyResult; pending: boolean; onClaim: (code: string) => void; onUseForStamp: (code: string) => void }) {
  if (r.type === "none")
    return (
      <p className="flex items-center gap-2 rounded-lg bg-danger/5 px-3 py-2 text-danger">
        <XCircle className="size-4" /> No sticker or reward has the code {r.code}.
      </p>
    );
  if (r.type === "qr")
    return (
      <div className="rounded-lg border border-line p-3">
        <p className="flex flex-wrap items-center gap-2 font-medium">
          Sticker <span className="font-mono">{r.code}</span>
          {r.used ? <Badge color="neutral">Used</Badge> : <Badge color="success">Not used yet</Badge>}
          {r.batch && <span className="text-xs text-ink-soft">Batch: {r.batch}</span>}
        </p>
        {r.used ? (
          <p className="mt-1 text-ink-soft">
            Used by {r.phone}
            {r.card?.name ? ` (${r.card.name})` : ""} on {r.used_at ? formatDate(r.used_at) : "?"} {r.used_via === "staff" ? "at the counter" : "by scanning"}.
            {r.card && ` Their card: ${r.card.stamps}/${r.card.needed}, ${CARD_STATUS_LABEL[r.card.status as keyof typeof CARD_STATUS_LABEL] ?? r.card.status}.`}
          </p>
        ) : (
          <Button size="sm" variant="secondary" className="mt-2" onClick={() => onUseForStamp(r.code)}>
            Give this stamp to a customer
          </Button>
        )}
      </div>
    );
  return (
    <div className="rounded-lg border border-line p-3">
      <p className="flex flex-wrap items-center gap-2 font-medium">
        Reward <span className="font-mono">{r.code}</span>
        {r.status === "won" ? <Badge color="warning">Not handed over yet</Badge> : <Badge color="success">Claimed</Badge>}
      </p>
      <p className="mt-1">
        {r.reward}
        {r.kind === "percent" ? ` (${Number(r.value)}% off coupon)` : r.kind === "fixed" ? ` (${formatBDT(r.value)} off coupon)` : ""}
      </p>
      <p className="text-ink-soft">
        {r.name ? `${r.name}, ` : ""}
        {r.phone} · won {formatDate(r.won_at)}
        {r.claimed_at && ` · claimed ${formatDate(r.claimed_at)}`}
      </p>
      {r.status === "won" && (
        <Button size="sm" className="mt-2" disabled={pending} onClick={() => onClaim(r.code)}>
          <CheckCircle2 className="size-4" /> Mark as handed over
        </Button>
      )}
    </div>
  );
}
