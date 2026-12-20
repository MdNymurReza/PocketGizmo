"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion, useAnimate } from "motion/react";
import { Check, Copy, Gift, Loader2, MessageCircle, PartyPopper, Stamp } from "lucide-react";
import { toast } from "sonner";
import { spinCard } from "@/app/(shop)/stamps/actions";
import { Button, ButtonLink } from "@/components/ui";
import { STAMP_ERROR, WHEEL_COLORS, waLink, type SpinResult, type StampCardView } from "@/lib/stamps";
import { cn, formatBDT } from "@/lib/utils";
import { CARD_KEY } from "./stamp-collect";

const rewardWords = (kind: string | null, value: number | null, label: string) =>
  kind === "percent" ? `${label} (${Number(value)}% off your next order)` : kind === "fixed" ? `${label} (${formatBDT(value ?? 0)} off your next order)` : label;

export function StampCard({ token, card, justStamped, message }: { token: string; card: StampCardView; justStamped: boolean; message?: string }) {
  const router = useRouter();
  const [won, setWon] = useState<SpinResult | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(CARD_KEY, token);
    } catch {}
  }, [token]);

  const status = won ? (won.kind === "none" ? "claimed" : "won") : card.status;
  const claimCode = won?.claim_code ?? card.claim_code;
  const rewardLabel = won?.label ?? card.reward_label;
  const rewardKind = won?.kind ?? card.reward_kind;
  const rewardValue = won?.value ?? card.reward_value;

  return (
    <div className="grid gap-6">
      <header className="text-center">
        <p className="text-sm text-ink-soft">{card.store_name} stamp card</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">{card.name ? `${card.name.split(" ")[0]}'s card` : "Your card"}</h1>
        <p className="text-xs text-ink-soft">Number ending …{card.phone_tail}</p>
      </header>

      {justStamped && card.status === "collecting" && (
        <motion.p initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} className="rounded-lg bg-success/10 px-4 py-3 text-center text-sm font-medium text-success">
          Stamp added! {card.needed - card.stamps} more to go.
        </motion.p>
      )}
      {message && (message === "card_full" || message === "claim_first") && (
        <p className="rounded-lg bg-warning/10 px-4 py-3 text-center text-sm text-warning">{STAMP_ERROR[message]}</p>
      )}

      <StampGrid stamps={card.stamps} needed={card.needed} animateLast={justStamped} />

      {status === "ready" && <Wheel token={token} rewards={card.rewards} onWon={(r) => { setWon(r); router.refresh(); }} />}

      {status === "won" && claimCode && rewardLabel && (
        <WonPanel store={card.store_name} whatsapp={card.whatsapp} label={rewardLabel} kind={rewardKind} value={rewardValue} code={claimCode} />
      )}

      {status === "claimed" && (
        <div className="rounded-xl border border-line bg-white p-5 text-center text-sm">
          {rewardKind === "none" ? (
            <p className="font-medium">No prize this time. Better luck on your next card!</p>
          ) : (
            <p className="font-medium">Reward claimed: {rewardLabel}. Enjoy!</p>
          )}
          <p className="mt-1 text-ink-soft">Scan the sticker on your next purchase to start a new card.</p>
        </div>
      )}

      {status === "collecting" && (
        <p className="text-center text-sm text-ink-soft">
          Scan the QR sticker on each product you buy. When all {card.needed} stamps are filled, you get to spin the wheel.
        </p>
      )}

      {card.past.length > 0 && (
        <section className="rounded-xl border border-line bg-white p-4 text-sm">
          <h2 className="font-medium">Earlier rewards</h2>
          <ul className="mt-2 grid gap-1 text-ink-soft">
            {card.past.map((p, i) => (
              <li key={i}>
                {p.reward_label} · {new Date(p.won_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}
              </li>
            ))}
          </ul>
        </section>
      )}

      <p className="text-center text-xs text-ink-soft">Bookmark this page: it&apos;s your private card link.</p>
    </div>
  );
}

function StampGrid({ stamps, needed, animateLast }: { stamps: number; needed: number; animateLast: boolean }) {
  const cols = needed <= 5 ? needed : needed <= 10 ? 5 : 6;
  return (
    <div className="rounded-2xl border border-line bg-white p-5">
      <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
        {Array.from({ length: needed }, (_, i) => {
          const filled = i < stamps;
          const last = animateLast && i === stamps - 1;
          return (
            <motion.div
              key={i}
              initial={last ? { scale: 2, rotate: -25, opacity: 0 } : false}
              animate={{ scale: 1, rotate: 0, opacity: 1 }}
              transition={{ type: "spring", stiffness: 300, damping: 18, delay: last ? 0.25 : 0 }}
              className={cn(
                "grid aspect-square place-items-center rounded-full border-2",
                filled ? "border-accent bg-accent text-white" : "border-dashed border-line text-ink-soft/40",
              )}
              aria-label={filled ? `Stamp ${i + 1} collected` : `Stamp ${i + 1} empty`}
            >
              {filled ? <Stamp className="size-1/2" /> : <span className="text-xs font-medium">{i + 1}</span>}
            </motion.div>
          );
        })}
      </div>
      <p className="mt-4 text-center text-sm font-medium">
        {stamps} of {needed} stamps
      </p>
    </div>
  );
}

function Wheel({ token, rewards, onWon }: { token: string; rewards: StampCardView["rewards"]; onWon: (r: SpinResult) => void }) {
  const [scope, animate] = useAnimate();
  const [pending, start] = useTransition();
  const [spun, setSpun] = useState(false);
  const n = Math.max(rewards.length, 1);
  const seg = 360 / n;
  const slices = useMemo(
    () =>
      rewards.map((r, i) => {
        const a0 = ((i * seg - 90) * Math.PI) / 180;
        const a1 = (((i + 1) * seg - 90) * Math.PI) / 180;
        const large = seg > 180 ? 1 : 0;
        const d = n === 1 ? "M100,100 m-98,0 a98,98 0 1,0 196,0 a98,98 0 1,0 -196,0" : `M100,100 L${100 + 98 * Math.cos(a0)},${100 + 98 * Math.sin(a0)} A98,98 0 ${large},1 ${100 + 98 * Math.cos(a1)},${100 + 98 * Math.sin(a1)} Z`;
        const mid = i * seg + seg / 2;
        return { ...r, d, mid, fill: r.color || WHEEL_COLORS[i % WHEEL_COLORS.length] };
      }),
    [rewards, seg, n],
  );

  const spin = () =>
    start(async () => {
      const res = await spinCard(token);
      if (res.error || !res.result) return void toast.error(res.error ?? "Couldn't spin");
      setSpun(true);
      const idx = Math.max(0, rewards.findIndex((r) => r.id === res.result!.reward_id));
      const jitter = (Math.random() - 0.5) * seg * 0.6;
      await animate(scope.current, { rotate: 360 * 6 + (360 - (idx * seg + seg / 2)) + jitter }, { duration: 4.5, ease: [0.15, 0.85, 0.25, 1] });
      onWon(res.result);
    });

  return (
    <div className="grid justify-items-center gap-4 rounded-2xl border border-accent/30 bg-accent/5 p-6">
      <p className="flex items-center gap-2 font-semibold">
        <PartyPopper className="size-5 text-accent" /> Your card is full. Spin for your reward!
      </p>
      <div className="relative size-72 max-w-full">
        <div className="absolute top-[-6px] left-1/2 z-10 -translate-x-1/2 border-x-[12px] border-t-[20px] border-x-transparent border-t-ink" aria-hidden />
        <svg ref={scope} viewBox="0 0 200 200" className="size-full drop-shadow-md" role="img" aria-label="Reward wheel">
          {slices.map((s) => (
            <g key={s.id}>
              <path d={s.d} fill={s.fill} stroke="#fff" strokeWidth="1.5" />
              <text
                x="100"
                y="30"
                transform={`rotate(${s.mid} 100 100)`}
                textAnchor="middle"
                className="fill-white text-[9px] font-semibold"
                style={{ paintOrder: "stroke", stroke: "rgba(0,0,0,.25)", strokeWidth: 2 }}
              >
                {s.label.length > 16 ? `${s.label.slice(0, 15)}…` : s.label}
              </text>
            </g>
          ))}
          <circle cx="100" cy="100" r="14" fill="#fff" stroke="#e5e5e5" />
        </svg>
      </div>
      <Button size="lg" onClick={spin} disabled={pending || spun || !rewards.length}>
        {pending ? <Loader2 className="size-4 animate-spin" /> : <Gift className="size-4" />} {spun ? "Spinning…" : "Spin the wheel"}
      </Button>
      {!rewards.length && <p className="text-sm text-ink-soft">Rewards are being set up. Please check back soon.</p>}
    </div>
  );
}

function WonPanel({ store, whatsapp, label, kind, value, code }: { store: string; whatsapp: string | null; label: string; kind: string | null; value: number | null; code: string }) {
  const [copied, setCopied] = useState(false);
  const wa = waLink(whatsapp, `Hi ${store}! I won "${label}" on my stamp card. My claim code: ${code}`);
  const coupon = kind === "percent" || kind === "fixed";
  return (
    <motion.div initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="rounded-2xl border border-success/30 bg-success/5 p-6 text-center">
      <p className="text-sm font-medium text-success">You won</p>
      <p className="mt-1 text-xl font-semibold">{rewardWords(kind, value, label)}</p>
      <p className="mt-4 text-xs text-ink-soft">Your claim code</p>
      <button
        type="button"
        onClick={() =>
          navigator.clipboard?.writeText(code).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          })
        }
        className="mt-1 inline-flex items-center gap-2 rounded-lg border-2 border-dashed border-ink/30 bg-white px-4 py-2 font-mono text-2xl font-bold tracking-widest"
      >
        {code} {copied ? <Check className="size-5 text-success" /> : <Copy className="size-5 text-ink-soft" />}
      </button>
      <div className="mt-5 grid gap-2">
        {coupon && (
          <ButtonLink href="/shop" variant="accent">
            Use it as a coupon at checkout
          </ButtonLink>
        )}
        {wa && (
          <a href={wa} target="_blank" rel="noopener noreferrer" className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-[#25D366] px-4 font-medium text-white hover:opacity-90">
            <MessageCircle className="size-4" /> Send the code on WhatsApp
          </a>
        )}
      </div>
      <p className="mt-4 text-xs text-ink-soft">
        {coupon ? "Paste the code in the coupon box at checkout, or send it to us." : "Send the code to us on WhatsApp or show it at our stall to collect your gift."} Your next
        card starts once the reward is claimed.
      </p>
    </motion.div>
  );
}

/** /stamps without a link: open the card saved on this phone. */
export function StampCardFinder() {
  const router = useRouter();
  const [none, setNone] = useState(false);
  useEffect(() => {
    let saved: string | null = null;
    try {
      saved = localStorage.getItem(CARD_KEY);
    } catch {}
    if (saved) router.replace(`/stamps/${saved}`);
    else setNone(true);
  }, [router]);
  if (!none) return <Loader2 className="mx-auto size-6 animate-spin text-ink-soft" />;
  return (
    <div>
      <span className="mx-auto grid size-14 place-items-center rounded-full bg-accent/10 text-accent">
        <Stamp className="size-7" />
      </span>
      <h1 className="mt-4 text-2xl font-semibold tracking-tight">Stamp card</h1>
      <p className="mt-2 text-ink-soft">
        Scan the QR sticker on any product you bought from us to get a stamp. Your card opens right after. Already have a card on another phone? Scan
        any new sticker with the same number to open it here.
      </p>
      <Link href="/shop" className="mt-6 inline-block text-sm text-accent hover:underline">
        Browse the shop
      </Link>
    </div>
  );
}
