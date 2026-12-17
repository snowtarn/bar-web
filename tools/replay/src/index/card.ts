// A replay's preview card: the 1200 by 630 picture a link to its watch page shows in Discord,
// Slack and the like (og:image). The map's minimap fills the picture, darkened; the map itself
// stands framed on the right at its proportions; on the left are the site's mark, the matchup,
// the map's name, the game's length and date. Made once per replay when it is published and
// stored under replays/cards/ (immutable: the name is the replay's id), about 100 KB as a JPEG.
// Needs no GPU and no engine: the minimap is in the map's SMF (or in the minimap file the
// bucket holds of it, for replays published before cards).
import jpeg from "jpeg-js";
import { decodeBc1, readSmf } from "../../../../renderer/ts/assets/src/index.ts";
import { fitIn, resample, type Size } from "../common/resample.ts";
import { type Canvas, drawText, fitted, type Rgb, textWidth } from "../common/text.ts";
import { rgbJpeg } from "./thumbs.ts";

export const CARD_SIZE: Size = { width: 1200, height: 630 };
const QUALITY = 82;
const MINIMAP_SIDE = 1024;
const MINIMAP_LEVEL_BYTES = (MINIMAP_SIDE * MINIMAP_SIDE) / 2; // BC1: half a byte a pixel

const MARGIN = 64;
const TEXT_WIDTH = 560;
const FRAME_BOX: Size = { width: 460, height: 460 };
const FRAME_CENTRE = { x: 900, y: 315 };
const WHITE: Rgb = [255, 255, 255];
const DIM: Rgb = [176, 186, 204];
const ACCENT: Rgb = [255, 170, 40];
const PANEL: Rgb = [14, 18, 26];

/** The card's replay: what the index entry holds. */
export interface CardInfo {
  teams: string[][];
  map: string;
  durationS: number;
  date: string | null; // ISO 8601
}

/** The map's picture: its (square) minimap, drawn at the proportions of `width` by `height`. */
export interface CardMap {
  minimap: { width: number; height: number; data: Uint8Array }; // RGBA
  width: number;
  height: number;
}

/** The card's file, from replays/. */
export const cardPath = (id: string) => `cards/${id}.jpg`;

/** The map picture of a map's SMF file. */
export function cardMapOfSmf(smf: Uint8Array): CardMap {
  const map = readSmf(smf);
  const level = map.minimap[0];
  if (!level) throw new Error("the map has no minimap");
  return { minimap: decodeBc1(level), width: map.width, height: map.height };
}

/**
 * The map picture of the map's published files: its minimap file unpacked (thumbs.ts's
 * minimapFile: the nine levels, which Brotli packs) and its thumbnail, which has the map's
 * proportions.
 */
export function cardMapOfFiles(levels: Uint8Array, thumbnail: Uint8Array): CardMap {
  const data = levels.slice(0, MINIMAP_LEVEL_BYTES);
  const level = { width: MINIMAP_SIDE, height: MINIMAP_SIDE, data };
  const { width, height } = jpeg.decode(thumbnail, { useTArray: true });
  return { minimap: decodeBc1(level), width, height };
}

const mix = (a: number, b: number, t: number) => a * (1 - t) + b * t;

// The minimap stretched over the whole card (cropped to its proportions), darkened more to the left.
function backdrop(map: CardMap): Canvas {
  const { width, height } = CARD_SIZE;
  const side = map.minimap.width;
  const shown = Math.round((side * height) / width); // the rows of the minimap the card shows
  const centred = {
    width: side,
    height: shown,
    data: map.minimap.data.subarray(((side - shown) >> 1) * side * 4),
  };
  const data = resample(centred, width, height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const shade = mix(0.82, 0.4, x / width);
      for (let c = 0; c < 3; c++) {
        const at = (y * width + x) * 3 + c;
        data[at] = Math.round(mix(data[at] as number, PANEL[c] as number, shade));
      }
    }
  return { width, height, data };
}

function fillRect(canvas: Canvas, x: number, y: number, size: Size, colour: Rgb) {
  for (let row = y; row < y + size.height; row++)
    for (let col = x; col < x + size.width; col++)
      canvas.data.set(colour, (row * canvas.width + col) * 3);
}

// The map at its proportions in a frame, centred on the right.
function drawMap(canvas: Canvas, map: CardMap) {
  const size = fitIn(map.width, map.height, FRAME_BOX);
  const x = Math.round(FRAME_CENTRE.x - size.width / 2);
  const y = Math.round(FRAME_CENTRE.y - size.height / 2);
  const border = 6;
  fillRect(
    canvas,
    x - border,
    y - border,
    { width: size.width + 2 * border, height: size.height + 2 * border },
    PANEL,
  );
  const pixels = resample(map.minimap, size.width, size.height);
  for (let row = 0; row < size.height; row++)
    canvas.data.set(
      pixels.subarray(row * size.width * 3, (row + 1) * size.width * 3),
      ((y + row) * canvas.width + x) * 3,
    );
}

const MAX_NAMES = 3;

const day = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });

function lengthOf(seconds: number): string {
  const minutes = Math.max(Math.round(seconds / 60), 1);
  return minutes >= 60 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : `${minutes} min`;
}

/** A side's names: the first few, then how many more. */
export function sideNames(names: string[]): string {
  const more = names.length - MAX_NAMES;
  return more > 0 ? `${names.slice(0, MAX_NAMES).join(", ")} +${more}` : names.join(", ");
}

/** The matchup as the card's lines: [text, size, colour]. A duel is the two names; bigger games say their size first. */
export function matchupLines(teams: string[][]): [string, number, Rgb][] {
  if (teams.length === 0) return [];
  if (teams.every((t) => t.length === 1) && teams.length === 2)
    return [
      [sideNames(teams[0] as string[]), 64, WHITE],
      ["vs", 36, ACCENT],
      [sideNames(teams[1] as string[]), 64, WHITE],
    ];
  const lines: [string, number, Rgb][] = [[teams.map((t) => t.length).join("v"), 110, WHITE]];
  teams.slice(0, 4).forEach((team, i) => {
    if (i > 0) lines.push(["vs", 28, ACCENT]);
    lines.push([sideNames(team), 32, WHITE]);
  });
  return lines;
}

// The line's text shrunk (to 60 % of its size) and then cut to fit the text column.
function drawFitted(
  canvas: Canvas,
  text: string,
  y: number,
  size: number,
  colour: Rgb,
  x = MARGIN,
) {
  const width = TEXT_WIDTH - (x - MARGIN);
  let px = size;
  while (px > size * 0.6 && textWidth(text, px) > width) px -= 2;
  drawText(canvas, fitted(text, px, width), x, y, px, colour);
}

function drawMatchup(canvas: Canvas, teams: string[][]) {
  const lines = matchupLines(teams);
  const height = lines.reduce((sum, [, size]) => sum + size * 1.25, 0);
  let y = Math.round(300 - height / 2 + 40);
  for (const [text, size, colour] of lines) {
    y += size * 1.25;
    drawFitted(canvas, text, Math.round(y - size * 0.25), size, colour);
  }
}

function drawFooter(canvas: Canvas, info: CardInfo) {
  const facts = [lengthOf(info.durationS), ...(info.date ? [day(info.date)] : [])].join("  ·  ");
  drawFitted(canvas, info.map, 538, 36, WHITE);
  drawFitted(canvas, facts, 585, 30, DIM);
}

function drawMark(canvas: Canvas) {
  fillRect(canvas, MARGIN, 56, { width: 10, height: 38 }, ACCENT);
  drawText(canvas, "BAR replays", MARGIN + 26, 90, 36, WHITE);
}

/** The card of a replay on a map, as a JPEG. */
export function drawCard(info: CardInfo, map: CardMap): Uint8Array {
  const canvas = backdrop(map);
  drawMap(canvas, map);
  drawMark(canvas);
  drawMatchup(canvas, info.teams);
  drawFooter(canvas, info);
  return rgbJpeg(canvas, canvas.data, QUALITY);
}

/** The site's card: its name and a few lines about it, over a map as a replay's card has it. */
export interface SiteCardText {
  name: string;
  lines: string[];
  footer: string;
}

function drawSiteText(canvas: Canvas, text: SiteCardText) {
  fillRect(canvas, MARGIN, 150, { width: 14, height: 92 }, ACCENT);
  drawFitted(canvas, text.name, 232, 110, WHITE, MARGIN + 40);
  text.lines.forEach((line, i) => {
    drawFitted(canvas, line, 340 + i * 56, 44, WHITE);
  });
  drawFitted(canvas, text.footer, 560, 32, DIM);
}

/** The card every page of the site shows when linked (og:image), as a JPEG. */
export function drawSiteCard(text: SiteCardText, map: CardMap): Uint8Array {
  const canvas = backdrop(map);
  drawMap(canvas, map);
  drawSiteText(canvas, text);
  return rgbJpeg(canvas, canvas.data, QUALITY);
}
