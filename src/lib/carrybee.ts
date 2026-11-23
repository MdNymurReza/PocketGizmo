import "server-only";

/**
 * Carrybee courier merchant API (developers.carrybee.com, /api/v2).
 * Needs CARRYBEE_CLIENT_ID, CARRYBEE_CLIENT_SECRET and CARRYBEE_CLIENT_CONTEXT from the Carrybee merchant panel
 * (API credentials). CARRYBEE_STORE_ID is optional: without it the first pickup store on the account is used.
 * CARRYBEE_BASE_URL can point at the sandbox (https://stage-sandbox.carrybee.com) for testing.
 */
const BASE = (process.env.CARRYBEE_BASE_URL ?? "https://developers.carrybee.com").replace(/\/$/, "");

export const carrybeeConfigured = () =>
  Boolean(process.env.CARRYBEE_CLIENT_ID && process.env.CARRYBEE_CLIENT_SECRET && process.env.CARRYBEE_CLIENT_CONTEXT);

export type CbPlace = { id: number; name: string };
type Json = Record<string, unknown>;

async function call<T = Json>(path: string, init?: { method?: "GET" | "POST"; body?: unknown }): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method: init?.method ?? "GET",
    headers: {
      "Client-ID": process.env.CARRYBEE_CLIENT_ID ?? "",
      "Client-Secret": process.env.CARRYBEE_CLIENT_SECRET ?? "",
      "Client-Context": process.env.CARRYBEE_CLIENT_CONTEXT ?? "",
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: init?.body ? JSON.stringify(init.body) : undefined,
    signal: AbortSignal.timeout(20000),
    cache: "no-store",
  });
  const data = (await res.json().catch(() => null)) as (Json & { message?: string; error?: unknown; errors?: unknown; status?: unknown }) | null;
  const failed = !res.ok || !data || data.error === true || data.status === false || (data.errors && typeof data.errors === "object" && Object.keys(data.errors).length > 0);
  if (failed) {
    if (res.status === 401 || res.status === 403) throw new Error("Carrybee rejected the API credentials (check Client ID, Secret and Context)");
    // Field errors come as { field: ["message"] }: show them all, so the problem is clear.
    const fields =
      data?.errors && typeof data.errors === "object"
        ? Object.entries(data.errors as Record<string, unknown>)
            .map(([k, v]) => `${k.replace(/_/g, " ")}: ${Array.isArray(v) ? v.join(", ") : String(v)}`)
            .join(" | ")
        : "";
    const msg = [typeof data?.message === "string" ? data.message : "", fields].filter(Boolean).join(" · ");
    throw new Error(msg ? `Carrybee: ${msg}` : `Carrybee error (${res.status})`);
  }
  return data as T;
}

/** Lists come back as data.<key>, <key> or data, depending on the endpoint. */
function list(d: Json, key: string): Json[] {
  const inner = d.data as Json | Json[] | undefined;
  const v = (inner && !Array.isArray(inner) ? inner[key] : undefined) ?? d[key] ?? inner;
  return Array.isArray(v) ? (v as Json[]) : [];
}
const places = (rows: Json[]): CbPlace[] =>
  rows.map((r) => ({ id: Number(r.id), name: String(r.name ?? r.city_name ?? r.zone_name ?? r.area_name ?? r.id) })).filter((p) => Number.isFinite(p.id));

export const getCities = async () => places(list(await call("/api/v2/cities"), "cities"));
export const getZones = async (cityId: number) => places(list(await call(`/api/v2/cities/${cityId}/zones`), "zones"));
export const getAreas = async (cityId: number, zoneId: number) => places(list(await call(`/api/v2/cities/${cityId}/zones/${zoneId}/areas`), "areas"));

export async function getStores() {
  return list(await call("/api/v2/stores"), "stores").map((s) => ({
    id: String(s.id),
    name: String(s.name ?? s.store_name ?? s.id),
    active: s.is_active !== false && s.status !== "inactive",
  }));
}

/** The pickup store parcels are sent from. */
export async function pickupStoreId() {
  if (process.env.CARRYBEE_STORE_ID) return process.env.CARRYBEE_STORE_ID;
  const stores = await getStores();
  const store = stores.find((s) => s.active) ?? stores[0];
  if (!store) throw new Error("Carrybee: add a pickup store in your Carrybee merchant panel first");
  return store.id;
}

/** Carrybee's own guess of the city and zone for a free-text address. */
export async function addressDetails(query: string): Promise<{ city_id?: number; zone_id?: number; area_id?: number }> {
  try {
    const d = await call<Json>("/api/v2/address-details", { method: "POST", body: { query } });
    const v = (d.data ?? d) as Json;
    const n = (x: unknown) => (x == null || x === "" ? undefined : Number(x));
    return { city_id: n(v.city_id), zone_id: n(v.zone_id), area_id: n(v.area_id) };
  } catch {
    return {};
  }
}

export type CarrybeeOrderInput = {
  merchant_order_id: string;
  recipient_name: string;
  recipient_phone: string;
  recipient_address: string;
  city_id: number;
  zone_id: number;
  area_id?: number;
  /** Grams. */
  item_weight: number;
  item_quantity: number;
  collectable_amount: number;
  product_description?: string;
  special_instruction?: string;
  /** 1 = normal, 2 = express. */
  delivery_type: 1 | 2;
};

export async function createCarrybeeOrder(input: CarrybeeOrderInput) {
  const store_id = await pickupStoreId();
  const d = await call<Json>("/api/v2/orders", {
    method: "POST",
    body: { store_id, product_type: 1, ...input, collectable_amount: Math.round(input.collectable_amount) },
  });
  const order = ((d.data as Json | undefined)?.order ?? d.order ?? d.data) as Json | undefined;
  const id = order?.consignment_id ?? order?.id;
  if (!id) throw new Error("Carrybee did not return a consignment ID");
  return { consignment_id: String(id) };
}

/** Where the parcel is, in Carrybee's words (e.g. "Delivered", "In Transit"). */
export async function carrybeeStatus(consignmentId: string) {
  const d = await call<Json>(`/api/v2/orders/${encodeURIComponent(consignmentId)}/details`);
  const o = (((d.data as Json | undefined)?.order ?? d.data ?? d) as Json) || {};
  const raw = [o.transfer_status, o.order_status, o.delivery_status, o.current_status, o.status].find((x) => typeof x === "string" && x) as string | undefined;
  const status = raw ?? "unknown";
  const key = status.toLowerCase().replace(/[\s_-]+/g, "");
  return {
    label: status.replace(/^order\./, "").replace(/[_-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
    delivered: key === "delivered" || key === "orderdelivered",
    partial: key.includes("partial"),
    returned: key.includes("return"),
  };
}

export async function cancelCarrybeeOrder(consignmentId: string, reason: string) {
  await call(`/api/v2/orders/${encodeURIComponent(consignmentId)}/cancel`, { method: "POST", body: { cancellation_reason: reason || "Cancelled by merchant" } });
}

/** Loose name match for districts and areas ("Dhaka" vs "Dhaka City", "Mirpur-10" vs "Mirpur"). */
export function bestMatch(list: CbPlace[], name: string) {
  // Old and new spellings of the same place.
  const ALIAS: Record<string, string> = { barishal: "barisal", chattogram: "chittagong", bogra: "bogura", comilla: "cumilla", jessore: "jashore", chapainawabganj: "chapai" };
  const norm = (s: string) => {
    const k = s.toLowerCase().replace(/\b(city|sadar|district|zila|thana|upazila)\b/g, "").replace(/[^a-z0-9]/g, "");
    return ALIAS[k] ?? k;
  };
  const n = norm(name);
  if (!n) return undefined;
  return list.find((p) => norm(p.name) === n) ?? list.find((p) => norm(p.name).startsWith(n) || n.startsWith(norm(p.name))) ?? list.find((p) => norm(p.name).includes(n));
}
