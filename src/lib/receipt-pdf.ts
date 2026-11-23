import "server-only";

/** The built-in PDF fonts only cover Latin characters, so emoji and other scripts are left out. */
export const clean = (s: string | null | undefined) =>
  String(s ?? "")
    .replace(/[–—−]/g, "-")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/৳/g, "Tk ")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, "");

/** Money for PDFs: "Tk 1,250" (the standard fonts have no ৳). */
export const tk = (n: number) => `Tk ${Number(n).toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

/** Splits text into lines that fit the width. */
export function wrapText(s: string, width: number, measure: (t: string) => number) {
  const words = clean(s).split(/\s+/).filter(Boolean);
  const out: string[] = [];
  let cur = "";
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (measure(next) > width && cur) {
      out.push(cur);
      cur = w;
    } else cur = next;
  }
  if (cur) out.push(cur);
  return out;
}
