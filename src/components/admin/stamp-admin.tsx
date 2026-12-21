"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { createBatch, deleteBatch, deleteReward, saveReward, saveStampSettings } from "@/app/admin/stamps/actions";
import { Badge, Button, Card, Checkbox, Field, Input, Select } from "@/components/ui";
import { REWARD_KIND_LABEL, WHEEL_COLORS } from "@/lib/stamps";
import type { StampRewardKind } from "@/lib/database.types";
import { formatBDT } from "@/lib/utils";

export function StampSettings({ enabled, needed }: { enabled: boolean; needed: number }) {
  const [v, setV] = useState({ enabled, needed: String(needed) });
  const [pending, start] = useTransition();
  return (
    <Card className="text-sm">
      <h2 className="font-semibold">Card setup</h2>
      <p className="mt-1 text-ink-soft">Everyone needs the same number of stamps. A full card unlocks one spin of the reward wheel.</p>
      <div className="mt-4 grid grid-cols-1 items-end gap-4 sm:grid-cols-[1fr_200px_auto]">
        <Checkbox label="Stamp cards are on" checked={v.enabled} onChange={(e) => setV({ ...v, enabled: e.target.checked })} />
        <Field label="Stamps for a full card">
          <Input type="number" min={1} max={50} value={v.needed} onChange={(e) => setV({ ...v, needed: e.target.value })} />
        </Field>
        <Button
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await saveStampSettings({ enabled: v.enabled, needed: Number(v.needed) });
              if (r.error) toast.error(r.error);
              else toast.success("Saved");
            })
          }
        >
          Save
        </Button>
      </div>
      <p className="mt-3 text-xs text-ink-soft">Changing the number only affects new cards; cards already started keep their target.</p>
    </Card>
  );
}

type Reward = { id: string; label: string; kind: StampRewardKind; value: number; weight: number; color: string | null; active: boolean };
const EMPTY = { label: "", kind: "gift" as StampRewardKind, value: "0", weight: "1", color: "", active: true };

export function RewardManager({ rewards }: { rewards: Reward[] }) {
  const [editing, setEditing] = useState<string | null>(null);
  const [v, setV] = useState(EMPTY);
  const [pending, start] = useTransition();
  const totalWeight = rewards.filter((r) => r.active).reduce((n, r) => n + r.weight, 0);

  const edit = (r?: Reward) => {
    setEditing(r?.id ?? "new");
    setV(r ? { label: r.label, kind: r.kind, value: String(r.value), weight: String(r.weight), color: r.color ?? "", active: r.active } : EMPTY);
  };
  const save = () =>
    start(async () => {
      const res = await saveReward({
        id: editing && editing !== "new" ? editing : undefined,
        label: v.label,
        kind: v.kind,
        value: Number(v.value) || 0,
        weight: Number(v.weight) || 0,
        color: v.color || null,
        active: v.active,
      });
      if (res.error) return void toast.error(res.error);
      toast.success("Reward saved");
      setEditing(null);
    });

  return (
    <Card className="text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Reward wheel</h2>
        <Button size="sm" variant="secondary" onClick={() => edit()}>
          <Plus className="size-4" /> Add reward
        </Button>
      </div>
      <p className="mt-1 text-ink-soft">
        The wheel picks one reward at random. &ldquo;Chance&rdquo; sets how often: a reward with chance 3 comes up three times as often as one with chance 1.
        Discounts become a one-time coupon (valid 60 days) that works at checkout.
      </p>

      <ul className="mt-4 divide-y divide-line">
        {rewards.map((r, i) => (
          <li key={r.id} className="flex flex-wrap items-center gap-3 py-2.5">
            <span className="size-4 shrink-0 rounded-full" style={{ background: r.color || WHEEL_COLORS[i % WHEEL_COLORS.length] }} aria-hidden />
            <span className="min-w-0 flex-1">
              <span className="font-medium">{r.label}</span>
              <span className="ml-2 text-xs text-ink-soft">
                {REWARD_KIND_LABEL[r.kind]}
                {r.kind === "percent" ? ` · ${r.value}%` : r.kind === "fixed" ? ` · ${formatBDT(r.value)}` : ""}
              </span>
            </span>
            {!r.active && <Badge color="neutral">Off</Badge>}
            <span className="text-xs text-ink-soft tabular-nums">
              chance {r.weight}
              {r.active && totalWeight > 0 ? ` (${Math.round((r.weight / totalWeight) * 100)}%)` : ""}
            </span>
            <button type="button" className="text-ink-soft hover:text-ink" onClick={() => edit(r)} aria-label={`Edit ${r.label}`}>
              <Pencil className="size-4" />
            </button>
            <button
              type="button"
              className="text-ink-soft hover:text-danger"
              aria-label={`Delete ${r.label}`}
              onClick={() =>
                confirm(`Delete "${r.label}"? Rewards already won keep their name.`) &&
                start(async () => {
                  const res = await deleteReward(r.id);
                  if (res.error) toast.error(res.error);
                })
              }
            >
              <Trash2 className="size-4" />
            </button>
          </li>
        ))}
        {!rewards.length && <li className="py-4 text-ink-soft">No rewards yet. Add a few, e.g. &ldquo;Free keychain&rdquo;, &ldquo;10% off&rdquo;, &ldquo;Tk 100 off&rdquo;.</li>}
      </ul>

      {editing && (
        <div className="mt-4 grid grid-cols-1 gap-3 rounded-lg border border-line bg-surface p-4 sm:grid-cols-2">
          <Field label="Reward name (shown on the wheel)">
            <Input value={v.label} onChange={(e) => setV({ ...v, label: e.target.value })} maxLength={60} placeholder="Free keychain" />
          </Field>
          <Field label="Type">
            <Select value={v.kind} onChange={(e) => setV({ ...v, kind: e.target.value as StampRewardKind })}>
              {(Object.keys(REWARD_KIND_LABEL) as StampRewardKind[]).map((k) => (
                <option key={k} value={k}>
                  {REWARD_KIND_LABEL[k]}
                </option>
              ))}
            </Select>
          </Field>
          {(v.kind === "percent" || v.kind === "fixed") && (
            <Field label={v.kind === "percent" ? "Percent off" : "Taka off"}>
              <Input type="number" min={1} value={v.value} onChange={(e) => setV({ ...v, value: e.target.value })} />
            </Field>
          )}
          <Field label="Chance" hint="0 = never picked">
            <Input type="number" min={0} max={1000} value={v.weight} onChange={(e) => setV({ ...v, weight: e.target.value })} />
          </Field>
          <Field label="Wheel colour" hint="Optional">
            <div className="flex items-center gap-2">
              <input type="color" value={v.color || "#7c3aed"} onChange={(e) => setV({ ...v, color: e.target.value })} className="h-10 w-14 cursor-pointer rounded border border-line" />
              {v.color && (
                <button type="button" className="text-xs text-ink-soft underline" onClick={() => setV({ ...v, color: "" })}>
                  Automatic
                </button>
              )}
            </div>
          </Field>
          <Checkbox label="On the wheel" checked={v.active} onChange={(e) => setV({ ...v, active: e.target.checked })} />
          <div className="flex gap-2 sm:col-span-2">
            <Button disabled={pending} onClick={save}>
              Save reward
            </Button>
            <Button variant="ghost" onClick={() => setEditing(null)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}

export function BatchCreator({ products }: { products: { id: string; name: string }[] }) {
  const router = useRouter();
  const [v, setV] = useState({ label: "", count: "50", productId: "" });
  const [pending, start] = useTransition();
  return (
    <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-[1fr_1fr_120px_auto]">
      <Field label="Batch name" hint="e.g. December stickers">
        <Input value={v.label} onChange={(e) => setV({ ...v, label: e.target.value })} maxLength={80} />
      </Field>
      <Field label="For product" hint="Optional">
        <Select value={v.productId} onChange={(e) => setV({ ...v, productId: e.target.value })}>
          <option value="">Any product</option>
          {products.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="How many">
        <Input type="number" min={1} max={1000} value={v.count} onChange={(e) => setV({ ...v, count: e.target.value })} />
      </Field>
      <Button
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await createBatch({ label: v.label, count: Number(v.count), productId: v.productId || null });
            if (r.error) return void toast.error(r.error);
            toast.success(`${v.count} QR codes made`);
            router.push(`/admin/stamps/print/${r.id}`);
          })
        }
      >
        {pending ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />} Make QR codes
      </Button>
    </div>
  );
}

export function DeleteBatchButton({ id }: { id: string }) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      className="text-ink-soft hover:text-danger disabled:opacity-50"
      aria-label="Delete batch"
      onClick={() =>
        confirm("Delete this batch? Its unused stickers stop working.") &&
        start(async () => {
          const r = await deleteBatch(id);
          if (r.error) toast.error(r.error);
          else toast.success("Batch deleted");
        })
      }
    >
      <Trash2 className="size-4" />
    </button>
  );
}
