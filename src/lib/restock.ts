import type { RestockRow } from "@/lib/database.types";

export type RestockItem = RestockRow & { urgency: "out" | "urgent" | "soon" | "ok"; suggest: number };

/** Days of stock to aim for when suggesting how many to make. */
export const COVER_DAYS = 30;

/** Adds urgency and a "make N more" suggestion, most urgent first. */
export function restockPlan(rows: RestockRow[], soonDays = 14): RestockItem[] {
  return rows
    .map((r) => {
      const perDay = Number(r.per_day);
      const days = r.days_left === null ? null : Number(r.days_left);
      const urgency: RestockItem["urgency"] =
        r.stock <= 0 ? "out" : (days !== null && days <= 7) || r.stock <= r.low_stock_threshold ? "urgent" : days !== null && days <= soonDays ? "soon" : "ok";
      const target = Math.max(Math.ceil(perDay * COVER_DAYS), r.low_stock_threshold + 1);
      return { ...r, per_day: perDay, days_left: days, urgency, suggest: Math.max(0, target - r.stock) };
    })
    .sort((a, b) => {
      const rank = { out: 0, urgent: 1, soon: 2, ok: 3 };
      return rank[a.urgency] - rank[b.urgency] || (a.days_left ?? 9999) - (b.days_left ?? 9999) || b.sold - a.sold;
    });
}

export const URGENCY_LABEL = { out: "Sold out", urgent: "Restock now", soon: "Restock soon", ok: "OK" } as const;
export const URGENCY_COLOR = { out: "danger", urgent: "danger", soon: "warning", ok: "success" } as const;
