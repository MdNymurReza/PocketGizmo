"use client";

import { useTransition } from "react";
import { MessageCircle, MessageSquareText, Phone, RotateCcw, X } from "lucide-react";
import { toast } from "sonner";
import { markAbandoned, sendAbandonedSms } from "@/app/admin/abandoned/actions";
import { Button } from "@/components/ui";

const btn = "inline-flex h-8 items-center gap-1.5 rounded-md border border-line bg-white px-2.5 text-xs font-medium hover:bg-surface disabled:opacity-50";

/** Call, WhatsApp, text or dismiss one abandoned checkout. */
export function AbandonedActions({
  id, phone, waText, smsSent, smsReady, dismissed,
}: { id: string; phone: string; waText: string; smsSent: boolean; smsReady: boolean; dismissed: boolean }) {
  const [pending, start] = useTransition();
  const digits = phone.replace(/\D/g, "").slice(-11);
  const contacted = () => void markAbandoned([id], "contacted");

  if (dismissed)
    return (
      <button type="button" className={btn} disabled={pending} onClick={() => start(async () => void (await markAbandoned([id], "reopen")))}>
        <RotateCcw className="size-3.5" /> Reopen
      </button>
    );

  return (
    <div className="flex flex-wrap justify-end gap-1.5">
      <a href={`tel:${digits}`} className={btn} onClick={contacted}>
        <Phone className="size-3.5" /> Call
      </a>
      <a href={`https://wa.me/88${digits}?text=${encodeURIComponent(waText)}`} target="_blank" rel="noopener noreferrer" className={btn} onClick={contacted}>
        <MessageCircle className="size-3.5" /> WhatsApp
      </a>
      {smsReady && (
        <button
          type="button"
          className={btn}
          disabled={pending || smsSent}
          title={smsSent ? "Already texted" : "Send one reminder SMS"}
          onClick={() =>
            start(async () => {
              const r = await sendAbandonedSms([id]);
              if (r.error) return void toast.error(r.error);
              if (r.sent) toast.success("Reminder sent");
              else toast.error("SMS failed: check the SMS log in Settings");
            })
          }
        >
          <MessageSquareText className="size-3.5" /> {smsSent ? "Texted" : "SMS"}
        </button>
      )}
      <button
        type="button"
        className={btn}
        disabled={pending}
        title="Not worth following up"
        onClick={() => start(async () => void (await markAbandoned([id], "dismissed")))}
      >
        <X className="size-3.5" /> Dismiss
      </button>
    </div>
  );
}

/** Text everyone on the list who hasn't had a reminder yet. */
export function AbandonedBulkSms({ ids }: { ids: string[] }) {
  const [pending, start] = useTransition();
  if (!ids.length) return null;
  return (
    <Button
      size="sm"
      variant="secondary"
      disabled={pending}
      onClick={() =>
        start(async () => {
          if (!confirm(`Send one reminder SMS to ${ids.length} shopper(s)?`)) return;
          const r = await sendAbandonedSms(ids);
          if (r.error) return void toast.error(r.error);
          toast.success(`${r.sent ?? 0} reminder(s) sent${r.failed ? `, ${r.failed} failed` : ""}`);
        })
      }
    >
      <MessageSquareText className="size-4" /> Text all ({ids.length})
    </Button>
  );
}
