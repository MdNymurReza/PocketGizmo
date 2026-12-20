import { NextResponse, type NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { createClient as createSupabase } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { orderMessage, sendSms, smsEnabledFor, type OrderForSms, type SmsSettings } from "@/lib/sms";

/**
 * Carrybee calls this when a parcel moves (picked, delivered, returned...).
 * Paste https://<your-site>/api/webhooks/carrybee in Carrybee's webhook settings, with the key from
 * Admin → Settings → Carrybee as the webhook secret (or add ?key=<key> to the URL).
 */

type Payload = {
  event?: string;
  consignment_id?: string | number;
  merchant_order_id?: string | number;
  reason?: string;
  collected_amount?: number | string;
};

type HookResult = {
  found: boolean;
  changed?: boolean;
  sms_event?: "delivered";
  sms_sent?: boolean;
  order?: OrderForSms;
  settings?: SmsSettings;
};

const db = () =>
  createSupabase<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

const str = (v: unknown, max = 100) => (v === undefined || v === null || v === "" ? null : String(v).trim().slice(0, max));

export async function POST(req: NextRequest) {
  const key = req.headers.get("x-carrybee-webhook-signature") ?? req.nextUrl.searchParams.get("key") ?? "";
  if (key.length < 32) return NextResponse.json({ error: "invalid_signature" }, { status: 401 });

  let body: Payload;
  try {
    body = (await req.json()) as Payload;
  } catch {
    return NextResponse.json({ error: "invalid_payload" }, { status: 400 });
  }
  const event = str(body.event, 60);
  if (!event) return NextResponse.json({ error: "invalid_payload" }, { status: 400 });

  const amount = Number(body.collected_amount);
  const supabase = db();
  const { data, error } = await supabase.rpc("carrybee_webhook", {
    p_key: key,
    p_event: event,
    p_consignment: str(body.consignment_id),
    p_merchant_order: str(body.merchant_order_id),
    p_reason: str(body.reason, 300),
    p_amount: Number.isFinite(amount) && body.collected_amount !== undefined ? amount : null,
  });
  if (error) {
    if (/forbidden/.test(error.message)) return NextResponse.json({ error: "invalid_signature" }, { status: 401 });
    console.error("Carrybee webhook failed", error.message);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }

  const r = data as unknown as HookResult;
  if (r.changed) {
    revalidatePath("/admin/orders");
    revalidatePath("/admin");
    if (r.order) revalidatePath(`/admin/orders/${r.order.id}`);
  }

  // Text the customer, once per event, if that SMS is switched on.
  if (r.sms_event && !r.sms_sent && r.order && r.settings && smsEnabledFor(r.settings, r.sms_event)) {
    const message = orderMessage(r.sms_event, r.order, r.settings);
    const sent = await sendSms(r.order.customer_phone, message);
    await supabase.rpc("webhook_log_sms", {
      p_key: key,
      p_order: r.order.id,
      p_phone: r.order.customer_phone,
      p_event: r.sms_event,
      p_message: message,
      p_ok: sent.ok,
      p_error: sent.error ?? "",
    });
  }

  return NextResponse.json(
    { status: r.found ? "processed" : "order_not_found" },
    { status: 200, headers: { "X-Carrybee-Webhook-Integration-Secret": key } },
  );
}

/** Lets you (or Carrybee) check the address is reachable. */
export function GET() {
  return NextResponse.json({ ok: true, hint: "Carrybee sends parcel updates here with POST." });
}
