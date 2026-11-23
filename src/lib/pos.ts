import { PAYMENT_LABEL } from "@/lib/utils";

const SITE = (process.env.NEXT_PUBLIC_SITE_URL ?? "").replace(/\/$/, "");

/** A receipt link the customer can open without logging in. */
export const posReceiptLink = (id: string, token: string) => `${SITE}/api/pos-receipt/${id}?t=${token}&download=0`;

/** Opens WhatsApp with the receipt ready to send. Without a number, WhatsApp asks who to send it to. */
export function whatsappReceipt(o: { phone: string | null; store: string; number: string; total: number; link: string; points?: number | null }) {
  const lines = [
    `Thank you for shopping at ${o.store}!`,
    `Bill ${o.number}: Tk ${Math.round(o.total).toLocaleString("en-US")}`,
    o.points ? `Your points: ${o.points}` : "",
    `Receipt: ${o.link}`,
  ].filter(Boolean);
  const to = o.phone ? `88${o.phone.replace(/\D/g, "").slice(-11)}` : "";
  return `https://wa.me/${to}?text=${encodeURIComponent(lines.join("\n"))}`;
}

/** "Cash", "bKash", … for a counter sale's payment method. */
export const posMethodLabel = (m: string) => (m === "cash" ? "Cash" : (PAYMENT_LABEL[m] ?? m));
