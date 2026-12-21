/* eslint-disable @next/next/no-img-element */
import { docDate, money, type DocData, type DocSettings, type ReceiptTemplate } from "@/lib/documents";
import { cn } from "@/lib/utils";
import { bnFont } from "@/lib/doc-fonts";

/**
 * A till receipt for a thermal roll printer, in one of three designs.
 * Black on white only: thermal printers can't print colour, and grey turns into dots.
 */
export function ReceiptView({ doc, s, qr, template = s.receiptTemplate }: { doc: DocData; s: DocSettings; qr: string | null; template?: ReceiptTemplate }) {
  const width = s.receiptPaper === 58 ? "48mm" : "72mm";
  const narrow = s.receiptPaper === 58;
  const P = { doc, s, qr, narrow };
  return (
    <div id="doc" className={cn(bnFont.variable, "bg-white text-black")} style={{ width, boxSizing: "border-box" }}>
      {template === "modern" ? <Modern {...P} /> : template === "compact" ? <Compact {...P} /> : <Classic {...P} />}
    </div>
  );
}

type P = { doc: DocData; s: DocSettings; qr: string | null; narrow: boolean };

const Logo = ({ s, className }: { s: DocSettings; className?: string }) =>
  s.receiptShowLogo ? <img src="/logo-trimmed.png" alt="" className={cn("mx-auto object-contain grayscale contrast-150", className)} /> : null;

const Qr = ({ qr, s, className, caption = "Scan for your digital receipt" }: { qr: string | null; s: DocSettings; className?: string; caption?: string }) =>
  qr && s.receiptShowQr ? (
    <div className={cn("flex flex-col items-center gap-1", className)}>
      <div className="size-[22mm] [&_svg]:size-full" dangerouslySetInnerHTML={{ __html: qr }} />
      <p className="text-[8px]">{caption}</p>
    </div>
  ) : null;

const Void = ({ doc }: { doc: DocData }) =>
  doc.void ? <p className="my-2 border-2 border-black py-1 text-center text-[15px] font-black tracking-[0.3em]">{doc.void}</p> : null;

const footer = (s: DocSettings) => s.receiptFooter ?? "Thank you for shopping with us!";

function Row({ l, r, className }: { l: React.ReactNode; r: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex items-baseline justify-between gap-2", className)}>
      <span className="min-w-0">{l}</span>
      <span className="shrink-0 tabular-nums">{r}</span>
    </div>
  );
}

/* ---------- Classic: the supershop slip ---------- */
function Classic({ doc, s, qr, narrow }: P) {
  const dash = "my-1.5 border-t border-dashed border-black";
  return (
    <div className={cn("px-1 py-2 leading-snug [font-family:var(--font-geist-mono),var(--font-bn),monospace]", narrow ? "text-[9px]" : "text-[10.5px]")}>
      <Logo s={s} className="mb-1.5 h-12 w-auto" />
      <p className={cn("text-center font-bold uppercase", narrow ? "text-[13px]" : "text-[16px]")}>{s.storeName}</p>
      {s.address && <p className="text-center">{s.address}</p>}
      {s.phone && <p className="text-center">Tel: {s.phone}</p>}
      {s.website && <p className="text-center">{s.website}</p>}
      {s.bin && <p className="text-center">BIN: {s.bin}</p>}
      <div className={dash} />
      <p className="text-center font-bold tracking-[0.25em]">{doc.kind === "sale" ? "CASH MEMO" : "RECEIPT"}</p>
      <div className={dash} />
      <Row l={`No: ${doc.number}`} r="" />
      <Row l={`Date: ${docDate(doc.date)}`} r="" />
      <Row l={`Customer: ${doc.customer.name}`} r="" />
      {doc.customer.phone && <Row l={`Phone: ${doc.customer.phone}`} r="" />}
      <div className={dash} />
      <Row l={<b>ITEM</b>} r={<b>AMOUNT</b>} />
      <div className={dash} />
      {doc.lines.map((l, i) => (
        <div key={i} className="mb-1">
          <p className="font-bold break-words">{l.name}</p>
          {l.variant && <p className="break-words">{l.variant}</p>}
          {l.details && <p className="break-words">{l.details}</p>}
          <Row l={`  ${l.qty} x ${money(l.unit)}`} r={money(l.total)} />
        </div>
      ))}
      <div className={dash} />
      <Row l={`Subtotal (${doc.lines.reduce((n, l) => n + l.qty, 0)} items)`} r={money(doc.subtotal)} />
      {doc.adjustments.map((a, i) => (
        <Row key={i} l={a.label} r={`${a.amount < 0 ? "-" : ""}${money(Math.abs(a.amount))}`} />
      ))}
      <div className="my-1.5 border-t-2 border-double border-black" />
      <Row l={<b>TOTAL</b>} r={<b>{money(doc.total)}</b>} className={narrow ? "text-[13px]" : "text-[16px]"} />
      <div className="my-1.5 border-t-2 border-double border-black" />
      <Row l={`Paid by ${doc.payment.method}`} r={money(doc.paid)} />
      {doc.payment.reference && <Row l={`TrxID ${doc.payment.reference}`} r="" />}
      {doc.cash && (
        <>
          <Row l="Cash received" r={money(doc.cash.received)} />
          <Row l="Change" r={money(doc.cash.change)} />
        </>
      )}
      {doc.due > 0 && <Row l={<b>Due</b>} r={<b>{money(doc.due)}</b>} />}
      <Void doc={doc} />
      {doc.pointsEarned > 0 && <p className="mt-1.5 text-center">You earned {doc.pointsEarned} points today</p>}
      <div className={dash} />
      <p className="text-center font-bold">{footer(s)}</p>
      <Qr qr={qr} s={s} className="mt-2" />
      <p className="mt-2 text-center">*** {doc.number} ***</p>
    </div>
  );
}

/* ---------- Modern: table, solid total bar, QR ---------- */
function Modern({ doc, s, qr, narrow }: P) {
  return (
    <div className={cn("px-1 py-2 leading-snug [font-family:var(--font-geist-sans),var(--font-bn),system-ui,sans-serif]", narrow ? "text-[9px]" : "text-[10.5px]")}>
      <div className="text-center">
        <Logo s={s} className="mb-1 h-14 w-auto" />
        <p className={cn("font-extrabold tracking-tight", narrow ? "text-[14px]" : "text-[18px]")}>{s.storeName}</p>
        <p className="mt-0.5">{[s.phone, s.website].filter(Boolean).join("  •  ")}</p>
        {s.address && <p>{s.address}</p>}
        {s.bin && <p>BIN {s.bin}</p>}
      </div>

      <div className="mt-2 grid grid-cols-2 gap-x-2 gap-y-0.5 rounded border border-black p-1.5">
        <span className="font-semibold">Receipt</span>
        <span className="text-right font-bold">{doc.number}</span>
        <span className="font-semibold">Date</span>
        <span className="text-right">{docDate(doc.date)}</span>
        <span className="font-semibold">Customer</span>
        <span className="text-right break-words">{doc.customer.name}</span>
        {doc.customer.phone && (
          <>
            <span className="font-semibold">Phone</span>
            <span className="text-right">{doc.customer.phone}</span>
          </>
        )}
      </div>

      <table className="mt-2 w-full border-collapse">
        <thead>
          <tr className="bg-black text-white [print-color-adjust:exact]">
            <th className="px-1 py-0.5 text-left font-semibold">Item</th>
            <th className="px-1 py-0.5 text-center font-semibold">Qty</th>
            <th className="px-1 py-0.5 text-right font-semibold">Amount</th>
          </tr>
        </thead>
        <tbody>
          {doc.lines.map((l, i) => (
            <tr key={i} className="border-b border-dotted border-black align-top">
              <td className="px-1 py-1">
                <p className="font-semibold break-words">{l.name}</p>
                <p className="break-words">{[l.variant, l.details].filter(Boolean).join(" · ")}</p>
                <p>@ {money(l.unit)}</p>
              </td>
              <td className="px-1 py-1 text-center tabular-nums">{l.qty}</td>
              <td className="px-1 py-1 text-right tabular-nums">{money(l.total)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="mt-1.5 space-y-0.5 px-1">
        <Row l="Subtotal" r={money(doc.subtotal)} />
        {doc.adjustments.map((a, i) => (
          <Row key={i} l={a.label} r={`${a.amount < 0 ? "−" : ""}${money(Math.abs(a.amount))}`} />
        ))}
      </div>
      <div className={cn("mt-1.5 flex items-center justify-between rounded bg-black px-2 py-1.5 font-extrabold text-white [print-color-adjust:exact]", narrow ? "text-[13px]" : "text-[17px]")}>
        <span>TOTAL</span>
        <span className="tabular-nums">{money(doc.total)}</span>
      </div>

      <div className="mt-1.5 space-y-0.5 px-1">
        <Row l={`Paid · ${doc.payment.method}`} r={money(doc.paid)} />
        {doc.payment.reference && <Row l="TrxID" r={doc.payment.reference} />}
        {doc.cash && (
          <>
            <Row l="Cash received" r={money(doc.cash.received)} />
            <Row l={<b>Change</b>} r={<b>{money(doc.cash.change)}</b>} />
          </>
        )}
        {doc.due > 0 && <Row l={<b>Due</b>} r={<b>{money(doc.due)}</b>} />}
      </div>
      <Void doc={doc} />
      {doc.pointsEarned > 0 && (
        <p className="mt-2 rounded border border-dashed border-black py-1 text-center font-semibold">★ {doc.pointsEarned} reward points added ★</p>
      )}
      <Qr qr={qr} s={s} className="mt-3" />
      <p className="mt-2 text-center font-semibold">{footer(s)}</p>
    </div>
  );
}

/* ---------- Compact: least paper ---------- */
function Compact({ doc, s, qr, narrow }: P) {
  return (
    <div className={cn("px-0.5 py-1.5 leading-tight [font-family:var(--font-geist-sans),var(--font-bn),system-ui,sans-serif]", narrow ? "text-[8.5px]" : "text-[9.5px]")}>
      <div className="flex items-center justify-between gap-2 border-b border-black pb-1">
        <div className="min-w-0">
          <p className="text-[12px] font-extrabold">{s.storeName}</p>
          <p>{[s.phone, s.website].filter(Boolean).join(" · ")}</p>
          {s.bin && <p>BIN {s.bin}</p>}
        </div>
        <div className="text-right">
          <p className="font-bold">{doc.number}</p>
          <p>{docDate(doc.date)}</p>
        </div>
      </div>
      <p className="mt-1 break-words">
        {doc.customer.name}
        {doc.customer.phone ? ` · ${doc.customer.phone}` : ""}
      </p>
      <div className="mt-1 border-t border-dashed border-black pt-1">
        {doc.lines.map((l, i) => (
          <Row
            key={i}
            l={
              <>
                {l.name}
                {l.variant ? ` (${l.variant})` : ""} <span className="whitespace-nowrap">×{l.qty}</span>
              </>
            }
            r={money(l.total)}
          />
        ))}
      </div>
      <div className="mt-1 border-t border-dashed border-black pt-1">
        {doc.adjustments.length > 0 && <Row l="Subtotal" r={money(doc.subtotal)} />}
        {doc.adjustments.map((a, i) => (
          <Row key={i} l={a.label} r={`${a.amount < 0 ? "-" : ""}${money(Math.abs(a.amount))}`} />
        ))}
        <Row l={<b className="text-[12px]">TOTAL</b>} r={<b className="text-[12px]">{money(doc.total)}</b>} />
        <Row
          l={`${doc.payment.method}${doc.payment.reference ? ` · ${doc.payment.reference}` : ""}`}
          r={doc.cash ? `${money(doc.cash.received)} / change ${money(doc.cash.change)}` : money(doc.paid)}
        />
        {doc.due > 0 && <Row l={<b>Due</b>} r={<b>{money(doc.due)}</b>} />}
      </div>
      <Void doc={doc} />
      <div className="mt-1.5 flex items-center justify-between gap-2 border-t border-black pt-1.5">
        <p className="min-w-0 font-semibold">
          {footer(s)}
          {doc.pointsEarned > 0 && <span className="block font-normal">+{doc.pointsEarned} points</span>}
        </p>
        {qr && s.receiptShowQr && <div className="size-[14mm] shrink-0 [&_svg]:size-full" dangerouslySetInnerHTML={{ __html: qr }} />}
      </div>
    </div>
  );
}
