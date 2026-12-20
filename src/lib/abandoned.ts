import "server-only";
import { siteUrl } from "@/lib/notify";
import type { DraftItem } from "@/lib/database.types";

/** The follow-up text (SMS or WhatsApp): what they left and a link back. */
export function reminderText(store: string, name: string | null, items: DraftItem[]) {
  const first = items[0];
  const what = first ? (items.length > 1 ? `${first.name} and ${items.length - 1} more` : first.name) : "your items";
  const link = items.length === 1 && first?.slug ? siteUrl(`/product/${first.slug}`) : siteUrl("/cart");
  return `${store}: Hi${name ? ` ${name.split(" ")[0]}` : ""}, you left ${what} at checkout. Order here: ${link}`;
}
