/** Custom name keychain maker: fonts, rules and the order text the workshop reads. */

export const NAME_KC_SLUG = "custom-name-keychain";
export const NAME_KC_PATH = "/name-keychain";

export const MAX_CHARS = 12;
export const MAX_LINES = 2;
/** Letters the printer can cut cleanly: English letters, numbers and a few marks. */
export const ALLOWED = /^[A-Za-z0-9 .&'!-]*$/;
export const ALLOWED_HINT = "English letters, numbers, space and . & ' ! -";

export type KcStyle = "single" | "layered";
export const STYLE_OPTION: Record<KcStyle, string> = { single: "Single colour", layered: "Two-colour layered" };

/** Our own names for each typeface; `css` matches the CSS variable set in name-keychain-fonts.ts. */
export const KC_FONTS = [
  { key: "wave", label: "Wave", family: "Pacifico", css: "var(--kc-wave)" },
  { key: "retro", label: "Retro", family: "Lobster", css: "var(--kc-retro)" },
  { key: "brush", label: "Brush", family: "Kaushan Script", css: "var(--kc-brush)" },
  { key: "candy", label: "Candy", family: "Leckerli One", css: "var(--kc-candy)" },
  { key: "classic", label: "Classic", family: "Grand Hotel", css: "var(--kc-classic)" },
  { key: "rounded", label: "Rounded", family: "Fredoka Bold", css: "var(--kc-rounded)" },
  { key: "chunky", label: "Chunky", family: "Titan One", css: "var(--kc-chunky)" },
  { key: "block", label: "Block", family: "Bungee", css: "var(--kc-block)" },
  { key: "comic", label: "Comic", family: "Luckiest Guy", css: "var(--kc-comic)" },
] as const;
export type KcFontKey = (typeof KC_FONTS)[number]["key"];
export const fontOf = (key: string) => KC_FONTS.find((f) => f.key === key) ?? KC_FONTS[0];

export type KcColor = { id: string; name: string; hex: string; material: string };

export type NameDesign = {
  lines: string[];
  font: KcFontKey;
  style: KcStyle;
  base: KcColor;
  /** Letter colour; only for the layered style. */
  letter?: KcColor | null;
};

/** Cleans one line: allowed characters only, single spaces, at most MAX_CHARS. */
export const cleanLine = (s: string) =>
  s
    .replace(/[^A-Za-z0-9 .&'!-]/g, "")
    .replace(/\s{2,}/g, " ")
    .slice(0, MAX_CHARS);

export const designLines = (d: Pick<NameDesign, "lines">) => d.lines.map((l) => l.trim()).filter(Boolean).slice(0, MAX_LINES);

const colorText = (c: KcColor) => `${c.name}${c.material ? ` ${c.material}` : ""}`;

/** What goes on the order (order_items.details, max 300 characters) so the workshop can print it. */
export function designSummary(d: NameDesign) {
  const [first, second] = designLines(d);
  const f = fontOf(d.font);
  const parts = [
    `Name: ${first}`,
    second ? `Line 2: ${second}` : null,
    `Font: ${f.label} (${f.family})`,
    d.style === "layered" && d.letter ? `Base: ${colorText(d.base)}` : `Colour: ${colorText(d.base)}`,
    d.style === "layered" && d.letter ? `Letters: ${colorText(d.letter)}` : null,
  ].filter(Boolean);
  return parts.join(" | ").slice(0, 300);
}

/** Pairs that read well; used for the "Try these" suggestions when both colours are in stock. */
export const GOOD_PAIRS: [string, string][] = [
  ["black", "white"],
  ["white", "black"],
  ["purple", "white"],
  ["red", "white"],
  ["blue", "white"],
  ["black", "yellow"],
  ["pink", "white"],
  ["navy", "gold"],
  ["green", "white"],
  ["black", "gold"],
];
