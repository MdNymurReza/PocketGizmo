import type { StampCardStatus, StampRewardKind } from "@/lib/database.types";

export type StampResult = {
  ok: boolean;
  error?: "invalid" | "used" | "card_full" | "claim_first" | "disabled" | "phone";
  token?: string | null;
  stamps?: number;
  needed?: number;
  status?: StampCardStatus;
  same_phone?: boolean;
};

export type StampCardView = {
  name: string | null;
  phone_tail: string;
  stamps: number;
  needed: number;
  status: StampCardStatus;
  reward_label: string | null;
  reward_kind: StampRewardKind | null;
  reward_value: number | null;
  claim_code: string | null;
  won_at: string | null;
  claimed_at: string | null;
  created_at: string;
  store_name: string;
  whatsapp: string | null;
  rewards: { id: string; label: string; color: string | null }[];
  past: { reward_label: string | null; won_at: string; status: StampCardStatus }[];
};

export type SpinResult = { reward_id: string; label: string; kind: StampRewardKind; value: number; claim_code: string | null; again?: boolean };

export const STAMP_ERROR: Record<NonNullable<StampResult["error"]>, string> = {
  invalid: "This QR code isn't valid. Check you scanned the PocketGizmo sticker.",
  used: "This code has already been used.",
  card_full: "Your card is full! Spin the wheel first, then scan this code again to start your next card.",
  claim_first: "Claim your reward first, then scan this code again to start a new card.",
  disabled: "Stamp cards are paused right now.",
  phone: "Enter a valid mobile number (01XXXXXXXXX).",
};

export const REWARD_KIND_LABEL: Record<StampRewardKind, string> = {
  gift: "Gift (hand over in person)",
  percent: "% off (coupon)",
  fixed: "Taka off (coupon)",
  none: "No prize (try again)",
};

export const CARD_STATUS_LABEL: Record<StampCardStatus, string> = {
  collecting: "Collecting",
  ready: "Ready to spin",
  won: "Reward to claim",
  claimed: "Done",
};
export const CARD_STATUS_COLOR = { collecting: "neutral", ready: "accent", won: "warning", claimed: "success" } as const;

/** Wheel colours used when a reward has none. */
export const WHEEL_COLORS = ["#7c3aed", "#f59e0b", "#10b981", "#ef4444", "#3b82f6", "#ec4899", "#14b8a6", "#f97316"];

/** wa.me link for a BD number with a prefilled message. */
export function waLink(phone: string | null | undefined, text: string) {
  const d = (phone ?? "").replace(/\D/g, "").slice(-11);
  return /^01[3-9]\d{8}$/.test(d) ? `https://wa.me/88${d}?text=${encodeURIComponent(text)}` : null;
}

/** The QR sticker's address. */
export const stampPath = (code: string) => `/s/${code}`;
