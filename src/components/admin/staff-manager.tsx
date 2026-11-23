"use client";

import { useState } from "react";
import { UserMinus, UserPlus } from "lucide-react";
import { setStaff } from "@/app/admin/pos/actions";
import { Button, Card, Field, Input } from "@/components/ui";
import { useAction } from "@/lib/use-action";

export function StaffManager({ staff }: { staff: { id: string; email: string; full_name: string | null }[] }) {
  const [email, setEmail] = useState("");
  const { pending, run } = useAction();
  return (
    <div className="grid max-w-3xl gap-6">
      <Card className="grid gap-3 text-sm">
        <h2 className="font-semibold">Give someone counter access</h2>
        <p className="text-ink-soft">
          They can sell at the counter, see the sales they made and count the cash drawer. They can&apos;t see reports, other sales, orders or
          settings, change prices or stock by hand, or void a sale.
        </p>
        <ol className="list-decimal space-y-1 pl-5 text-ink-soft">
          <li>Ask them to sign up on the store with their own email.</li>
          <li>Enter that email here.</li>
          <li>They log in and go to <span className="font-mono">/admin/pos</span>.</li>
        </ol>
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => setStaff(email, true), "Counter access given", () => setEmail(""));
          }}
        >
          <Field label="Their email" className="min-w-60 flex-1">
            <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="off" />
          </Field>
          <Button type="submit" disabled={pending || !email.trim()}>
            <UserPlus className="size-4" /> Give access
          </Button>
        </form>
      </Card>

      <Card className="p-0">
        <h2 className="border-b border-line px-5 py-3 font-semibold">Staff ({staff.length})</h2>
        {staff.length ? (
          <ul className="divide-y divide-line">
            {staff.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
                <span className="min-w-0">
                  <span className="block truncate font-medium">{s.full_name || s.email}</span>
                  {s.full_name && <span className="block truncate text-xs text-ink-soft">{s.email}</span>}
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={pending}
                  onClick={() => confirm(`Remove counter access for ${s.email}?`) && run(() => setStaff(s.email, false), "Access removed")}
                >
                  <UserMinus className="size-4" /> Remove
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="p-5 text-sm text-ink-soft">No staff yet.</p>
        )}
      </Card>
    </div>
  );
}
