"use client";

import { useEffect, useState } from "react";
import { ExternalLink, Loader2, RefreshCw, Truck, X } from "lucide-react";
import { bookCarrybee, bookSteadfast, cancelCarrybee, carrybeePlaces, carrybeeSuggest, refreshCourierStatus } from "@/app/admin/orders/actions";
import { Button, Card, Field, Input } from "@/components/ui";
import { useAction } from "@/lib/use-action";
import { cn, formatBDT } from "@/lib/utils";

type Place = { id: number; name: string };
type Courier = "carrybee" | "steadfast";

/** Book the parcel with a courier in one click, then follow it. */
export function CourierPanel({
  order,
  ready,
  trackingUrl,
}: {
  order: { id: string; status: string; courier: string | null; tracking_code: string | null; consignment_id: string | null; due: number };
  ready: { steadfast: boolean; carrybee: boolean };
  trackingUrl: string | null;
}) {
  const { pending, run } = useAction();
  const booked = Boolean(order.consignment_id);
  const canBook = !booked && ["confirmed", "printing", "shipped"].includes(order.status);
  const options = (["carrybee", "steadfast"] as const).filter((c) => ready[c]);
  const [courier, setCourier] = useState<Courier | undefined>(options[0]);

  if (!booked && !canBook) return null;

  if (booked) {
    const isCarrybee = order.courier === "Carrybee";
    return (
      <Card className="text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 font-semibold">
            <Truck className="size-4 text-accent" /> {order.courier ?? "Courier"}
          </h2>
          <span className="font-mono text-xs text-ink-soft">
            {order.tracking_code}
            {order.tracking_code !== order.consignment_id && ` · ID ${order.consignment_id}`}
          </span>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={pending}
            onClick={() => run(() => refreshCourierStatus(order.id), (r) => (r.delivered ? "Delivered. Order marked as delivered." : `${order.courier}: ${r.label}`))}
          >
            {pending ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />} Check delivery status
          </Button>
          {trackingUrl && (
            <a href={trackingUrl} target="_blank" rel="noopener noreferrer" className="inline-flex h-9 items-center gap-1.5 px-2 font-medium text-accent hover:underline">
              Tracking page <ExternalLink className="size-3.5" />
            </a>
          )}
          {isCarrybee && (
            <Button
              variant="ghost"
              size="sm"
              disabled={pending}
              onClick={() => {
                const reason = prompt("Cancel this Carrybee booking? This only works before the rider picks it up.\n\nReason:");
                if (reason === null) return;
                run(() => cancelCarrybee(order.id, reason), "Carrybee booking cancelled. You can book again.");
              }}
            >
              <X className="size-4" /> Cancel booking
            </Button>
          )}
        </div>
      </Card>
    );
  }

  return (
    <Card className="text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-semibold">
          <Truck className="size-4 text-accent" /> Book a courier
        </h2>
        {options.length > 1 && (
          <div className="flex rounded-lg border border-line p-0.5" role="tablist">
            {options.map((c) => (
              <button
                key={c}
                type="button"
                role="tab"
                aria-selected={courier === c}
                onClick={() => setCourier(c)}
                className={cn("h-7 rounded-md px-3 text-xs font-medium", courier === c ? "bg-ink text-white" : "text-ink-soft hover:text-ink")}
              >
                {c === "carrybee" ? "Carrybee" : "Steadfast"}
              </button>
            ))}
          </div>
        )}
      </div>
      {!courier ? (
        <p className="mt-2 text-ink-soft">
          Add your Carrybee or Steadfast API keys to the server environment to book parcels from here. See Settings → Couriers.
        </p>
      ) : (
        <p className="mt-2 text-ink-soft">
          Sends the name, phone and address, saves the tracking ID and marks the order as shipped. The rider collects{" "}
          <span className="font-medium text-ink">{formatBDT(order.due)}</span>
          {order.due === 0 ? " (already paid)." : " cash on delivery."}
        </p>
      )}
      {courier === "carrybee" && <CarrybeeForm orderId={order.id} />}
      {courier === "steadfast" && (
        <Button className="mt-3" variant="accent" disabled={pending} onClick={() => run(() => bookSteadfast(order.id), (r) => `Booked with Steadfast. Tracking ${r.tracking}`)}>
          {pending ? <Loader2 className="size-4 animate-spin" /> : <Truck className="size-4" />} Book with Steadfast
        </Button>
      )}
    </Card>
  );
}

/** Carrybee needs its own city / zone for the address: guessed from the order, and easy to correct. */
function CarrybeeForm({ orderId }: { orderId: string }) {
  const { pending, run } = useAction();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [cities, setCities] = useState<Place[]>([]);
  const [zones, setZones] = useState<Place[]>([]);
  const [areas, setAreas] = useState<Place[]>([]);
  const [cityId, setCityId] = useState<number | "">("");
  const [zoneId, setZoneId] = useState<number | "">("");
  const [areaId, setAreaId] = useState<number | "">("");
  const [weight, setWeight] = useState("500");
  const [express, setExpress] = useState(false);

  useEffect(() => {
    let live = true;
    carrybeeSuggest(orderId).then((r) => {
      if (!live) return;
      setLoading(false);
      if (r.error) return setError(r.error);
      setCities(r.cities ?? []);
      setZones(r.zones ?? []);
      setCityId(r.city_id ?? "");
      setZoneId(r.zone_id ?? "");
      setAreaId(r.area_id ?? "");
    });
    return () => {
      live = false;
    };
  }, [orderId]);

  // Areas are optional, but load them for the chosen zone so the rider gets the exact place.
  useEffect(() => {
    if (!cityId || !zoneId) return setAreas([]);
    let live = true;
    carrybeePlaces({ cityId, zoneId }).then((r) => live && setAreas(r.places ?? []));
    return () => {
      live = false;
    };
  }, [cityId, zoneId]);

  const pickCity = async (v: string) => {
    const id = v ? Number(v) : "";
    setCityId(id);
    setZoneId("");
    setAreaId("");
    setZones([]);
    if (id) {
      const r = await carrybeePlaces({ cityId: id });
      setZones(r.places ?? []);
    }
  };

  if (loading) {
    return (
      <p className="mt-3 inline-flex items-center gap-2 text-ink-soft">
        <Loader2 className="size-4 animate-spin" /> Finding the address in Carrybee…
      </p>
    );
  }
  if (error) return <p className="mt-3 rounded-lg bg-danger/10 p-3 text-danger">{error}</p>;

  const select = "h-10 w-full rounded-lg border border-line bg-white px-3 text-sm";
  return (
    <div className="mt-3 grid gap-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="City / district">
          <select className={select} value={cityId} onChange={(e) => pickCity(e.target.value)}>
            <option value="">Pick…</option>
            {cities.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </Field>
        <Field label="Zone / thana">
          <select className={select} value={zoneId} onChange={(e) => { setZoneId(e.target.value ? Number(e.target.value) : ""); setAreaId(""); }} disabled={!zones.length}>
            <option value="">Pick…</option>
            {zones.map((z) => (
              <option key={z.id} value={z.id}>{z.name}</option>
            ))}
          </select>
        </Field>
        {areas.length > 0 && (
          <Field label="Area" hint="Optional">
            <select className={select} value={areaId} onChange={(e) => setAreaId(e.target.value ? Number(e.target.value) : "")}>
              <option value="">—</option>
              {areas.map((a) => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
            </select>
          </Field>
        )}
        <Field label="Weight (grams)" hint="Packed parcel">
          <Input type="number" min={1} max={25000} value={weight} onChange={(e) => setWeight(e.target.value)} />
        </Field>
      </div>
      <label className="inline-flex items-center gap-2">
        <input type="checkbox" className="size-4 accent-accent" checked={express} onChange={(e) => setExpress(e.target.checked)} />
        Express delivery (costs more)
      </label>
      {(!cityId || !zoneId) && <p className="text-xs text-warning">Couldn&apos;t match the address exactly. Pick the city and zone.</p>}
      <Button
        variant="accent"
        disabled={pending || !cityId || !zoneId}
        onClick={() =>
          run(
            () => bookCarrybee({ id: orderId, city_id: Number(cityId), zone_id: Number(zoneId), area_id: areaId ? Number(areaId) : undefined, weight: Math.round(Number(weight) || 500), express }),
            (r) => `Booked with Carrybee. Consignment ${r.tracking}`,
          )
        }
      >
        {pending ? <Loader2 className="size-4 animate-spin" /> : <Truck className="size-4" />} Book with Carrybee
      </Button>
    </div>
  );
}
