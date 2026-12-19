/** Renders the app icon (SVG, the source of truth) to the PNG that electron-builder turns into .icns/.ico. */
import { readFileSync, writeFileSync } from "node:fs";
import { Resvg } from "@resvg/resvg-js";

const svg = readFileSync("packages/app/assets/icon.svg", "utf8");
const png = new Resvg(svg, { fitTo: { mode: "width", value: 1024 } }).render().asPng();
writeFileSync("packages/app/build/icon.png", png);
console.log(`wrote packages/app/build/icon.png (${png.length} bytes)`);
