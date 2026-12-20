/** Facebook Pixel events from the browser. Does nothing when the Pixel isn't set up. */

type Fbq = (cmd: "track" | "init" | "trackCustom", name: string, params?: Record<string, unknown>, opts?: { eventID?: string }) => void;

export function fbTrack(event: "ViewContent" | "AddToCart" | "InitiateCheckout" | "Purchase" | "PageView", params?: Record<string, unknown>, eventId?: string) {
  if (typeof window === "undefined") return;
  const fbq = (window as unknown as { fbq?: Fbq }).fbq;
  if (!fbq) return;
  try {
    fbq("track", event, params, eventId ? { eventID: eventId } : undefined);
  } catch {
    // Tracking must never break the shop.
  }
}
