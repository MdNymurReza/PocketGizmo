"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

type Box = { x: number; y: number; width: number; height: number };

const SIZE = 100; // first-line font size in SVG units
const SECOND = 0.6; // second line is smaller

/** Darken (amt < 0) or lighten (amt > 0) a #rrggbb colour. */
function shade(hex: string, amt: number) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const ch = (v: number) => Math.max(0, Math.min(255, Math.round(amt < 0 ? v * (1 + amt) : v + (255 - v) * amt)));
  const r = ch(n >> 16), g = ch((n >> 8) & 255), b = ch(n & 255);
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}
const isLight = (hex: string) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return false;
  const n = parseInt(m[1], 16);
  return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255 > 0.75;
};

/**
 * Live drawing of a name keychain: a backing plate that follows the letters, a tab with a real hole,
 * a metal split ring, and the letters on top (same colour, or a second colour when layered).
 */
export function KeychainPreview({
  lines,
  fontCss,
  base,
  letter,
  layered,
  placeholder = "Your name",
  className,
}: {
  lines: string[];
  fontCss: string;
  base: string;
  letter?: string | null;
  layered: boolean;
  placeholder?: string;
  className?: string;
}) {
  const uid = useId().replace(/:/g, "");
  const textRef = useRef<SVGGElement>(null);
  const [box, setBox] = useState<Box | null>(null);
  const shown = lines.filter((l) => l.trim());
  const empty = shown.length === 0;
  const text = empty ? [placeholder] : shown;

  const measure = useCallback(() => {
    const g = textRef.current;
    if (!g) return;
    try {
      const b = g.getBBox();
      if (b.width > 0) setBox({ x: b.x, y: b.y, width: b.width, height: b.height });
    } catch {
      /* not laid out yet */
    }
  }, []);

  useLayoutEffect(measure, [measure, text.join("\n"), fontCss]);
  useEffect(() => {
    // Web fonts arrive after the first paint: wait for this exact font, then measure again a few times.
    let alive = true;
    const again = () => alive && measure();
    const g = textRef.current?.querySelector("text");
    const family = g ? getComputedStyle(g).fontFamily : "";
    if (family && document.fonts?.load) document.fonts.load(`100px ${family}`, text.join(" ")).then(again, again);
    document.fonts?.ready.then(again);
    const timers = [80, 250, 600, 1200].map((ms) => setTimeout(again, ms));
    document.fonts?.addEventListener?.("loadingdone", again);
    return () => {
      alive = false;
      timers.forEach(clearTimeout);
      document.fonts?.removeEventListener?.("loadingdone", again);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [measure, fontCss, text.join("\n")]);

  const outline = SIZE * 0.3; // backing plate margin around the letters
  const b = box ?? { x: 0, y: -SIZE * 0.8, width: SIZE * 4, height: SIZE };
  const cy = b.y + b.height / 2;
  const tabR = SIZE * 0.34;
  const holeR = tabR * 0.45;
  const tabCx = b.x - outline * 0.15 - tabR * 0.55;
  const ringR = tabR * 1.35;
  const ringCx = tabCx - holeR - ringR * 0.55;

  const pad = SIZE * 0.35;
  const minX = ringCx - ringR - pad;
  const maxX = b.x + b.width + outline + pad;
  const minY = Math.min(b.y - outline, cy - ringR) - pad;
  const maxY = Math.max(b.y + b.height + outline, cy + ringR) + pad * 1.4;
  const vb = `${minX} ${minY} ${maxX - minX} ${maxY - minY}`;

  const letterFill = layered && letter ? letter : base;
  const edge = shade(base, isLight(base) ? -0.22 : -0.35);
  const letterEdge = shade(letterFill, isLight(letterFill) ? -0.25 : -0.4);

  const texts = (props: React.SVGProps<SVGTextElement>, keyPrefix: string) =>
    text.map((t, i) => (
      <text
        key={`${keyPrefix}${i}`}
        x={0}
        y={i === 0 ? 0 : SIZE * 1.02}
        fontSize={i === 0 ? SIZE : SIZE * SECOND}
        textAnchor="middle"
        dominantBaseline="alphabetic"
        {...props}
      >
        {t}
      </text>
    ));

  return (
    <svg viewBox={vb} className={cn("h-auto w-full", className)} role="img" aria-label={empty ? "Keychain preview" : `Keychain preview: ${shown.join(", ")}`}>
      <defs>
        <mask id={`hole-${uid}`} maskUnits="userSpaceOnUse" x={minX} y={minY} width={maxX - minX} height={maxY - minY}>
          <rect x={minX} y={minY} width={maxX - minX} height={maxY - minY} fill="white" />
          <circle cx={tabCx} cy={cy} r={holeR} fill="black" />
        </mask>
        <filter id={`shadow-${uid}`} filterUnits="userSpaceOnUse" x={minX} y={minY} width={maxX - minX} height={maxY - minY}>
          <feDropShadow dx="0" dy={SIZE * 0.08} stdDeviation={SIZE * 0.07} floodColor="#1b1530" floodOpacity="0.28" />
        </filter>
        <linearGradient id={`ring-${uid}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#f4f4f6" />
          <stop offset="0.5" stopColor="#a7a9b2" />
          <stop offset="1" stopColor="#e2e3e8" />
        </linearGradient>
      </defs>

      <g style={{ fontFamily: fontCss }} opacity={empty ? 0.55 : 1}>
        {/* Backing plate + tab, cut by the hole */}
        <g mask={`url(#hole-${uid})`} filter={`url(#shadow-${uid})`}>
          {texts({ fill: base, stroke: base, strokeWidth: outline * 2, strokeLinejoin: "round", strokeLinecap: "round" }, "b")}
          <rect x={tabCx} y={cy - tabR * 0.7} width={b.x - tabCx + outline} height={tabR * 1.4} rx={tabR * 0.4} fill={base} />
          <circle cx={tabCx} cy={cy} r={tabR} fill={base} />
          {/* a thin darker rim gives the plate some thickness */}
          <circle cx={tabCx} cy={cy} r={holeR + SIZE * 0.015} fill="none" stroke={edge} strokeWidth={SIZE * 0.03} />
        </g>

        {/* Letters */}
        <g ref={textRef}>
          {texts({ fill: letterFill, stroke: letterEdge, strokeWidth: SIZE * (layered ? 0.025 : 0.018), paintOrder: "stroke" }, "l")}
        </g>
      </g>

      {/* Split ring through the hole */}
      <circle cx={ringCx} cy={cy} r={ringR} fill="none" stroke={`url(#ring-${uid})`} strokeWidth={SIZE * 0.07} />
      <circle cx={ringCx} cy={cy} r={ringR - SIZE * 0.045} fill="none" stroke="#8d8f99" strokeOpacity="0.5" strokeWidth={SIZE * 0.012} />
    </svg>
  );
}
