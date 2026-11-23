import { PAYMENT_LABEL } from "@/lib/utils";

/** "Cash", "bKash", … for a counter sale's payment method. */
export const posMethodLabel = (m: string) => (m === "cash" ? "Cash" : (PAYMENT_LABEL[m] ?? m));
