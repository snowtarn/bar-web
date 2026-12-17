// Chat, the players' cameras and cursors, and where they clicked, from a replay
// file's bytes, for what the interface shows (the replay tool decodes chat and
// cameras for stats.json and cameras.json with it too):
//   NETMSG_CHAT (7);
//   BAR's camera broadcast in NETMSG_LUAMSG (50, payload "=", 2 validation bytes,
//     camera id + 1, the state's values as 14-bit floats, keys sorted);
//   BAR's cursor broadcast in NETMSG_LUAMSG (payload "£", 2 validation bytes, the
//     click byte, u16 x, u16 z; a position just off the map's low edge wraps, so
//     both are read as signed);
//   a player's order with a place, NETMSG_COMMAND (11: player, i32 command,
//     i32 timeout, u8 options, u32 count, f32 params; x, y, z first);
//   a map mark (a point), NETMSG_MAPDRAW (32: u8 size, player, action 0, i32 x,
//     i32 z, u8 from Lua, label).
// A packet's frame is the count of frame packets (ids 1 and 2) before it.
// Everything else is skipped. The demo framing is pages/player/data/demo.mjs's.

import { packets } from "./demo.mjs";

const NETMSG_KEYFRAME = 1;
const NETMSG_NEWFRAME = 2;
const NETMSG_CHAT = 7;
const NETMSG_COMMAND = 11;
const NETMSG_MAPDRAW = 32;
const NETMSG_LUAMSG = 50;
const SCRIPT_RULES = 100;
const LUA_HEAD = 7; // id, u16 size, u8 player, u16 script, u8 mode
const CAMERA_PREFIX = 3; // "=" and the validation string
const CURSOR_PREFIX = [0xc2, 0xa3]; // "£" in UTF-8
const CURSOR_LENGTH = 9; // prefix, validation, click byte, u16 x, u16 z
const COMMAND_HEAD = 17; // id, u16 size, player, i32 command, i32 timeout, u8 options, u32 count
const MAPDRAW_POINT = 0;
const MAPDRAW_POINT_HEAD = 13; // id, size, player, action, i32 x, i32 z, from Lua
const DESTINATIONS = { 252: "allies", 253: "spectators", 254: "all" };

// The keys each engine camera controller reports, by camera id, as BAR's camera broadcast packs them.
const BASE = ["fov", "px", "py", "pz", "dx", "dy", "dz"];
const ROT = ["rx", "ry", "rz"];
const FREE = [
  ..."gndOffset gravity slide scrollSpeed tiltSpeed velTime avelTime autoTilt".split(" "),
  ..."goForward invertAlt gndLock rx ry rz vx vy vz avx avy avz".split(" "),
];
const CONTROLLERS = [
  ["fps", ["oldHeight", ...ROT]],
  ["ta", ["height", "angle", "flipped"]],
  ["spring", ["dist", ...ROT]],
  ["rot", ["oldHeight", ...ROT]],
  ["free", FREE],
  ["ov", []],
  ["dolly", ROT],
  ["dummy", []],
];
// Lua's table.sort on strings: byte order, which is JavaScript's for ASCII.
export const CAMERA_KEYS = CONTROLLERS.map(([, extra]) => [...extra, ...BASE].sort());
const CAMERA_NAMES = CONTROLLERS.map(([name]) => name);

// CustomUnpackF14: 1 sign bit, 7 exponent bits (bias 64), 6 mantissa bits;
// exponent 0 is invalid (null), exponent 1 a denormal, code 64 zero.
export function unpackF14(code) {
  let exponent = code >> 6;
  const mantissa = code & 63;
  let sign = 1;
  if (exponent >= 128) {
    exponent -= 128;
    sign = -1;
  }
  if (exponent === 0) return null;
  let norm = 1;
  if (exponent === 1) [exponent, norm] = [2, 0];
  return sign * (norm + mantissa / 64) * 2 ** (exponent - 64);
}

// `count` 14-bit codes, most significant bit first, the padding zero; null if malformed.
export function unpackValues(bytes, count) {
  if (bytes.length !== Math.ceil((count * 14) / 8)) return null;
  const values = [];
  let bit = 0;
  const read = (n) => {
    let v = 0;
    for (let i = 0; i < n; i++, bit++) v = (v << 1) | ((bytes[bit >> 3] >> (7 - (bit & 7))) & 1);
    return v;
  };
  for (let i = 0; i < count; i++) {
    const value = unpackF14(read(14));
    if (value === null) return null;
    values.push(value);
  }
  return read(bytes.length * 8 - bit) === 0 ? values : null;
}

function text(bytes) {
  return new TextDecoder().decode(bytes);
}

// id, size, from, dest, text, NUL
function chat(packet, frame) {
  if (packet.length < 5 || packet[packet.length - 1] !== 0) return null;
  const dest = packet[3];
  return {
    frame,
    player: packet[2],
    to: DESTINATIONS[dest] ?? `player:${dest}`,
    text: text(packet.subarray(4, packet.length - 1)),
  };
}

// The camera state of a rules message's payload, or null.
function cameraState(payload) {
  if (payload.length <= CAMERA_PREFIX || payload[0] !== 0x3d) return null; // "="
  const mode = payload[CAMERA_PREFIX] - 1;
  const keys = CAMERA_KEYS[mode];
  if (!keys) return null;
  const values = unpackValues(payload.subarray(CAMERA_PREFIX + 1), keys.length);
  if (!values) return null;
  return {
    mode: CAMERA_NAMES[mode],
    state: Object.fromEntries(keys.map((k, i) => [k, values[i]])),
  };
}

function camera(packet, frame) {
  const decoded = cameraState(packet.subarray(LUA_HEAD));
  return decoded && { frame, player: packet[3], ...decoded };
}

// A signed 16-bit value from BAR's unsigned one (65474 is -62).
const signed16 = (v) => (v >= 0x8000 ? v - 0x10000 : v);

// The cursor's [x, z] of a rules message's payload, or null.
function cursorPosition(payload) {
  if (payload.length !== CURSOR_LENGTH) return null;
  if (payload[0] !== CURSOR_PREFIX[0] || payload[1] !== CURSOR_PREFIX[1]) return null;
  const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
  return [signed16(view.getUint16(5, true)), signed16(view.getUint16(7, true))];
}

// A rules message: a camera or a cursor (pushed flat: frame, player, x, z).
function luaMessage(packet, frame, out) {
  if (packet.length < LUA_HEAD) return;
  const view = new DataView(packet.buffer, packet.byteOffset, packet.byteLength);
  if (view.getUint16(1, true) !== packet.length) return;
  if (view.getUint16(4, true) !== SCRIPT_RULES) return;
  const payload = packet.subarray(LUA_HEAD);
  const cursor = cursorPosition(payload);
  if (cursor) out.cursors.push(frame, packet[3], cursor[0], cursor[1]);
  else pushIf(out.cameras, camera(packet, frame));
}

// An order given at a place: {frame, player, command, x, z}, or null.
function command(packet, frame) {
  if (packet.length < COMMAND_HEAD) return null;
  const view = new DataView(packet.buffer, packet.byteOffset, packet.byteLength);
  const count = view.getUint32(13, true);
  if (view.getUint16(1, true) !== packet.length || packet.length !== COMMAND_HEAD + 4 * count)
    return null;
  if (count < 3) return null; // no place: a unit, or nothing
  const at = (i) => view.getFloat32(COMMAND_HEAD + 4 * i, true);
  const [x, z] = [at(0), at(2)];
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  return { frame, player: packet[3], command: view.getInt32(4, true), x, z };
}

// A map mark (a point, by hand or by a widget): {frame, player, x, z, label}, or null.
function mark(packet, frame) {
  if (packet.length < MAPDRAW_POINT_HEAD + 1 || packet[1] !== packet.length) return null;
  if (packet[3] !== MAPDRAW_POINT || packet.at(-1) !== 0) return null;
  const view = new DataView(packet.buffer, packet.byteOffset, packet.byteLength);
  const label = text(packet.subarray(MAPDRAW_POINT_HEAD, packet.length - 1));
  return { frame, player: packet[2], x: view.getInt32(4, true), z: view.getInt32(8, true), label };
}

// From a gunzipped replay file:
//   chat:     [{frame, player, to, text}]
//   cameras:  [{frame, player, mode, state}]
//   cursors:  [frame, player, x, z, frame, player, x, z, ...] (flat: there are many)
//   commands: [{frame, player, command, x, z}] (orders given at a place)
//   marks:    [{frame, player, x, z, label}]
//   lastFrame: the replay's last frame
export function replayMessages(bytes) {
  const out = { chat: [], cameras: [], cursors: [], commands: [], marks: [] };
  let frame = 0;
  for (const [at, length] of packets(bytes)) {
    const packet = bytes.subarray(at, at + length);
    const id = packet[0];
    if (id === NETMSG_KEYFRAME || id === NETMSG_NEWFRAME) frame++;
    else if (id === NETMSG_CHAT) pushIf(out.chat, chat(packet, frame));
    else if (id === NETMSG_LUAMSG) luaMessage(packet, frame, out);
    else if (id === NETMSG_COMMAND) pushIf(out.commands, command(packet, frame));
    else if (id === NETMSG_MAPDRAW) pushIf(out.marks, mark(packet, frame));
  }
  out.lastFrame = frame;
  return out;
}

function pushIf(list, item) {
  if (item) list.push(item);
}
