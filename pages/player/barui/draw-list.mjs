// Reads the UI channel's draw list, format 4, and flattens it into ops for the painter.
// Format: docs/snapshot.md, "UI channel". Writer: lua/record.lua.
// Ops are in view pixels, y up. A "tri" op has 8 floats a vertex: x y u v r g b a, colour 0..1.

const NEWLINE = 10;
const INHERIT = -1;
const ALPHA_BLEND = [770, 771];
const WHITE = [255, 255, 255, 255];
const IDENTITY = [1, 0, 0, 1, 0, 0];

function lineReader(bytes) {
  const decoder = new TextDecoder();
  let at = 0;
  return {
    done: () => at >= bytes.length,
    line() {
      let end = bytes.indexOf(NEWLINE, at);
      if (end < 0) end = bytes.length;
      const text = decoder.decode(bytes.subarray(at, end));
      at = end + 1;
      return text;
    },
    take(count) {
      const taken = bytes.slice(at, at + count);
      at += count + 1; // the bytes and their newline
      return taken;
    },
  };
}

const numbers = (words, from) => words.slice(from).map(Number);

// Primitive flags, as record.lua writes them.
const COLOUR_INHERIT = 1;
const COLOUR_ONE = 2;
const WITH_UV = 4;

// GL primitive modes: 4 to 9 are triangles, 1 to 3 segments.
const GL_LINES = 1;
const GL_LINE_LOOP = 2;
const GL_TRIANGLES = 4;
const GL_TRIANGLE_STRIP = 5;
const GL_QUADS = 7;
const GL_QUAD_STRIP = 8;

function triangleCorners(mode, count) {
  const out = [];
  if (mode === GL_TRIANGLES) for (let i = 0; i + 2 < count; i += 3) out.push(i, i + 1, i + 2);
  else if (mode === GL_TRIANGLE_STRIP) for (let i = 2; i < count; i++) out.push(i - 2, i - 1, i);
  else if (mode === GL_QUADS)
    for (let i = 0; i + 3 < count; i += 4) out.push(i, i + 1, i + 2, i, i + 2, i + 3);
  else if (mode === GL_QUAD_STRIP)
    for (let i = 0; i + 3 < count; i += 2) out.push(i, i + 1, i + 3, i, i + 3, i + 2);
  else for (let i = 2; i < count; i++) out.push(0, i - 1, i); // fan, polygon
  return out;
}

function segmentEnds(mode, count) {
  const out = [];
  if (mode === GL_LINES) for (let i = 0; i + 1 < count; i += 2) out.push(i, i + 1);
  else {
    for (let i = 1; i < count; i++) out.push(i - 1, i);
    if (mode === GL_LINE_LOOP && count > 2) out.push(count - 1, 0);
  }
  return out;
}

// x y [u v] [r g b a] per corner, no colour when inherited from the list's caller.
function cornerData(values, flags, withUv, corners) {
  const inherit = (flags & COLOUR_INHERIT) !== 0;
  const one = (flags & COLOUR_ONE) !== 0;
  const colour = one ? values.slice(0, 4) : null;
  const read = (withUv ? 4 : 2) + (inherit || one ? 0 : 4); // numbers per vertex in the record
  const from = one ? 4 : 0;
  const stride = (withUv ? 4 : 2) + (inherit ? 0 : 4);
  const out = new Float32Array(corners.length * stride);
  corners.forEach((corner, i) => {
    const at = from + corner * read;
    const o = i * stride;
    const own = withUv ? 4 : 2;
    for (let k = 0; k < own; k++) out[o + k] = values[at + k];
    if (!inherit)
      for (let k = 0; k < 4; k++) out[o + own + k] = one ? colour[k] : values[at + own + k];
  });
  return { stride, count: corners.length, values: out };
}

function triangles(w) {
  const [texture, src, dst, flags, mode, count] = numbers(w, 1).slice(0, 6);
  const withUv = (flags & WITH_UV) !== 0;
  const data = cornerData(numbers(w, 7), flags, withUv, triangleCorners(mode, count));
  return {
    kind: "tri",
    texture,
    src,
    dst,
    inherit: (flags & COLOUR_INHERIT) !== 0,
    withUv,
    ...data,
  };
}

function lines(w) {
  const [src, dst, flags, width, mode, count] = numbers(w, 1).slice(0, 6);
  const data = cornerData(numbers(w, 7), flags, false, segmentEnds(mode, count));
  return { kind: "line", src, dst, inherit: (flags & COLOUR_INHERIT) !== 0, width, ...data };
}

function text(w, reader) {
  const v = numbers(w, 1);
  return {
    kind: "text",
    font: v[0],
    size: v[1],
    x: v[2],
    y: v[3],
    colour: v.slice(4, 8),
    outline: v.slice(8, 12),
    flags: v[12],
    bytes: reader.take(v[13]),
  };
}

function call(w) {
  const v = numbers(w, 2);
  return {
    kind: "call",
    list: w[1],
    m: v.slice(0, 6),
    texture: v[6],
    src: v[7],
    dst: v[8],
    colour: v.slice(9, 13),
    uv: v.length >= 15 ? v.slice(13, 15) : null, // the texture matrix's offset, if any
  };
}

function clip(w) {
  return { kind: "clip", rect: w.length >= 5 ? numbers(w, 1).slice(0, 4) : null };
}

const panel = (w) => ({ kind: "panel", name: w.slice(1).join(" ") });

const ITEMS = { G: triangles, L: lines, K: call, S: clip, W: panel };

const HEADER = {
  U: (parsed, w) =>
    Object.assign(parsed, { width: Number(w[2]), height: Number(w[3]), number: Number(w[4]) }),
  X: (parsed, w) => parsed.textures.set(Number(w[1]), w.slice(2).join(" ")),
  F: (parsed, w) => parsed.fonts.set(Number(w[1]), fontOf(w)),
};

// Lists a definition is held after it was last carried. record.lua refers only within 300.
export const HELD_LISTS = 600;

function kept(parsed, key) {
  const items = parsed.held.get(key)?.items;
  if (items) parsed.lists.set(key, items);
  else parsed.missing.push(key);
}

// held: key -> {items, at: the newest list that carried it}.
function holdDefinitions(parsed) {
  for (const [key, held] of parsed.held)
    if (parsed.number - held.at > HELD_LISTS) parsed.held.delete(key);
  for (const [key, items] of parsed.lists) parsed.held.set(key, { items, at: parsed.number });
}

export function parseDrawList(bytes, previous = null) {
  const reader = lineReader(bytes);
  const parsed = { width: 0, height: 0, number: 0, textures: new Map(), fonts: new Map() };
  Object.assign(parsed, { lists: new Map(), screen: [], missing: [] });
  parsed.held = new Map(previous?.held);
  let into = parsed.screen;
  while (!reader.done()) {
    const w = reader.line().split(" ");
    const kind = w[0];
    if (HEADER[kind]) HEADER[kind](parsed, w);
    else if (kind === "D") {
      into = [];
      parsed.lists.set(w[1], into);
    } else if (kind === "E") into = parsed.screen;
    else if (kind === "=") kept(parsed, w[1]);
    else if (kind === "P") into.push(text(w, reader));
    else if (ITEMS[kind]) into.push(ITEMS[kind](w));
  }
  holdDefinitions(parsed);
  return parsed;
}

function fontOf(w) {
  const [px, outlinePx, outlineWeight] = numbers(w, 3);
  return { file: w[2], px, outlinePx, outlineWeight };
}

// m then n applied first.
export function multiply(m, n) {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

const scaleOf = (m) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));

// What a list's item leaves to its caller, taken from the caller's state.
function stateOf(item, outer) {
  const inheritsBlend = item.src === 0 && item.dst === 0;
  return {
    texture: item.texture === INHERIT ? outer.texture : item.texture,
    blend: inheritsBlend ? outer.blend : [item.src, item.dst],
    colour: item.colour && item.colour[0] !== INHERIT ? item.colour : outer.colour,
  };
}

function flatVertices(item, ctx, colour) {
  const { stride, count, values, withUv } = item;
  const [du, dv] = ctx.uv;
  const out = new Float32Array(count * 8);
  const m = ctx.m;
  for (let i = 0; i < count; i++) {
    const at = i * stride;
    const x = values[at];
    const y = values[at + 1];
    const o = i * 8;
    out[o] = m[0] * x + m[2] * y + m[4];
    out[o + 1] = m[1] * x + m[3] * y + m[5];
    out[o + 2] = withUv ? values[at + 2] + du : 0;
    out[o + 3] = withUv ? values[at + 3] + dv : 0;
    const c = withUv ? at + 4 : at + 2;
    for (let k = 0; k < 4; k++) out[o + 4 + k] = (item.inherit ? colour[k] : values[c + k]) / 255;
  }
  return out;
}

function lineQuads(item, ctx, colour) {
  const flat = flatVertices(item, ctx, colour);
  const half = Math.max(0.5, (item.width * scaleOf(ctx.m)) / 2);
  const out = [];
  for (let i = 0; i + 1 < item.count; i += 2) {
    const a = flat.subarray(i * 8, i * 8 + 8);
    const b = flat.subarray(i * 8 + 8, i * 8 + 16);
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const nx = (-(b[1] - a[1]) / length) * half;
    const ny = ((b[0] - a[0]) / length) * half;
    for (const [v, s] of [
      [a, 1],
      [b, 1],
      [b, -1],
      [a, 1],
      [b, -1],
      [a, -1],
    ])
      out.push(v[0] + s * nx, v[1] + s * ny, 0, 0, v[4], v[5], v[6], v[7]);
  }
  return Float32Array.from(out);
}

function walk(items, ctx, parsed, out, depth) {
  if (depth > 32) return; // a list that calls itself
  for (const item of items) {
    if (item.kind === "panel") ctx.panel = item.name;
    else if (item.kind === "clip") out.push(item);
    else if (item.kind === "text") out.push(flatText(item, ctx));
    else if (item.kind === "call") walkCall(item, ctx, parsed, out, depth);
    else out.push(flatShape(item, ctx, parsed));
  }
}

function walkCall(item, ctx, parsed, out, depth) {
  const list = parsed.lists.get(item.list);
  if (!list) return;
  const state = stateOf(item, ctx);
  const uv = item.uv ?? ctx.uv;
  const inner = { ...state, m: multiply(ctx.m, item.m), uv, panel: ctx.panel };
  walk(list, inner, parsed, out, depth + 1);
}

function flatShape(item, ctx, parsed) {
  const { texture, blend, colour } = stateOf(item, ctx);
  const vertices =
    item.kind === "tri" ? flatVertices(item, ctx, colour) : lineQuads(item, ctx, colour);
  const name = item.kind === "tri" && texture > 0 ? (parsed.textures.get(texture) ?? null) : null;
  return { kind: "tri", texture: name, blend, vertices, panel: ctx.panel };
}

function flatText(item, ctx) {
  const m = ctx.m;
  return {
    ...item,
    x: m[0] * item.x + m[2] * item.y + m[4],
    y: m[1] * item.x + m[3] * item.y + m[5],
    size: item.size * scaleOf(m),
    panel: ctx.panel,
  };
}

export function flatten(parsed) {
  const out = [];
  const screen = {
    m: IDENTITY,
    texture: 0,
    blend: ALPHA_BLEND,
    colour: WHITE,
    uv: [0, 0],
    panel: null,
  };
  walk(parsed.screen, screen, parsed, out, 0);
  return out;
}

// [x0, y0, x1, y1] in view pixels, y up.
export function boundsOf(op) {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < op.vertices.length; i += 8) {
    const [x, y] = [op.vertices[i], op.vertices[i + 1]];
    [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
  }
  return [x0, y0, x1, y1];
}

// Whether (x, y) is within op's bounds. The camera asks it of every picture in each frame, so it makes
// no garbage.
export function boundsHold(op, x, y) {
  const { vertices } = op;
  let [left, right, below, above] = [false, false, false, false];
  for (let i = 0; i < vertices.length; i += 8) {
    left ||= vertices[i] <= x;
    right ||= vertices[i] >= x;
    below ||= vertices[i + 1] <= y;
    above ||= vertices[i + 1] >= y;
  }
  return left && right && below && above;
}

// Splits at BAR's colour codes: 255 r g b, 254 and eight bytes, 8 restores the line's colour.
export function textRuns(bytes) {
  const decoder = new TextDecoder();
  const runs = [];
  let colour = null;
  let start = 0;
  const flush = (end) => {
    if (end > start) runs.push({ colour, text: decoder.decode(bytes.subarray(start, end)) });
  };
  for (let i = 0; i < bytes.length; ) {
    const b = bytes[i];
    const skip = b === 255 ? 4 : b === 254 ? 9 : b === 8 ? 1 : 0;
    if (skip === 0) {
      i++;
      continue;
    }
    flush(i);
    colour = b === 8 ? null : [bytes[i + 1], bytes[i + 2], bytes[i + 3]];
    i += skip;
    start = i;
  }
  flush(bytes.length);
  return runs;
}
