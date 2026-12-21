import type { NameDesign } from "@/lib/name-keychain";
import { designLines, fontOf } from "@/lib/name-keychain";
import { cn } from "@/lib/utils";

/** Small stand-in picture for a name keychain line: the keychain colours with the first letters. */
export function DesignThumb({ design, className }: { design: NameDesign; className?: string }) {
  const name = designLines(design)[0] ?? "";
  const letter = design.style === "layered" && design.letter ? design.letter.hex : "#ffffff";
  return (
    <div
      className={cn("relative grid place-items-center overflow-hidden rounded-lg border border-line", className)}
      style={{ background: design.base.hex }}
      aria-hidden
    >
      <span className="absolute top-1.5 left-1.5 size-2.5 rounded-full border-2 border-white/80 bg-black/10" />
      <span className="px-1 text-center text-lg leading-none font-bold break-all" style={{ color: letter, textShadow: "0 1px 2px rgba(0,0,0,.25)" }}>
        {name.slice(0, 6) || "Aa"}
      </span>
    </div>
  );
}

/** One-line description of a design for cart and checkout. */
export function designCaption(d: NameDesign) {
  const [first, second] = designLines(d);
  const colours = d.style === "layered" && d.letter ? `${d.base.name} + ${d.letter.name}` : d.base.name;
  return { title: `“${first}”${second ? ` / “${second}”` : ""}`, sub: `${fontOf(d.font).label} font · ${colours}` };
}
