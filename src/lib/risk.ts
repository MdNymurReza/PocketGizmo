/** How likely a customer is to accept a cash-on-delivery parcel, from their history with this shop. */

export type PhoneStats = {
  total: number;
  delivered: number;
  cancelled: number;
  returned: number;
  pos_count: number;
  blocked: boolean;
  block_reason: string | null;
};

export type RiskLevel = "blocked" | "risky" | "caution" | "new" | "trusted";

export type Risk = {
  level: RiskLevel;
  label: string;
  color: "danger" | "warning" | "neutral" | "success";
  /** Share of finished orders that were accepted (0–100), or null with no history. */
  rate: number | null;
  advice: string;
};

export const EMPTY_STATS: PhoneStats = { total: 1, delivered: 0, cancelled: 0, returned: 0, pos_count: 0, blocked: false, block_reason: null };

export function riskOf(s: PhoneStats): Risk {
  const good = s.delivered + s.pos_count;
  const bad = s.cancelled + s.returned;
  const rate = good + bad > 0 ? Math.round((good / (good + bad)) * 100) : null;

  if (s.blocked) return { level: "blocked", label: "Blocked", color: "danger", rate, advice: "This number is blocked from ordering online." };
  if (rate === null)
    return { level: "new", label: "New customer", color: "neutral", rate, advice: "First order from this number. For a big cash-on-delivery order, call to confirm first." };
  if (s.returned >= 2 || rate < 50)
    return { level: "risky", label: "Risky", color: "danger", rate, advice: "Many refused or cancelled parcels. Ask for an advance (delivery charge or full payment) before shipping." };
  if (s.returned === 1 || rate < 80)
    return { level: "caution", label: "Check first", color: "warning", rate, advice: "Has refused or cancelled before. Call to confirm before shipping." };
  return { level: "trusted", label: "Trusted", color: "success", rate, advice: "Good history: safe to ship." };
}
