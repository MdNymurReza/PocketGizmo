"use client";

import { MessageCircle, MessageSquareText, Undo2 } from "lucide-react";
import { sendPosSms, voidPosSale } from "@/app/admin/pos/actions";
import { Button, Card } from "@/components/ui";
import { whatsappReceipt } from "@/lib/pos";
import { useAction } from "@/lib/use-action";

export function PosSaleActions({
  id,
  smsReady,
  canVoid,
  whatsapp,
}: {
  id: string;
  smsReady: boolean;
  canVoid: boolean;
  whatsapp: Parameters<typeof whatsappReceipt>[0];
}) {
  const { pending, run } = useAction();
  return (
    <Card className="grid gap-3 text-sm">
      <h2 className="font-semibold">Actions</h2>
      <a href={whatsappReceipt(whatsapp)} target="_blank" rel="noopener noreferrer" className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-[#25D366] font-medium text-white hover:brightness-95">
        <MessageCircle className="size-4" /> Send receipt on WhatsApp
      </a>
      {smsReady && (
        <Button variant="secondary" disabled={pending} onClick={() => run(() => sendPosSms(id), "Receipt sent by SMS")}>
          <MessageSquareText className="size-4" /> Send SMS receipt
        </Button>
      )}
      {canVoid ? (
        <Button
          variant="danger"
          disabled={pending}
          onClick={() => {
            const reason = prompt("Void this sale? The items go back into stock and any points are taken back.\n\nReason (e.g. returned, wrong item):");
            if (reason === null) return;
            run(() => voidPosSale(id, reason), "Sale voided, stock is back");
          }}
        >
          <Undo2 className="size-4" /> Void sale (return)
        </Button>
      ) : (
        <p className="text-xs text-ink-soft">For a return, ask the owner to void this sale.</p>
      )}
    </Card>
  );
}
