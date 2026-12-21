import { Noto_Sans_Bengali } from "next/font/google";

/** Geist has no ৳ glyph; this supplies a full-size one (and any Bangla text) on receipts and invoices. */
export const bnFont = Noto_Sans_Bengali({ subsets: ["bengali"], weight: ["400", "600", "700"], variable: "--font-bn", display: "swap" });
