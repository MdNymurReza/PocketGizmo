import "server-only";
import { createHash } from "node:crypto";

/**
 * Facebook Conversions API: sends the purchase from the server too, so it counts even when an ad blocker
 * stops the Pixel. Facebook drops the duplicate because both use the order number as event ID.
 * Needs the Pixel ID (Settings) and FB_CAPI_TOKEN. Never throws.
 */
const sha = (v: string) => createHash("sha256").update(v.trim().toLowerCase()).digest("hex");

export async function capiPurchase(input: {
  pixelId: string | null;
  orderNumber: string;
  value: number;
  phone: string;
  email?: string | null;
  url: string;
  ip?: string | null;
  userAgent?: string | null;
  fbp?: string | null;
  fbc?: string | null;
  contentIds: string[];
}) {
  const token = process.env.FB_CAPI_TOKEN;
  if (!token || !input.pixelId || !/^\d{5,20}$/.test(input.pixelId)) return;
  const digits = input.phone.replace(/\D/g, "").slice(-11);
  const user_data: Record<string, unknown> = {
    ph: [sha(`88${digits}`)],
    country: [sha("bd")],
    client_ip_address: input.ip || undefined,
    client_user_agent: input.userAgent || undefined,
    fbp: input.fbp || undefined,
    fbc: input.fbc || undefined,
  };
  if (input.email) user_data.em = [sha(input.email)];
  try {
    const res = await fetch(`https://graph.facebook.com/v21.0/${input.pixelId}/events?access_token=${encodeURIComponent(token)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        data: [
          {
            event_name: "Purchase",
            event_time: Math.floor(Date.now() / 1000),
            event_id: input.orderNumber,
            action_source: "website",
            event_source_url: input.url,
            user_data,
            custom_data: { currency: "BDT", value: Math.round(input.value), order_id: input.orderNumber, content_ids: input.contentIds, content_type: "product" },
          },
        ],
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) console.error("Facebook CAPI", res.status, (await res.text()).slice(0, 300));
  } catch (e) {
    console.error("Facebook CAPI failed", e);
  }
}
