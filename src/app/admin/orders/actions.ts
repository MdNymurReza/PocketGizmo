"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/supabase/server";
import { amountDue, smsOrderEvent, type SmsEvent } from "@/lib/sms";
import { consignmentStatus, createConsignment, steadfastConfigured, STEADFAST_STATUS_LABEL } from "@/lib/steadfast";
import {
  addressDetails,
  bestMatch,
  cancelCarrybeeOrder,
  carrybeeConfigured,
  carrybeeStatus,
  createCarrybeeOrder,
  getAreas,
  getCities,
  getStores,
  getZones,
  type CbPlace,
} from "@/lib/carrybee";

type Admin = Awaited<ReturnType<typeof requireAdmin>>["supabase"];

const SMS_FOR_STATUS: Partial<Record<string, SmsEvent>> = { confirmed: "confirmed", shipped: "shipped", delivered: "delivered", cancelled: "cancelled" };

/** Texts the customer after the response is sent, so buttons stay fast. */
function textCustomer(supabase: Admin, id: string, status: string) {
  const event = SMS_FOR_STATUS[status];
  if (event) after(() => smsOrderEvent(supabase, id, event));
}

type Result = { error?: string };

const fail = (e: unknown): Result => ({ error: e instanceof Error ? e.message : String(e) });

function refresh(id: string) {
  revalidatePath("/admin/orders");
  revalidatePath(`/admin/orders/${id}`);
  revalidatePath("/admin");
  revalidatePath("/admin/inventory");
}

const statusSchema = z.object({
  id: z.uuid(),
  status: z.enum(["pending", "confirmed", "printing", "shipped", "delivered", "cancelled"]),
  note: z.string().max(300).default(""),
});

export async function setOrderStatus(input: z.input<typeof statusSchema>): Promise<Result> {
  try {
    const { supabase } = await requireAdmin();
    const { id, status, note } = statusSchema.parse(input);
    const { error } = await supabase.rpc("admin_set_order_status", { p_order: id, p_status: status, p_note: note });
    if (error) return { error: error.message };
    // Cash on delivery is collected on delivery.
    if (status === "delivered") {
      await supabase.from("orders").update({ payment_status: "paid" }).eq("id", id).eq("payment_method", "cod");
    }
    textCustomer(supabase, id, status);
    refresh(id);
    return {};
  } catch (e) {
    return fail(e);
  }
}

export async function setPaymentStatus(id: string, verdict: "paid" | "rejected" | "refunded"): Promise<Result> {
  try {
    const { supabase } = await requireAdmin();
    const { data: order, error: readErr } = await supabase.from("orders").select("status, payment_status").eq("id", id).single();
    if (readErr) return { error: readErr.message };
    const { error } = await supabase.from("orders").update({ payment_status: verdict }).eq("id", id);
    if (error) return { error: error.message };
    // A verified payment confirms a pending order automatically.
    if (verdict === "paid" && order.status === "pending") {
      const { error: e } = await supabase.rpc("admin_set_order_status", { p_order: id, p_status: "confirmed", p_note: "Payment verified" });
      if (!e) textCustomer(supabase, id, "confirmed");
    }
    refresh(id);
    return {};
  } catch (e) {
    return fail(e);
  }
}

const shippingSchema = z.object({
  id: z.uuid(),
  courier: z.string().trim().max(60),
  tracking_code: z.string().trim().max(80),
  markShipped: z.boolean().default(false),
});

export async function saveShipping(input: z.input<typeof shippingSchema>): Promise<Result> {
  try {
    const { supabase } = await requireAdmin();
    const { id, courier, tracking_code, markShipped } = shippingSchema.parse(input);
    const { error } = await supabase
      .from("orders")
      .update({ courier: courier || null, tracking_code: tracking_code || null })
      .eq("id", id);
    if (error) return { error: error.message };
    if (markShipped) {
      const note = courier ? `Handed to ${courier}${tracking_code ? ` (${tracking_code})` : ""}` : "";
      const { error: e } = await supabase.rpc("admin_set_order_status", { p_order: id, p_status: "shipped", p_note: note });
      if (e) return { error: e.message };
      textCustomer(supabase, id, "shipped");
    }
    refresh(id);
    return {};
  } catch (e) {
    return fail(e);
  }
}

export async function setAdvanceStatus(id: string, verdict: "verified" | "rejected"): Promise<Result> {
  try {
    const { supabase } = await requireAdmin();
    const { data: order, error: readErr } = await supabase.from("orders").select("status, advance_status").eq("id", id).single();
    if (readErr) return { error: readErr.message };
    if (order.advance_status === "none") return { error: "This order has no advance payment" };
    const { error } = await supabase.from("orders").update({ advance_status: verdict }).eq("id", id);
    if (error) return { error: error.message };
    // A received delivery charge confirms a pending COD order automatically.
    if (verdict === "verified" && order.status === "pending") {
      const { error: e } = await supabase.rpc("admin_set_order_status", { p_order: id, p_status: "confirmed", p_note: "Delivery charge received" });
      if (!e) textCustomer(supabase, id, "confirmed");
    }
    refresh(id);
    return {};
  } catch (e) {
    return fail(e);
  }
}

const blockSchema = z.object({
  phone: z.string().trim().min(10),
  reason: z.string().trim().max(200).default(""),
  orderId: z.uuid().optional(),
});

/** Block or unblock a phone number from placing online orders. */
export async function setPhoneBlocked(input: z.input<typeof blockSchema>, blocked: boolean): Promise<Result> {
  try {
    const { supabase, user } = await requireAdmin();
    const { phone, reason, orderId } = blockSchema.parse(input);
    const key = phone.replace(/\D/g, "").slice(-10);
    if (key.length !== 10) return { error: "Invalid phone number" };
    const { error } = blocked
      ? await supabase.from("blocked_phones").upsert({ phone: key, reason: reason || null, created_by: user?.id ?? null })
      : await supabase.from("blocked_phones").delete().eq("phone", key);
    if (error) return { error: error.message };
    if (orderId) refresh(orderId);
    revalidatePath("/admin/orders");
    return {};
  } catch (e) {
    return fail(e);
  }
}

/** Books the parcel with Steadfast, saves the tracking code and marks the order as shipped. */
export async function bookSteadfast(id: string): Promise<Result & { tracking?: string; cod?: number }> {
  try {
    const { supabase } = await requireAdmin();
    if (!z.uuid().safeParse(id).success) return { error: "Invalid order" };
    if (!steadfastConfigured()) return { error: "Steadfast is not set up: add STEADFAST_API_KEY and STEADFAST_SECRET_KEY" };
    const { data: o, error } = await supabase
      .from("orders")
      .select("id, order_number, status, customer_name, customer_phone, ship_line, ship_area, ship_district, note, total, payment_status, advance_amount, advance_status, consignment_id, gift_wrap, order_items(product_name, quantity)")
      .eq("id", id)
      .single();
    if (error) return { error: error.message };
    if (o.consignment_id) return { error: "This order is already booked with Steadfast" };
    if (!["confirmed", "printing", "shipped"].includes(o.status)) return { error: "Confirm the order before booking a courier" };

    const cod = amountDue(o);
    const items = o.order_items.map((i) => `${i.product_name} x${i.quantity}`).join(", ");
    const consignment = await createConsignment({
      invoice: o.order_number,
      recipient_name: o.customer_name.slice(0, 100),
      recipient_phone: o.customer_phone,
      recipient_address: `${o.ship_line}, ${o.ship_area}, ${o.ship_district}`.slice(0, 250),
      cod_amount: cod,
      item_description: items.slice(0, 200),
      note: [o.gift_wrap ? "Gift wrapped" : "", o.note ?? ""].filter(Boolean).join(". ").slice(0, 200) || undefined,
    });

    const { error: upErr } = await supabase
      .from("orders")
      .update({ courier: "Steadfast", tracking_code: consignment.tracking_code, consignment_id: String(consignment.consignment_id) })
      .eq("id", id);
    if (upErr) return { error: `Booked (tracking ${consignment.tracking_code}) but couldn't save it: ${upErr.message}` };
    if (o.status !== "shipped") {
      const { error: e } = await supabase.rpc("admin_set_order_status", {
        p_order: id,
        p_status: "shipped",
        p_note: `Handed to Steadfast (${consignment.tracking_code})`,
      });
      if (!e) textCustomer(supabase, id, "shipped");
    }
    refresh(id);
    return { tracking: consignment.tracking_code, cod };
  } catch (e) {
    return fail(e);
  }
}

/** Asks Steadfast where the parcel is; marks the order delivered when Steadfast says so. */
export async function refreshCourierStatus(id: string): Promise<Result & { label?: string; delivered?: boolean }> {
  try {
    const { supabase } = await requireAdmin();
    if (!z.uuid().safeParse(id).success) return { error: "Invalid order" };
    const { data: o, error } = await supabase.from("orders").select("status, consignment_id, courier").eq("id", id).single();
    if (error) return { error: error.message };
    if (!o.consignment_id) return { error: "This order isn't booked with a courier" };
    if (o.courier === "Carrybee") return checkCarrybee(supabase, id, o.status, o.consignment_id);
    if (!steadfastConfigured()) return { error: "Steadfast is not set up" };
    const status = await consignmentStatus(o.consignment_id);
    const label = STEADFAST_STATUS_LABEL[status] ?? status;
    // A partial delivery means some items came back and less cash was collected: the admin settles that by hand.
    if (status === "partial_delivered") return { label: `${label}. Check what was returned, then update the order yourself.` };
    if (status === "delivered" && o.status === "shipped") {
      const { error: e } = await supabase.rpc("admin_set_order_status", { p_order: id, p_status: "delivered", p_note: `Steadfast: ${label}` });
      if (e) return { error: e.message };
      await supabase.from("orders").update({ payment_status: "paid" }).eq("id", id).eq("payment_method", "cod");
      textCustomer(supabase, id, "delivered");
      refresh(id);
      return { label, delivered: true };
    }
    return { label };
  } catch (e) {
    return fail(e);
  }
}

// ------------------------------------------------------------------ Carrybee

async function checkCarrybee(supabase: Admin, id: string, orderStatus: string, consignmentId: string): Promise<Result & { label?: string; delivered?: boolean }> {
  if (!carrybeeConfigured()) return { error: "Carrybee is not set up" };
  const st = await carrybeeStatus(consignmentId);
  if (st.partial) return { label: `${st.label}. Check what was returned, then update the order yourself.` };
  if (st.returned) return { label: `${st.label}. The parcel is coming back: cancel or re-send the order yourself.` };
  if (st.delivered && orderStatus === "shipped") {
    const { error: e } = await supabase.rpc("admin_set_order_status", { p_order: id, p_status: "delivered", p_note: `Carrybee: ${st.label}` });
    if (e) return { error: e.message };
    await supabase.from("orders").update({ payment_status: "paid" }).eq("id", id).eq("payment_method", "cod");
    textCustomer(supabase, id, "delivered");
    refresh(id);
    return { label: st.label, delivered: true };
  }
  return { label: st.label };
}

/** Carrybee's cities, a city's zones, or a zone's areas, for the booking dropdowns. */
export async function carrybeePlaces(input: { cityId?: number; zoneId?: number }): Promise<Result & { places?: CbPlace[] }> {
  try {
    await requireAdmin();
    if (!carrybeeConfigured()) return { error: "Carrybee is not set up" };
    const places = input.cityId && input.zoneId ? await getAreas(input.cityId, input.zoneId) : input.cityId ? await getZones(input.cityId) : await getCities();
    return { places: places.sort((a, b) => a.name.localeCompare(b.name)) };
  } catch (e) {
    return fail(e);
  }
}

type ShipTo = { ship_line: string; ship_area: string; ship_district: string };

/** Carrybee's city / zone (and area if known) for an address: Carrybee's own address lookup, then name matching. */
async function suggestPlaces(o: ShipTo, cities: CbPlace[], zoneCache?: Map<number, CbPlace[]>) {
  let { city_id, zone_id, area_id } = await addressDetails(`${o.ship_line}, ${o.ship_area}, ${o.ship_district}`).catch(() => ({}) as { city_id?: number; zone_id?: number; area_id?: number });
  if (!city_id || !cities.some((c) => c.id === city_id)) {
    city_id = bestMatch(cities, o.ship_district)?.id;
    zone_id = undefined;
    area_id = undefined;
  }
  let zones: CbPlace[] = [];
  if (city_id) {
    zones = zoneCache?.get(city_id) ?? (await getZones(city_id)).sort((a, b) => a.name.localeCompare(b.name));
    zoneCache?.set(city_id, zones);
  }
  if (city_id && (!zone_id || !zones.some((z) => z.id === zone_id))) {
    zone_id = bestMatch(zones, o.ship_area)?.id;
    area_id = undefined;
  }
  return { city_id, zone_id, area_id, zones };
}

/** Works out Carrybee's city / zone for the order's address, so the admin usually just presses Book. */
export async function carrybeeSuggest(id: string): Promise<Result & { city_id?: number; zone_id?: number; area_id?: number; cities?: CbPlace[]; zones?: CbPlace[] }> {
  try {
    const { supabase } = await requireAdmin();
    if (!carrybeeConfigured()) return { error: "Carrybee is not set up" };
    const { data: o, error } = await supabase.from("orders").select("ship_line, ship_area, ship_district").eq("id", id).single();
    if (error) return { error: error.message };
    const cities = (await getCities()).sort((a, b) => a.name.localeCompare(b.name));
    const { city_id, zone_id, area_id, zones } = await suggestPlaces(o, cities);
    return { city_id, zone_id, area_id, cities, zones };
  } catch (e) {
    return fail(e);
  }
}

const carrybeeSchema = z.object({
  id: z.uuid(),
  city_id: z.number().int().positive("Pick the city"),
  zone_id: z.number().int().positive("Pick the zone / thana"),
  area_id: z.number().int().positive().optional(),
  weight: z.number().int().min(1).max(25000),
  express: z.boolean().default(false),
});

type BookInput = z.infer<typeof carrybeeSchema>;

/** Books one order with Carrybee (keys already checked), saves the consignment and marks it shipped. */
async function bookCarrybeeCore(supabase: Admin, p: BookInput): Promise<Result & { tracking?: string; cod?: number }> {
  const { data: o, error } = await supabase
    .from("orders")
    .select("id, order_number, status, customer_name, customer_phone, ship_line, ship_area, ship_district, note, total, payment_status, advance_amount, advance_status, consignment_id, gift_wrap, order_items(product_name, quantity)")
    .eq("id", p.id)
    .single();
  if (error) return { error: error.message };
  if (o.consignment_id) return { error: "This order is already booked with a courier" };
  if (!["confirmed", "printing", "shipped"].includes(o.status)) return { error: "Confirm the order before booking a courier" };

  const cod = amountDue(o);
  const phone = o.customer_phone.replace(/\D/g, "").slice(-11);
  const booked = await createCarrybeeOrder({
    merchant_order_id: o.order_number,
    recipient_name: o.customer_name.slice(0, 100),
    recipient_phone: phone,
    recipient_address: `${o.ship_line}, ${o.ship_area}, ${o.ship_district}`.slice(0, 250),
    city_id: p.city_id,
    zone_id: p.zone_id,
    area_id: p.area_id,
    item_weight: p.weight,
    item_quantity: Math.max(1, o.order_items.reduce((n, i) => n + i.quantity, 0)),
    collectable_amount: cod,
    product_description: o.order_items.map((i) => `${i.product_name} x${i.quantity}`).join(", ").slice(0, 200),
    special_instruction: [o.gift_wrap ? "Gift wrapped" : "", o.note ?? ""].filter(Boolean).join(". ").slice(0, 200) || undefined,
    delivery_type: p.express ? 2 : 1,
  });

  const { error: upErr } = await supabase
    .from("orders")
    .update({ courier: "Carrybee", tracking_code: booked.consignment_id, consignment_id: booked.consignment_id })
    .eq("id", p.id);
  if (upErr) return { error: `Booked (consignment ${booked.consignment_id}) but couldn't save it: ${upErr.message}` };
  if (o.status !== "shipped") {
    const { error: e } = await supabase.rpc("admin_set_order_status", { p_order: p.id, p_status: "shipped", p_note: `Handed to Carrybee (${booked.consignment_id})` });
    if (!e) textCustomer(supabase, p.id, "shipped");
  }
  return { tracking: booked.consignment_id, cod };
}

/** Books the parcel with Carrybee, saves the consignment ID and marks the order as shipped. */
export async function bookCarrybee(input: z.input<typeof carrybeeSchema>): Promise<Result & { tracking?: string; cod?: number }> {
  try {
    const { supabase } = await requireAdmin();
    const parsed = carrybeeSchema.safeParse(input);
    if (!parsed.success) return { error: parsed.error.issues[0].message };
    if (!carrybeeConfigured()) return { error: "Carrybee is not set up: add CARRYBEE_CLIENT_ID, CARRYBEE_CLIENT_SECRET and CARRYBEE_CLIENT_CONTEXT" };
    const res = await bookCarrybeeCore(supabase, parsed.data);
    if (!res.error) refresh(parsed.data.id);
    return res;
  } catch (e) {
    return fail(e);
  }
}

export type BulkBookResult = { id: string; order_number: string; ok: boolean; tracking?: string; error?: string };

/** Books several confirmed orders at once, working out each address's city and zone. */
export async function bookCarrybeeBulk(ids: string[], weight: number, express = false): Promise<Result & { results?: BulkBookResult[] }> {
  try {
    const { supabase } = await requireAdmin();
    const parsed = z.object({ ids: z.array(z.uuid()).min(1, "Select some orders").max(30, "Book up to 30 orders at a time"), weight: z.number().int().min(1).max(25000) }).safeParse({ ids, weight });
    if (!parsed.success) return { error: parsed.error.issues[0].message };
    if (!carrybeeConfigured()) return { error: "Carrybee is not set up" };
    const { data: orders, error } = await supabase
      .from("orders")
      .select("id, order_number, status, consignment_id, ship_line, ship_area, ship_district")
      .in("id", parsed.data.ids);
    if (error) return { error: error.message };
    const cities = await getCities();
    const zoneCache = new Map<number, CbPlace[]>();
    const results: BulkBookResult[] = [];
    for (const o of orders ?? []) {
      const base = { id: o.id, order_number: o.order_number };
      if (o.consignment_id) { results.push({ ...base, ok: false, error: "Already booked" }); continue; }
      if (!["confirmed", "printing", "shipped"].includes(o.status)) { results.push({ ...base, ok: false, error: "Not confirmed yet" }); continue; }
      try {
        const place = await suggestPlaces(o, cities, zoneCache);
        if (!place.city_id || !place.zone_id) { results.push({ ...base, ok: false, error: "Couldn't work out the zone: book it from the order page" }); continue; }
        const res = await bookCarrybeeCore(supabase, { id: o.id, city_id: place.city_id, zone_id: place.zone_id, area_id: place.area_id, weight: parsed.data.weight, express });
        results.push(res.error ? { ...base, ok: false, error: res.error } : { ...base, ok: true, tracking: res.tracking });
      } catch (e) {
        results.push({ ...base, ok: false, error: e instanceof Error ? e.message : String(e) });
      }
    }
    revalidatePath("/admin/orders");
    revalidatePath("/admin");
    return { results };
  } catch (e) {
    return fail(e);
  }
}

/** Cancels a Carrybee booking (before pickup) and clears it from the order, so it can be booked again. */
export async function cancelCarrybee(id: string, reason: string): Promise<Result> {
  try {
    const { supabase } = await requireAdmin();
    if (!z.uuid().safeParse(id).success) return { error: "Invalid order" };
    const { data: o, error } = await supabase.from("orders").select("courier, consignment_id").eq("id", id).single();
    if (error) return { error: error.message };
    if (o.courier !== "Carrybee" || !o.consignment_id) return { error: "This order isn't booked with Carrybee" };
    await cancelCarrybeeOrder(o.consignment_id, reason.slice(0, 200));
    const { error: e } = await supabase.from("orders").update({ courier: null, tracking_code: null, consignment_id: null }).eq("id", id);
    if (e) return { error: e.message };
    refresh(id);
    return {};
  } catch (e) {
    return fail(e);
  }
}

/** Checks the Carrybee keys work and names the pickup store. */
export async function testCarrybee(): Promise<Result & { store?: string }> {
  try {
    await requireAdmin();
    if (!carrybeeConfigured()) return { error: "Carrybee keys are missing" };
    const stores = await getStores();
    const want = process.env.CARRYBEE_STORE_ID;
    const store = (want ? stores.find((s) => s.id === want) : stores.find((s) => s.active)) ?? stores[0];
    if (!store) return { error: "Connected, but there's no pickup store on your Carrybee account yet" };
    return { store: store.name };
  } catch (e) {
    return fail(e);
  }
}
