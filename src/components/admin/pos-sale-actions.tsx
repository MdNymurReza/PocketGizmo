"use client";

import { MessageSquareText, Undo2 } from "lucide-react";
import { sendPosSms, voidPosSale } from "@/app/admin/pos/actions";
import { Button, Card } from "@/components/ui";
import { useAction } from "@/lib/use-action";

export function PosSaleActions({ id, smsReady }: { id: string; smsReady: boolean }) {
  const { pending, run } = useAction();
  return (
    <Card className="grid gap-3 text-sm">
      <h2 className="font-semibold">Actions</h2>
      {smsReady && (
        <Button variant="secondary" disabled={pending} onClick={() => run(() => sendPosSms(id), "Receipt sent by SMS")}>
          <MessageSquareText className="size-4" /> Send SMS receipt
        </Button>
      )}
      <Button
        variant="danger"
        disabled={pending}
        onClick={() => {
          const reason = prompt("Void this sale? The items go back into stock.\n\nReason (e.g. returned, wrong item):");
          if (reason === null) return;
          run(() => voidPosSale(id, reason), "Sale voided, stock is back");
        }}
      >
        <Undo2 className="size-4" /> Void sale (return)
      </Button>
    </Card>
  );
}
