"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { collectStamp } from "@/app/(shop)/stamps/actions";
import { Button, Field, Input } from "@/components/ui";
import { STAMP_ERROR } from "@/lib/stamps";

export const CARD_KEY = "pg-stamp-card";
const PHONE_KEY = "pg-stamp-phone";

/** Phone number form that turns a scanned sticker into a stamp. usedMode: the sticker is used; only its owner gets their card back. */
export function StampCollect({ code, usedMode = false }: { code: string; usedMode?: boolean }) {
  const router = useRouter();
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

  useEffect(() => {
    try {
      // Remember the number on this phone so the next scan is one tap.
      setPhone(localStorage.getItem(PHONE_KEY) ?? "");
    } catch {}
  }, []);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    start(async () => {
      const r = await collectStamp(code, phone, name);
      try {
        if (r.ok || r.token) localStorage.setItem(PHONE_KEY, phone.trim());
        if (r.token) localStorage.setItem(CARD_KEY, r.token);
      } catch {}
      if (r.ok && r.token) return router.push(`/stamps/${r.token}?new=1`);
      if (r.token) {
        // Card full or reward waiting: show the card with the message.
        return router.push(`/stamps/${r.token}?msg=${r.error}`);
      }
      setError(r.error === "used" && usedMode ? "This sticker belongs to another number." : STAMP_ERROR[r.error ?? "invalid"]);
    });
  };

  return (
    <form onSubmit={submit} className={usedMode ? "mt-4 grid gap-3 text-left" : "grid gap-4 rounded-xl border border-line bg-white p-6"}>
      {usedMode && <p className="text-sm text-ink-soft">Is it yours? Enter your number to open your card.</p>}
      <Field label="Mobile number" error={error || undefined}>
        <Input value={phone} onChange={(e) => setPhone(e.target.value)} type="tel" inputMode="tel" autoComplete="tel" placeholder="01XXXXXXXXX" required />
      </Field>
      {!usedMode && (
        <Field label="Your name" hint="Optional">
          <Input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={60} />
        </Field>
      )}
      <Button type="submit" size={usedMode ? "md" : "lg"} disabled={pending}>
        {pending && <Loader2 className="size-4 animate-spin" />} {usedMode ? "Open my card" : "Collect my stamp"}
      </Button>
      {!usedMode && <p className="text-center text-xs text-ink-soft">Use the same number every time so all your stamps go on one card.</p>}
    </form>
  );
}
