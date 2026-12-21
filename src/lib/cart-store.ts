"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import { fbTrack } from "@/lib/fb";
import type { NameDesign } from "./name-keychain";

export type CartItem = {
  variantId: string;
  productId: string;
  slug: string;
  name: string;
  options: Record<string, string>;
  image: string | null;
  price: number; // display only; the server re-prices at checkout
  stock: number;
  quantity: number;
  /** Optional note for this item, e.g. the name and number for a jersey. */
  details?: string;
  /** The product can be ordered past its stock. */
  preorder?: boolean;
  /** For pre-order items: how many are ready now (`stock` holds the higher order limit). */
  ready?: number;
  /** Set when one product can sit on several lines (e.g. a name keychain per name); otherwise lines are per variant. */
  lineId?: string;
  /** A name keychain designed on the maker. */
  design?: NameDesign;
};

/** The id cart actions use for a line. */
export const lineKey = (i: Pick<CartItem, "lineId" | "variantId">) => i.lineId ?? i.variantId;

/** How many of this line are printed after the order, because they aren't in stock. */
export const preorderCount = (i: Pick<CartItem, "preorder" | "ready" | "quantity">) =>
  i.preorder ? Math.max(0, i.quantity - Math.max(0, i.ready ?? 0)) : 0;

export const DETAILS_MAX = 300;
/** How many of a pre-order item one order can hold. */
export const PREORDER_MAX = 20;

type CartState = {
  items: CartItem[];
  add: (item: Omit<CartItem, "quantity">, qty?: number) => void;
  setQty: (key: string, qty: number) => void;
  setDetails: (key: string, details: string) => void;
  remove: (key: string) => void;
  clear: () => void;
  /** Apply fresh price/stock from the server. Returns names of items that changed or were removed. */
  sync: (fresh: Map<string, { price: number; stock: number; available: boolean; preorder: boolean }>) => string[];
};

export const useCart = create<CartState>()(
  persist(
    (set) => ({
      items: [],
      add: (item, qty = 1) => {
        fbTrack("AddToCart", { content_ids: [item.productId], content_name: item.name, content_type: "product", value: item.price * qty, currency: "BDT" });
        set((s) => {
          const key = lineKey(item);
          const existing = s.items.find((i) => lineKey(i) === key);
          if (existing) {
            return {
              items: s.items.map((i) =>
                lineKey(i) === key
                  ? { ...i, ...item, details: item.details || i.details, quantity: Math.min(i.quantity + qty, item.stock) }
                  : i,
              ),
            };
          }
          return { items: [...s.items, { ...item, quantity: Math.min(qty, item.stock) }] };
        });
      },
      setQty: (key, qty) =>
        set((s) => ({
          items: s.items
            .map((i) => (lineKey(i) === key ? { ...i, quantity: Math.max(0, Math.min(qty, i.stock)) } : i))
            .filter((i) => i.quantity > 0),
        })),
      setDetails: (key, details) =>
        set((s) => ({ items: s.items.map((i) => (lineKey(i) === key ? { ...i, details: details.slice(0, DETAILS_MAX) } : i)) })),
      remove: (key) => set((s) => ({ items: s.items.filter((i) => lineKey(i) !== key) })),
      clear: () => set({ items: [] }),
      sync: (fresh) => {
        const changed: string[] = [];
        set((s) => ({
          items: s.items.flatMap((i) => {
            const f = fresh.get(i.variantId);
            const stock = f?.preorder ? Math.max(f.stock, PREORDER_MAX) : (f?.stock ?? 0);
            if (!f || !f.available || stock <= 0) {
              changed.push(`${i.name} is no longer available`);
              return [];
            }
            const quantity = Math.min(i.quantity, stock);
            if (quantity < i.quantity) changed.push(`Only ${stock} of ${i.name} left, so we updated your cart`);
            if (f.price !== i.price) changed.push(`The price of ${i.name} changed`);
            return [{ ...i, price: f.price, stock, preorder: f.preorder || undefined, ready: f.preorder ? f.stock : undefined, quantity }];
          }),
        }));
        return changed;
      },
    }),
    { name: "pg-cart", version: 1 },
  ),
);

export const cartCount = (items: CartItem[]) => items.reduce((n, i) => n + i.quantity, 0);
export const cartSubtotal = (items: CartItem[]) => items.reduce((n, i) => n + i.price * i.quantity, 0);
