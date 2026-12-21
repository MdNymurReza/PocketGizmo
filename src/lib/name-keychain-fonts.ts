import { Bungee, Fredoka, Grand_Hotel, Kaushan_Script, Leckerli_One, Lobster, Luckiest_Guy, Pacifico, Titan_One } from "next/font/google";

/** Keychain typefaces, loaded only where the maker or a design preview is shown. */
const wave = Pacifico({ weight: "400", subsets: ["latin"], variable: "--kc-wave", display: "swap" });
const retro = Lobster({ weight: "400", subsets: ["latin"], variable: "--kc-retro", display: "swap" });
const brush = Kaushan_Script({ weight: "400", subsets: ["latin"], variable: "--kc-brush", display: "swap" });
const candy = Leckerli_One({ weight: "400", subsets: ["latin"], variable: "--kc-candy", display: "swap" });
const classic = Grand_Hotel({ weight: "400", subsets: ["latin"], variable: "--kc-classic", display: "swap" });
const rounded = Fredoka({ weight: "700", subsets: ["latin"], variable: "--kc-rounded", display: "swap" });
const chunky = Titan_One({ weight: "400", subsets: ["latin"], variable: "--kc-chunky", display: "swap" });
const block = Bungee({ weight: "400", subsets: ["latin"], variable: "--kc-block", display: "swap" });
const comic = Luckiest_Guy({ weight: "400", subsets: ["latin"], variable: "--kc-comic", display: "swap" });

/** Put this class on a wrapper so the --kc-* variables are available inside it. */
export const kcFontVars = [wave, retro, brush, candy, classic, rounded, chunky, block, comic].map((f) => f.variable).join(" ");
