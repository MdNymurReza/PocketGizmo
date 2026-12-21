/* eslint-disable @next/next/no-img-element */
import { docDate, money, type DocData, type DocSettings, type InvoiceTemplate } from "@/lib/documents";
import { cn } from "@/lib/utils";
import { bnFont } from "@/lib/doc-fonts";

/** An A4 invoice in one of four designs. `accent` colours the Modern and Bold designs. */
export function InvoiceView({ doc, s, qr, template = s.invoiceTemplate, accent = s.accent }: { doc: DocData; s: DocSettings; qr: string | null; template?: InvoiceTemplate; accent?: string }) {
  const P = { doc, s, qr };
  return (
    <div
      id="doc"
      className={cn(bnFont.variable, "invoice-sheet relative mx-auto bg-white text-[#16161a] [font-family:var(--font-geist-sans),var(--font-bn),system-ui,sans-serif] [print-color-adjust:exact]")}
      style={{ width: "210mm", minHeight: "296mm", boxSizing: "border-box", ["--ac" as string]: accent }}
    >
      {template === "classic" ? <Classic {...P} /> : template === "bold" ? <Bold {...P} /> : template === "minimal" ? <Minimal {...P} /> : <Modern {...P} />}
    </div>
  );
}

type P = { doc: DocData; s: DocSettings; qr: string | null };

const status = (d: DocData) => (d.void ? d.void : d.due <= 0 ? "PAID" : d.paid > 0 ? "PART PAID" : "DUE");
const minus = (n: number) => `${n < 0 ? "−" : ""}${money(Math.abs(n))}`;
const qty = (d: DocData) => d.lines.reduce((n, l) => n + l.qty, 0);
const title = () => "Invoice";

function contact(s: DocSettings) {
  return [s.address, s.phone, s.email, s.website].filter(Boolean) as string[];
}

/** What's still owed and how to pay it. */
function payHint(d: DocData, s: DocSettings): string | null {
  if (d.void || d.due <= 0) return null;
  if (d.payment.method === "Cash on delivery") return `Please pay ${money(d.due)} in cash to the delivery person when you receive your parcel.`;
  const wallets = [s.bkash && `bKash ${s.bkash}`, s.nagad && `Nagad ${s.nagad}`, s.rocket && `Rocket ${s.rocket}`].filter(Boolean);
  return wallets.length ? `Please pay ${money(d.due)} by ${wallets.join(" / ")} (Send Money) and share the TrxID with us.` : `Amount due: ${money(d.due)}.`;
}

function Items({ doc, head, row, zebra }: { doc: DocData; head: string; row?: string; zebra?: boolean }) {
  return (
    <table className="w-full border-collapse text-[11px]">
      <thead>
        <tr className={head}>
          <th className="w-8 px-3 py-2 text-left font-semibold">#</th>
          <th className="px-3 py-2 text-left font-semibold">Item</th>
          <th className="w-14 px-3 py-2 text-center font-semibold">Qty</th>
          <th className="w-24 px-3 py-2 text-right font-semibold">Unit price</th>
          <th className="w-24 px-3 py-2 text-right font-semibold">Amount</th>
        </tr>
      </thead>
      <tbody>
        {doc.lines.map((l, i) => (
          <tr key={i} className={cn("break-inside-avoid align-top", row, zebra && i % 2 === 1 && "bg-[color-mix(in_srgb,var(--ac)_5%,white)]")}>
            <td className="px-3 py-2.5 tabular-nums text-[#6b6b76]">{i + 1}</td>
            <td className="px-3 py-2.5">
              <p className="font-semibold">{l.name}</p>
              {l.variant && <p className="text-[10px] text-[#6b6b76]">{l.variant}</p>}
              {l.details && <p className="mt-0.5 text-[10px] break-words text-[#6b6b76]">{l.details}</p>}
            </td>
            <td className="px-3 py-2.5 text-center tabular-nums">{l.qty}</td>
            <td className="px-3 py-2.5 text-right tabular-nums">{money(l.unit)}</td>
            <td className="px-3 py-2.5 text-right font-medium tabular-nums">{money(l.total)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Sums({ doc, className, totalClass, rowClass }: { doc: DocData; className?: string; totalClass?: string; rowClass?: string }) {
  const r = (l: string, v: string, c?: string) => (
    <div className={cn("flex justify-between gap-6 py-1", rowClass, c)}>
      <span>{l}</span>
      <span className="tabular-nums">{v}</span>
    </div>
  );
  return (
    <div className={cn("text-[11px]", className)}>
      {r(`Subtotal (${qty(doc)} item${qty(doc) === 1 ? "" : "s"})`, money(doc.subtotal))}
      {doc.adjustments.map((a, i) => (
        <div key={i}>{r(a.label, minus(a.amount))}</div>
      ))}
      <div className={cn("flex justify-between gap-6 py-2 text-[15px] font-bold", totalClass)}>
        <span>Total</span>
        <span className="tabular-nums">{money(doc.total)}</span>
      </div>
      {!doc.void && r("Paid", money(doc.paid))}
      {!doc.void && doc.due > 0 && r("Balance due", money(doc.due), "font-bold")}
    </div>
  );
}

function PayBox({ doc, className }: { doc: DocData; className?: string }) {
  return (
    <div className={cn("text-[11px] leading-relaxed", className)}>
      <p>
        <span className="text-[#6b6b76]">Method: </span>
        {doc.payment.method}
      </p>
      <p>
        <span className="text-[#6b6b76]">Status: </span>
        {doc.void ? doc.void.toLowerCase().replace(/^./, (c) => c.toUpperCase()) : doc.payment.status}
      </p>
      {doc.payment.reference && (
        <p>
          <span className="text-[#6b6b76]">Reference: </span>
          {doc.payment.reference}
        </p>
      )}
    </div>
  );
}

function Notes({ doc, s, className }: P & { className?: string }) {
  const hint = payHint(doc, s);
  if (!hint && !s.terms && !doc.note) return null;
  return (
    <div className={cn("space-y-3 text-[10.5px] leading-relaxed text-[#45454f]", className)}>
      {hint && <p className="font-medium text-[#16161a]">{hint}</p>}
      {doc.note && (
        <p>
          <span className="font-semibold text-[#16161a]">Note: </span>
          {doc.note}
        </p>
      )}
      {s.terms && (
        <div>
          <p className="mb-0.5 font-semibold text-[#16161a]">Terms</p>
          <p className="whitespace-pre-line">{s.terms}</p>
        </div>
      )}
    </div>
  );
}

function QrBlock({ qr, doc, className }: { qr: string | null; doc: DocData; className?: string }) {
  if (!qr) return null;
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <div className="size-[18mm] shrink-0 [&_svg]:size-full" dangerouslySetInnerHTML={{ __html: qr }} />
      <p className="max-w-[34mm] text-[9px] leading-snug text-[#6b6b76]">{doc.kind === "order" ? "Scan to track this order online" : "Scan for a digital copy of this invoice"}</p>
    </div>
  );
}

function Stamp({ doc, className }: { doc: DocData; className?: string }) {
  const st = status(doc);
  const color = doc.void ? "#c81e1e" : st === "PAID" ? "#15803d" : "#b45309";
  return (
    <span className={cn("inline-block rounded-md border-2 px-3 py-1 text-[11px] font-extrabold tracking-[0.2em]", className)} style={{ color, borderColor: color }}>
      {st}
    </span>
  );
}

const Logo = ({ className }: { className?: string }) => <img src="/logo-trimmed.png" alt="" className={cn("w-auto object-contain", className)} />;

/* ---------- Modern ---------- */
function Modern({ doc, s, qr }: P) {
  return (
    <div className="flex min-h-[296mm] flex-col px-[16mm] pt-[14mm] pb-[12mm]">
      <div className="absolute inset-x-0 top-0 h-[3mm] bg-[var(--ac)]" />
      <header className="flex items-start justify-between gap-8">
        <div>
          <Logo className="h-[17mm]" />
          <p className="mt-3 text-[15px] font-bold">{s.storeName}</p>
          <div className="mt-0.5 text-[10.5px] leading-relaxed text-[#6b6b76]">
            {contact(s).map((c) => (
              <p key={c}>{c}</p>
            ))}
            {s.bin && <p>BIN: {s.bin}</p>}
          </div>
        </div>
        <div className="text-right">
          <p className="text-[34px] leading-none font-extrabold tracking-tight text-[var(--ac)]">{title()}</p>
          <p className="mt-2 text-[12px] font-semibold">#{doc.number}</p>
          <p className="text-[11px] text-[#6b6b76]">{docDate(doc.date, false)}</p>
          <Stamp doc={doc} className="mt-3" />
        </div>
      </header>

      <section className="mt-10 grid grid-cols-2 gap-6 rounded-xl bg-[color-mix(in_srgb,var(--ac)_6%,white)] p-5">
        <div>
          <p className="text-[9.5px] font-bold tracking-[0.15em] text-[var(--ac)] uppercase">Billed to</p>
          <p className="mt-1.5 text-[13px] font-semibold">{doc.customer.name}</p>
          <div className="text-[11px] leading-relaxed text-[#45454f]">
            {doc.customer.phone && <p>{doc.customer.phone}</p>}
            {doc.customer.address && <p>{doc.customer.address}</p>}
          </div>
        </div>
        <div>
          <p className="text-[9.5px] font-bold tracking-[0.15em] text-[var(--ac)] uppercase">Payment</p>
          <PayBox doc={doc} className="mt-1.5" />
        </div>
      </section>

      <section className="mt-8 overflow-hidden rounded-xl border border-[#e7e7ec]">
        <Items doc={doc} head="bg-[var(--ac)] text-white" row="border-t border-[#ececf1]" />
      </section>

      <section className="mt-6 grid grid-cols-[1fr_72mm] items-start gap-10">
        <Notes doc={doc} s={s} qr={qr} />
        <Sums doc={doc} className="rounded-xl border border-[#e7e7ec] px-4 py-2" totalClass="mt-1 border-t border-[#e7e7ec] text-[var(--ac)]" />
      </section>

      <footer className="mt-auto flex items-end justify-between gap-6 border-t border-[#ececf1] pt-5">
        <div>
          <p className="text-[13px] font-semibold">Thank you for your order!</p>
          <p className="text-[10px] text-[#6b6b76]">{[s.website, s.phone].filter(Boolean).join(" · ")}</p>
        </div>
        <QrBlock qr={qr} doc={doc} />
      </footer>
    </div>
  );
}

/* ---------- Classic ---------- */
function Classic({ doc, s, qr }: P) {
  const serif = "[font-family:Georgia,'Times_New_Roman',var(--font-bn),serif]";
  return (
    <div className="flex min-h-[296mm] flex-col px-[18mm] pt-[16mm] pb-[14mm]">
      <header className="text-center">
        <Logo className="mx-auto h-[16mm]" />
        <p className={cn("mt-2 text-[20px] font-bold", serif)}>{s.storeName}</p>
        <p className="text-[10.5px] text-[#45454f]">{contact(s).join("  |  ")}</p>
        {s.bin && <p className="text-[10.5px] text-[#45454f]">BIN: {s.bin}</p>}
        <div className="mt-4 border-t-[3px] border-double border-[#16161a]" />
        <p className={cn("my-2 text-[18px] font-bold tracking-[0.4em]", serif)}>INVOICE</p>
        <div className="border-t-[3px] border-double border-[#16161a]" />
      </header>

      <section className="mt-6 grid grid-cols-2 border border-[#16161a] text-[11px]">
        <div className="border-r border-[#16161a] p-3">
          <p className="font-bold">Bill to</p>
          <p className="mt-1 font-semibold">{doc.customer.name}</p>
          {doc.customer.phone && <p>{doc.customer.phone}</p>}
          {doc.customer.address && <p>{doc.customer.address}</p>}
        </div>
        <table className="w-full">
          <tbody>
            {[
              ["Invoice no.", doc.number],
              ["Date", docDate(doc.date, false)],
              ["Payment", doc.payment.method],
              ["Status", status(doc)],
            ].map(([k, v]) => (
              <tr key={k} className="border-b border-[#16161a] last:border-0">
                <td className="w-28 border-r border-[#16161a] px-3 py-1.5 font-bold">{k}</td>
                <td className="px-3 py-1.5">{v}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="mt-6 border border-[#16161a]">
        <Items doc={doc} head="border-b border-[#16161a] bg-[#efeff2]" row="border-b border-[#d4d4da] last:border-0" />
      </section>

      <section className="mt-4 flex items-start justify-between gap-10">
        <Notes doc={doc} s={s} qr={qr} className="flex-1 pt-2" />
        <Sums doc={doc} className="w-[75mm] border border-[#16161a]" rowClass="px-3 border-b border-[#d4d4da]" totalClass="px-3 bg-[#efeff2] border-b border-[#16161a]" />
      </section>

      <footer className="mt-auto pt-10">
        <div className="flex items-end justify-between">
          <QrBlock qr={qr} doc={doc} />
          <div className="w-[60mm] text-center">
            <div className="border-t border-[#16161a]" />
            <p className="mt-1 text-[10px]">Authorised signature</p>
          </div>
        </div>
        <p className={cn("mt-6 text-center text-[11px] italic", serif)}>Thank you for your business.</p>
      </footer>
    </div>
  );
}

/* ---------- Bold ---------- */
function Bold({ doc, s, qr }: P) {
  return (
    <div className="flex min-h-[296mm] flex-col">
      <header className="bg-[var(--ac)] px-[16mm] pt-[12mm] pb-[10mm] text-white">
        <div className="flex items-start justify-between gap-6">
          <div className="flex items-center gap-4">
            <div className="rounded-xl bg-white p-2">
              <Logo className="h-[14mm]" />
            </div>
            <div>
              <p className="text-[18px] font-extrabold">{s.storeName}</p>
              <p className="text-[10.5px] opacity-85">{[s.phone, s.website].filter(Boolean).join(" · ")}</p>
              {s.address && <p className="text-[10.5px] opacity-85">{s.address}</p>}
              {s.bin && <p className="text-[10.5px] opacity-85">BIN: {s.bin}</p>}
            </div>
          </div>
          <p className="text-[44px] leading-none font-black tracking-tight uppercase opacity-95">Invoice</p>
        </div>
        <div className="mt-8 grid grid-cols-4 gap-4 text-[10.5px]">
          {[
            ["Invoice no.", doc.number],
            ["Date", docDate(doc.date, false)],
            ["Billed to", doc.customer.name],
            [doc.due > 0 && !doc.void ? "Amount due" : "Total", money(doc.due > 0 && !doc.void ? doc.due : doc.total)],
          ].map(([k, v], i) => (
            <div key={k}>
              <p className="text-[9px] font-semibold tracking-[0.15em] uppercase opacity-75">{k}</p>
              <p className={cn("mt-0.5 font-bold", i === 3 ? "text-[18px]" : "text-[12px]")}>{v}</p>
            </div>
          ))}
        </div>
      </header>

      <div className="flex flex-1 flex-col px-[16mm] pt-8 pb-[12mm]">
        <section className="grid grid-cols-2 gap-8 text-[11px]">
          <div>
            <p className="text-[9.5px] font-bold tracking-[0.15em] text-[var(--ac)] uppercase">Customer</p>
            <p className="mt-1 text-[13px] font-semibold">{doc.customer.name}</p>
            {doc.customer.phone && <p className="text-[#45454f]">{doc.customer.phone}</p>}
            {doc.customer.address && <p className="text-[#45454f]">{doc.customer.address}</p>}
          </div>
          <div className="flex items-start justify-between">
            <div>
              <p className="text-[9.5px] font-bold tracking-[0.15em] text-[var(--ac)] uppercase">Payment</p>
              <PayBox doc={doc} className="mt-1" />
            </div>
            <Stamp doc={doc} />
          </div>
        </section>

        <section className="mt-8">
          <Items doc={doc} head="border-b-2 border-[var(--ac)] text-[var(--ac)]" zebra />
        </section>

        <section className="mt-6 grid grid-cols-[1fr_74mm] items-start gap-10">
          <Notes doc={doc} s={s} qr={qr} />
          <div>
            <Sums doc={doc} totalClass="mt-1 rounded-lg bg-[var(--ac)] px-3 text-white" rowClass="px-3" />
          </div>
        </section>

        <footer className="mt-auto flex items-end justify-between gap-6 pt-8">
          <p className="text-[22px] font-black tracking-tight text-[var(--ac)]">Thank you!</p>
          <QrBlock qr={qr} doc={doc} />
        </footer>
      </div>
    </div>
  );
}

/* ---------- Minimal ---------- */
function Minimal({ doc, s, qr }: P) {
  return (
    <div className="flex min-h-[296mm] flex-col px-[20mm] pt-[20mm] pb-[16mm] text-[#16161a]">
      <header className="flex items-start justify-between">
        <p className="text-[40px] leading-none font-light tracking-tight">Invoice</p>
        <div className="text-right text-[10.5px] leading-relaxed">
          <p className="text-[12px] font-semibold">{s.storeName}</p>
          {contact(s).map((c) => (
            <p key={c} className="text-[#6b6b76]">
              {c}
            </p>
          ))}
          {s.bin && <p className="text-[#6b6b76]">BIN: {s.bin}</p>}
        </div>
      </header>

      <section className="mt-14 grid grid-cols-3 gap-8 text-[10.5px]">
        <div>
          <p className="text-[#8a8a94]">Billed to</p>
          <p className="mt-1 font-medium">{doc.customer.name}</p>
          {doc.customer.phone && <p>{doc.customer.phone}</p>}
          {doc.customer.address && <p>{doc.customer.address}</p>}
        </div>
        <div>
          <p className="text-[#8a8a94]">Invoice</p>
          <p className="mt-1 font-medium">{doc.number}</p>
          <p>{docDate(doc.date, false)}</p>
        </div>
        <div>
          <p className="text-[#8a8a94]">Payment</p>
          <p className="mt-1 font-medium">{doc.payment.method}</p>
          <p>{status(doc)}</p>
          {doc.payment.reference && <p>{doc.payment.reference}</p>}
        </div>
      </section>

      <section className="mt-12">
        <Items doc={doc} head="border-b border-[#16161a] [&_th]:font-medium [&_th]:text-[#8a8a94]" row="border-b border-[#ececf1]" />
      </section>

      <section className="mt-6 flex justify-end">
        <Sums doc={doc} className="w-[70mm]" totalClass="mt-1 border-t border-[#16161a] font-semibold" />
      </section>

      <Notes doc={doc} s={s} qr={qr} className="mt-10 max-w-[120mm]" />

      <footer className="mt-auto flex items-end justify-between pt-10 text-[10px] text-[#8a8a94]">
        <p>Thank you.</p>
        <QrBlock qr={qr} doc={doc} />
      </footer>
    </div>
  );
}
