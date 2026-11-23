"use client";

import { useEffect, useRef } from "react";
import JsBarcode from "jsbarcode";

/** A Code 128 barcode drawn as SVG, sharp at any print size. */
export function BarcodeSvg({ value, height = 40, barWidth = 2, className }: { value: string; height?: number; barWidth?: number; className?: string }) {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    try {
      JsBarcode(ref.current, value, { format: "CODE128", displayValue: false, margin: 0, height, width: barWidth, background: "transparent" });
    } catch {
      // An invalid value leaves the SVG empty rather than breaking the page.
    }
  }, [value, height, barWidth]);
  return <svg ref={ref} className={className} role="img" aria-label={`Barcode ${value}`} />;
}
