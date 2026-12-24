// Shots in flight placed in a dump, to see each kind of weapon side by side: written into the block
// as the engine side publishes them, before the viewer reads it.
//   place=WEAPON:X:Y:Z:YAW:PITCH:SPEED   a shot of WEAPON at (X, Y, Z), flying at SPEED elmos a frame
//                                        towards YAW and up by PITCH (degrees; yaw 0: along x); a
//                                        weapon of lines (beam, lightning) draws one SPEED elmos long

import { RenderInterface } from "../../../../renderer/ts/scene/dist/index.js";

const {
  EventRecord,
  EventRingHeader,
  EventType,
  Header,
  NO_TEAM,
  NO_UNIT,
  PlaybackStatus,
  ProjectileFlags,
  ProjectileRecord,
  ProjectileTableHeader,
  ShotKind,
} = RenderInterface;

/** Frames a placed shot has been in flight. */
const FLOWN = 10;
/** Frames a placed line is shown. */
const LINE_DURATION = 3;

const RADIANS = Math.PI / 180;

export function parsePlaced(text) {
  const [weapon, ...rest] = text.split(":");
  const numbers = rest.map(Number);
  if (!weapon || numbers.length !== 6 || numbers.some((n) => !Number.isFinite(n)))
    throw new Error(`place: not WEAPON:X:Y:Z:YAW:PITCH:SPEED: ${text}`);
  const [x, y, z, yaw, pitch, speed] = numbers;
  return { weapon, position: [x, y, z], velocity: direction(yaw, pitch).map((c) => c * speed) };
}

function direction(yaw, pitch) {
  const level = Math.cos(pitch * RADIANS);
  return [
    level * Math.cos(yaw * RADIANS),
    Math.sin(pitch * RADIANS),
    level * Math.sin(yaw * RADIANS),
  ];
}

function setVector(view, at, vector) {
  vector.forEach((c, k) => {
    view.setFloat32(at + 4 * k, c, true);
  });
}

function setKind(view, at, type, def) {
  view.setUint32(at, type | (def.kind << 8) | (def.id << 16), true);
}

/** Writes a projectile of weapon definition `def` into the block's first slot never used. */
export function writeProjectile(buffer, def, { position, velocity }, frame) {
  const view = new DataView(buffer);
  const table = view.getUint32(Header.projectilesOffset, true);
  const slot = view.getUint32(table + ProjectileTableHeader.slotsInUse, true);
  const records = table + view.getUint32(table + ProjectileTableHeader.recordsOffset, true);
  const at = records + slot * ProjectileRecord.bytes;
  new Uint8Array(buffer, at, ProjectileRecord.bytes).fill(0);
  view.setUint32(at + ProjectileRecord.sequence, 2, true);
  view.setInt32(at + ProjectileRecord.frame, frame, true);
  view.setUint32(at + ProjectileRecord.kind, def.kind | (NO_TEAM << 8) | (def.id << 16), true);
  setVector(view, at + ProjectileRecord.position, position);
  setVector(view, at + ProjectileRecord.velocity, velocity);
  view.setUint32(at + ProjectileRecord.ownerId, NO_UNIT, true);
  view.setInt32(at + ProjectileRecord.createdFrame, frame - FLOWN, true);
  view.setUint32(at + ProjectileRecord.flags, ProjectileFlags.Live, true);
  view.setUint32(table + ProjectileTableHeader.slotsInUse, slot + 1, true);
}

/** Writes a beam or a lightning of `def`, from where it is placed as far as its speed, as the latest event. */
export function writeLine(buffer, def, { position, velocity }, frame) {
  const view = new DataView(buffer);
  const word = (at) => view.getUint32(at, true);
  const ring = word(Header.eventsOffset);
  const written = word(ring + EventRingHeader.written);
  const slot = written % word(ring + EventRingHeader.capacity);
  const at = ring + word(ring + EventRingHeader.recordsOffset) + slot * EventRecord.bytes;
  new Uint8Array(buffer, at, EventRecord.bytes).fill(0);
  view.setInt32(at + EventRecord.frame, frame, true);
  setKind(view, at + EventRecord.type, EventType.Beam, def);
  setVector(view, at + EventRecord.position, position);
  setVector(
    view,
    at + EventRecord.vector,
    position.map((c, k) => c + velocity[k]),
  );
  view.setFloat32(at + EventRecord.radius, def.thickness, true);
  view.setUint32(at + EventRecord.unitId, NO_UNIT, true);
  view.setUint8(at + EventRecord.team, NO_TEAM);
  view.setUint16(at + EventRecord.duration, LINE_DURATION, true);
  view.setUint32(
    at + EventRecord.epoch,
    word(word(Header.playbackStatusOffset) + PlaybackStatus.epoch),
    true,
  );
  view.setUint32(ring + EventRingHeader.reserved, written + 1, true);
  view.setUint32(ring + EventRingHeader.written, written + 1, true);
}

const isLine = (def) => def.kind === ShotKind.Beam || def.kind === ShotKind.Lightning;

/** Writes the shots of the page's `place` parameters into the block that `reader` reads. */
export function placeShots(buffer, reader, texts) {
  if (texts.length === 0) return;
  const defs = new Map(reader.readWeaponDefs().map((def) => [def.name, def]));
  const frame = reader.latestFrame();
  for (const placed of texts.map(parsePlaced)) {
    const def = defs.get(placed.weapon);
    if (!def) throw new Error(`place: no weapon named ${placed.weapon}`);
    (isLine(def) ? writeLine : writeProjectile)(buffer, def, placed, frame);
  }
}
