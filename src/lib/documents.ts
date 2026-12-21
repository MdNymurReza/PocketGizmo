/** Receipts and invoices: one data shape for counter sales and online orders, and the designs to draw it. */
import type { Database } from "./database.types";
import type { TrackedOrder } from "./orders";
import { PAYMENT_STATUS_LABEL } from "./orders";
import { posMethodLabel } from "./pos";
import { PAYMENT_LABEL, variantLabel } from "./utils";

export type ReceiptTemplate = "classic" | "modern" | "compact";
export type InvoiceTemplate = "classic" | "modern" | "bold" | "minimal";

export const RECEIPT_TEMPLATES: { key: ReceiptTemplate; name: string; text: string }[] = [
  { key: "classic", name: "Classic", text: "Centred shop header, dashed lines, big total. The familiar supershop slip." },
  { key: "modern", name: "Modern", text: "Item table with columns, a solid total bar and a QR code to the digital receipt." },
  { key: "compact", name: "Compact", text: "Small and tight. Uses the least paper, good for busy days." },
];

export const INVOICE_TEMPLATES: { key: InvoiceTemplate; name: string; text: string }[] = [
  { key: "modern", name: "Modern", text: "Clean layout with a colour accent, totals in a highlighted card." },
  { key: "classic", name: "Classic", text: "Formal business invoice with boxed details and a ruled table." },
  { key: "bold", name: "Bold", text: "Full-width brand colour header. Eye-catching, great for gifts and shops." },
  { key: "minimal", name: "Minimal", text: "Black and white, lots of space. Saves ink and prints well anywhere." },
];

export type DocSettings = {
  storeName: string;
  phone: string | null;
  email: string | null;
  website: string;
  address: string | null;
  bin: string | null;
  receiptTemplate: ReceiptTemplate;
  receiptPaper: 58 | 80;
  receiptShowLogo: boolean;
  receiptShowQr: boolean;
  receiptFooter: string | null;
  invoiceTemplate: InvoiceTemplate;
  accent: string;
  terms: string | null;
  bkash: string | null;
  nagad: string | null;
  rocket: string | null;
};

export const DOC_SETTINGS_SELECT =
  "store_name, contact_phone, contact_email, business_address, business_bin, receipt_template, receipt_paper, receipt_show_logo, receipt_show_qr, receipt_footer, invoice_template, invoice_accent, invoice_terms, bkash_number, nagad_number, rocket_number" as const;

type SettingsRow = Pick<
  Database["public"]["Tables"]["settings"]["Row"],
  | "store_name"
  | "contact_phone"
  | "contact_email"
  | "business_address"
  | "business_bin"
  | "receipt_template"
  | "receipt_paper"
  | "receipt_show_logo"
  | "receipt_show_qr"
  | "receipt_footer"
  | "invoice_template"
  | "invoice_accent"
  | "invoice_terms"
  | "bkash_number"
  | "nagad_number"
  | "rocket_number"
>;

export const SITE_HOST = (process.env.NEXT_PUBLIC_SITE_URL ?? "").replace(/^https?:\/\//, "").replace(/\/$/, "");

export function docSettings(s: SettingsRow | null): DocSettings {
  return {
    storeName: s?.store_name || "PocketGizmo",
    phone: s?.contact_phone ?? null,
    email: s?.contact_email ?? null,
    website: SITE_HOST,
    address: s?.business_address?.trim() || null,
    bin: s?.business_bin?.trim() || null,
    receiptTemplate: (s?.receipt_template as ReceiptTemplate) ?? "classic",
    receiptPaper: s?.receipt_paper === 58 ? 58 : 80,
    receiptShowLogo: s?.receipt_show_logo ?? true,
    receiptShowQr: s?.receipt_show_qr ?? true,
    receiptFooter: s?.receipt_footer?.trim() || null,
    invoiceTemplate: (s?.invoice_template as InvoiceTemplate) ?? "modern",
    accent: /^#[0-9a-f]{6}$/i.test(s?.invoice_accent ?? "") ? s!.invoice_accent : "#7c3aed",
    terms: s?.invoice_terms?.trim() || null,
    bkash: s?.bkash_number ?? null,
    nagad: s?.nagad_number ?? null,
    rocket: s?.rocket_number ?? null,
  };
}

export type DocLine = { name: string; variant: string; details: string | null; qty: number; unit: number; total: number };

export type DocData = {
  kind: "sale" | "order";
  number: string;
  date: string;
  customer: { name: string; phone: string | null; address: string | null };
  lines: DocLine[];
  subtotal: number;
  /** Discounts and extras between subtotal and total; negative amounts are discounts. */
  adjustments: { label: string; amount: number }[];
  total: number;
  /** Already paid, and still to pay. */
  paid: number;
  due: number;
  payment: { method: string; status: string; reference: string | null };
  cash?: { received: number; change: number } | null;
  /** "VOIDED" / "CANCELLED" stamp. */
  void: string | null;
  note: string | null;
  pointsEarned: number;
  /** Where the QR code points: the customer's own copy. */
  link: string | null;
};

type PosSale = Database["public"]["Tables"]["pos_sales"]["Row"] & { pos_sale_items: Database["public"]["Tables"]["pos_sale_items"]["Row"][] };

export function docFromSale(s: PosSale, link: string | null): DocData {
  const total = Number(s.total);
  const adjustments = [
    Number(s.discount) > 0 ? { label: "Discount", amount: -Number(s.discount) } : null,
    s.points_used > 0 ? { label: `Points used (${s.points_used})`, amount: -s.points_used } : null,
  ].filter(Boolean) as DocData["adjustments"];
  return {
    kind: "sale",
    number: s.sale_number,
    date: s.created_at,
    customer: { name: s.customer_name, phone: s.customer_phone, address: s.customer_address },
    lines: s.pos_sale_items.map((it) => ({
      name: it.product_name,
      variant: variantLabel(it.variant_options as Record<string, string>),
      details: null,
      qty: it.quantity,
      unit: Number(it.unit_price),
      total: Number(it.line_total),
    })),
    subtotal: Number(s.subtotal),
    adjustments,
    total,
    paid: s.status === "voided" ? 0 : total,
    due: 0,
    payment: { method: posMethodLabel(s.payment_method), status: s.status === "voided" ? "Voided" : "Paid", reference: s.trx_id },
    cash: s.cash_received != null ? { received: Number(s.cash_received), change: Math.max(0, Number(s.cash_received) - total) } : null,
    void: s.status === "voided" ? "VOIDED" : null,
    note: s.note ?? null,
    pointsEarned: s.status === "voided" ? 0 : s.points_earned,
    link,
  };
}

type FullOrder = Database["public"]["Tables"]["orders"]["Row"] & { order_items: Database["public"]["Tables"]["order_items"]["Row"][] };

/** Admin view of an order: full contact details. */
export function docFromOrder(o: FullOrder, link: string | null): DocData {
  return orderDoc(
    {
      order_number: o.order_number,
      created_at: o.created_at,
      status: o.status,
      payment_method: o.payment_method,
      payment_status: o.payment_status,
      subtotal: Number(o.subtotal),
      discount: Number(o.discount),
      shipping_fee: Number(o.shipping_fee),
      total: Number(o.total),
      advance_amount: Number(o.advance_amount),
      advance_status: o.advance_status as TrackedOrder["advance_status"],
      deal_name: o.deal_name,
      deal_discount: Number(o.deal_discount ?? 0),
      coupon_code: o.coupon_code,
      gift_fee: Number(o.gift_fee ?? 0),
      points_used: o.points_used ?? 0,
      points_discount: Number(o.points_discount ?? 0),
      trx_id: o.trx_id,
      note: o.note,
      items: o.order_items.map((it) => ({
        name: it.product_name,
        options: it.variant_options as Record<string, string>,
        unit_price: Number(it.unit_price),
        quantity: it.quantity,
        line_total: Number(it.line_total),
        details: it.details,
      })),
    },
    { name: o.customer_name, phone: o.customer_phone, address: [o.ship_line, o.ship_area, o.ship_district].filter(Boolean).join(", ") },
    link,
  );
}

/** Customer view of an order (from the tracking link): no phone or street address. */
export function docFromTracked(o: TrackedOrder, link: string | null): DocData {
  return orderDoc(
    { ...o, trx_id: null, note: null, items: o.items.map((it) => ({ ...it, options: it.options })) },
    { name: o.customer_name, phone: null, address: [o.ship_area, o.ship_district].filter(Boolean).join(", ") },
    link,
  );
}

type OrderLike = {
  order_number: string;
  created_at: string;
  status: string;
  payment_method: string;
  payment_status: TrackedOrder["payment_status"];
  subtotal: number;
  discount: number;
  shipping_fee: number;
  total: number;
  advance_amount: number;
  advance_status: TrackedOrder["advance_status"];
  deal_name?: string | null;
  deal_discount?: number;
  coupon_code?: string | null;
  gift_fee?: number;
  points_used?: number;
  points_discount?: number;
  trx_id: string | null;
  note: string | null;
  items: { name: string; options: Record<string, string>; unit_price: number; quantity: number; line_total: number; details?: string | null }[];
};

function orderDoc(o: OrderLike, customer: DocData["customer"], link: string | null): DocData {
  const total = Number(o.total);
  const adjustments = [
    Number(o.deal_discount ?? 0) > 0 ? { label: o.deal_name ? `Deal: ${o.deal_name}` : "Deal", amount: -Number(o.deal_discount) } : null,
    Number(o.discount) > 0 ? { label: o.coupon_code ? `Coupon ${o.coupon_code}` : "Discount", amount: -Number(o.discount) } : null,
    Number(o.points_discount ?? 0) > 0 ? { label: `Points used (${o.points_used ?? 0})`, amount: -Number(o.points_discount) } : null,
    Number(o.gift_fee ?? 0) > 0 ? { label: "Gift wrap", amount: Number(o.gift_fee) } : null,
    { label: Number(o.shipping_fee) > 0 ? "Delivery" : "Delivery (free)", amount: Number(o.shipping_fee) },
  ].filter(Boolean) as DocData["adjustments"];
  const paidAll = o.payment_status === "paid";
  const advance = o.advance_status === "verified" ? Number(o.advance_amount) : 0;
  const paid = paidAll ? total : advance;
  return {
    kind: "order",
    number: o.order_number,
    date: o.created_at,
    customer,
    lines: o.items.map((it) => ({
      name: it.name,
      variant: variantLabel(it.options),
      details: it.details?.trim() || null,
      qty: it.quantity,
      unit: Number(it.unit_price),
      total: Number(it.line_total),
    })),
    subtotal: Number(o.subtotal),
    adjustments,
    total,
    paid,
    due: o.status === "cancelled" ? 0 : Math.max(0, total - paid),
    payment: {
      method: o.payment_method === "cod" ? "Cash on delivery" : (PAYMENT_LABEL[o.payment_method] ?? o.payment_method),
      status: PAYMENT_STATUS_LABEL[o.payment_status] ?? o.payment_status,
      reference: o.trx_id,
    },
    cash: null,
    void: o.status === "cancelled" ? "CANCELLED" : null,
    note: o.note,
    pointsEarned: 0,
    link,
  };
}

/** Example document for the design previews in admin. */
export const SAMPLE_DOC: DocData = {
  kind: "sale",
  number: "POS-1024",
  date: "2026-12-21T09:41:00.000Z",
  customer: { name: "Samiha Rahman", phone: "01712345678", address: "House 12, Road 5, Dhanmondi, Dhaka" },
  lines: [
    { name: "Jeep Car", variant: "Red", details: null, qty: 2, unit: 229, total: 458 },
    { name: "Real Madrid Logo Keychain", variant: "", details: null, qty: 1, unit: 124, total: 124 },
    { name: "Name keychain", variant: "Two-colour layered", details: "Name: Samiha | Font: Wave", qty: 1, unit: 350, total: 350 },
  ],
  subtotal: 932,
  adjustments: [{ label: "Discount", amount: -32 }],
  total: 900,
  paid: 900,
  due: 0,
  payment: { method: "Cash", status: "Paid", reference: null },
  cash: { received: 1000, change: 100 },
  void: null,
  note: null,
  pointsEarned: 9,
  link: "https://example.com/receipt",
};

export const money = (n: number) => `৳${Math.round(n * 100) % 100 ? n.toFixed(2) : Math.round(n).toLocaleString("en-IN")}`;
export const docDate = (iso: string, time = true) =>
  new Date(iso).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    ...(time ? { hour: "numeric", minute: "2-digit" } : {}),
    timeZone: "Asia/Dhaka",
  });
