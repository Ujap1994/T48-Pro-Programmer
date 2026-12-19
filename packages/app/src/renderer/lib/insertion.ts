/**
 * Pure SVG builder for the "how to insert the chip" graphic. The T48's ZIF
 * socket has 48 pin positions (2 x 24). Direct (DIP) chips are drawn aligned to
 * the lower end of the socket, away from the lever, with the notch and pin 1 at
 * that lower end (pin 1 bottom right); surface-mount
 * packages need an adapter and get an explanation instead.
 */

export interface InsertionLabels {
  pin1: string;
  lever: string;
  adapter: string;
  unverified: string;
}

export interface InsertionInput {
  label: string;
  pinCount: number;
  chipName: string;
  /** False while the placement for this package has not been confirmed on hardware. */
  verified: boolean;
}

export type InsertionKind = { kind: "direct"; pins: number } | { kind: "adapter"; label: string };

const ZIF_ROWS = 24;
const MAX_DIRECT_PINS = ZIF_ROWS * 2;

export function insertionKind(label: string): InsertionKind {
  const dip = /^DIP(\d+)$/.exec(label);
  if (dip) {
    const pins = Number(dip[1]);
    if (pins >= 4 && pins <= MAX_DIRECT_PINS) return { kind: "direct", pins };
  }
  return { kind: "adapter", label };
}

const escapeXml = (text: string): string =>
  text.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );

function wrap(text: string, maxChars: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    if (line && (line + " " + word).length > maxChars) {
      lines.push(line);
      line = word;
    } else {
      line = line ? `${line} ${word}` : word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

const tspans = (lines: string[], x: number): string =>
  lines.map((l, i) => `<tspan x="${x}" dy="${i === 0 ? 0 : 14}">${escapeXml(l)}</tspan>`).join("");

export function buildInsertionSvg(input: InsertionInput, labels: InsertionLabels): string {
  const kind = insertionKind(input.label);
  const name = escapeXml(input.chipName);
  const shortName = escapeXml(
    input.chipName.length > 16 ? `${input.chipName.slice(0, 15)}…` : input.chipName,
  );
  if (kind.kind === "adapter") {
    return (
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 150" role="img" class="insertion adapter">` +
      `<title>${name} (${escapeXml(input.label)})</title>` +
      `<rect x="40" y="30" width="280" height="70" rx="8" class="adapter-box"/>` +
      `<text x="180" y="55" text-anchor="middle" class="chip-name">${name}</text>` +
      `<text x="180" y="75" text-anchor="middle" class="adapter-text">${escapeXml(input.label)}</text>` +
      `<text x="180" y="125" text-anchor="middle" class="adapter-note">${escapeXml(labels.adapter)}</text>` +
      `</svg>`
    );
  }

  const pins = kind.pins + (kind.pins % 2);
  const perSide = pins / 2;
  const pitch = 14;
  const socketTop = 56;
  const colLeft = 125;
  const colRight = 235;
  const y0 = socketTop + 14 + (ZIF_ROWS - perSide) * pitch; // chip aligned to the lower end
  const rowY = (row: number): number => y0 + row * pitch;
  const bodyTop = rowY(0) - 8;
  const bodyHeight = (perSide - 1) * pitch + 16;

  const holes: string[] = [];
  for (let r = 0; r < ZIF_ROWS; r++) {
    const y = socketTop + 14 + r * pitch;
    holes.push(
      `<circle cx="${colLeft}" cy="${y}" r="2.2" class="hole"/><circle cx="${colRight}" cy="${y}" r="2.2" class="hole"/>`,
    );
  }

  // Like the real socket (confirmed with a photo and the IC symbol printed on the programmer): the
  // notch and pin 1 are at the lower end. Pins 1..n run up the right column, n+1..2n down the left.
  const pinMarks: string[] = [];
  for (let n = 1; n <= pins; n++) {
    const right = n <= perSide;
    const row = right ? perSide - n : n - perSide - 1;
    const x = right ? colRight - 6 : colLeft - 6;
    pinMarks.push(
      `<rect data-pin="${n}" x="${x}" y="${rowY(row) - 3}" width="12" height="6" rx="1.5" class="pin${n === 1 ? " pin1" : ""}"/>`,
    );
  }
  const bodyBottom = bodyTop + bodyHeight;

  const warn = input.verified
    ? ""
    : `<rect class="unverified-outline" x="${colLeft - 16}" y="${bodyTop - 8}" width="${colRight - colLeft + 32}" height="${bodyHeight + 16}" rx="6" fill="none"/>` +
      `<text class="unverified" x="180" y="${socketTop + 14 + ZIF_ROWS * pitch + 18}" text-anchor="middle">${tspans(wrap(labels.unverified, 44), 180)}</text>`;

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 ${socketTop + 14 + ZIF_ROWS * pitch + 70}" role="img" class="insertion direct">` +
    `<title>${name} (${escapeXml(input.label)})${input.verified ? "" : " - " + escapeXml(labels.unverified)}</title>` +
    `<rect x="90" y="${socketTop - 6}" width="180" height="${ZIF_ROWS * pitch + 28}" rx="10" class="socket"/>` +
    `<rect x="90" y="18" width="180" height="22" rx="6" class="lever"/>` +
    `<text x="180" y="33" text-anchor="middle" class="lever-text">${escapeXml(labels.lever)}</text>` +
    holes.join("") +
    `<rect x="${colLeft + 10}" y="${bodyTop}" width="${colRight - colLeft - 20}" height="${bodyHeight}" rx="3" class="chip"/>` +
    `<path d="M ${colLeft + 45} ${bodyBottom} a 10 10 0 0 1 20 0" class="notch"/>` +
    pinMarks.join("") +
    `<circle data-pin1="true" cx="${colRight - 20}" cy="${bodyBottom - 12}" r="3.2" class="pin1-dot"/>` +
    `<text x="${colRight + 22}" y="${rowY(perSide - 1) + 3.5}" text-anchor="start" class="pin1-label">${escapeXml(labels.pin1)}</text>` +
    `<text x="180" y="${bodyTop + bodyHeight / 2 + 4}" text-anchor="middle" class="chip-name">${shortName}</text>` +
    warn +
    `</svg>`
  );
}
