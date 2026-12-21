"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { saveNameKeychain } from "@/app/admin/name-keychain/actions";
import { Button, Card, Checkbox, Field, Input } from "@/components/ui";

export function NameKeychainSettings({ initial }: { initial: { active: boolean; single: number; layered: number; layeredOn: boolean } }) {
  const [v, setV] = useState(initial);
  const [pending, start] = useTransition();
  const save = () =>
    start(async () => {
      const r = await saveNameKeychain(v);
      if (r.error) toast.error(r.error);
      else toast.success(v.active ? "Saved. The maker is live." : "Saved. The maker is off.");
    });

  return (
    <Card className="grid gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold">Maker settings</h2>
          <p className="text-sm text-ink-soft">Customers see these prices on the maker page and pay them at checkout.</p>
        </div>
        <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium">
          <input type="checkbox" className="peer sr-only" checked={v.active} onChange={(e) => setV({ ...v, active: e.target.checked })} />
          <span className="relative h-6 w-11 rounded-full bg-surface-2 transition-colors peer-checked:bg-success after:absolute after:top-0.5 after:left-0.5 after:size-5 after:rounded-full after:bg-white after:shadow after:transition-transform peer-checked:after:translate-x-5" />
          {v.active ? "Live on the website" : "Off"}
        </label>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Single colour price (৳)">
          <Input type="number" inputMode="numeric" min={1} value={v.single || ""} onChange={(e) => setV({ ...v, single: Number(e.target.value) })} />
        </Field>
        <Field label="Two-colour layered price (৳)" hint="Letters in one colour on a base of another.">
          <Input type="number" inputMode="numeric" min={1} value={v.layered || ""} onChange={(e) => setV({ ...v, layered: Number(e.target.value) })} disabled={!v.layeredOn} />
        </Field>
      </div>
      <Checkbox label="Offer the two-colour layered style" checked={v.layeredOn} onChange={(e) => setV({ ...v, layeredOn: e.target.checked })} />
      <div>
        <Button onClick={save} disabled={pending}>
          {pending ? "Saving…" : "Save"}
        </Button>
      </div>
    </Card>
  );
}
