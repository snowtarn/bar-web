// Explosions placed in a dump, to see them at any age: written into the block as the engine side
// publishes them, so that everything an explosion makes (particles, light, scorch mark) follows.
//   blast=WEAPON:X:Z[:FRAME]   weapon WEAPON explodes on the ground at (X, Z), FRAME frames after the first
//   ages=0,1,2,4               each shot is taken at each of these ages (pictures <shot>-a<age>.png)

import { FramePulse, RenderInterface } from "../../../../renderer/ts/scene/dist/index.js";

const { EventRecord, EventRingHeader, EventType, Header, NO_TEAM, NO_UNIT, PlaybackStatus } =
  RenderInterface;

export function parseBlast(text) {
  const [weapon, x, z, after = "0"] = text.split(":");
  const blast = { weapon, x: Number(x), z: Number(z), after: Number(after) };
  if (!weapon || [blast.x, blast.z, blast.after].some((n) => !Number.isFinite(n)))
    throw new Error(`blast: not WEAPON:X:Z[:FRAME]: ${text}`);
  return blast;
}

export const parseAges = (text) => (text ? text.split(",").map(Number) : []);

/** Writes `blast` of weapon definition `def` at height `y` and frame `frame` into the block's events. */
export function writeExplosion(buffer, def, { x, z }, y, frame) {
  const view = new DataView(buffer);
  const word = (at) => view.getUint32(at, true);
  const ring = word(Header.eventsOffset);
  const written = word(ring + EventRingHeader.written);
  const slot = written % word(ring + EventRingHeader.capacity);
  const at = ring + word(ring + EventRingHeader.recordsOffset) + slot * EventRecord.bytes;
  new Uint8Array(buffer, at, EventRecord.bytes).fill(0);
  view.setInt32(at + EventRecord.frame, frame, true);
  view.setUint32(
    at + EventRecord.type,
    EventType.Explosion | (def.kind << 8) | (def.id << 16),
    true,
  );
  [x, y, z].forEach((c, k) => {
    view.setFloat32(at + EventRecord.position + 4 * k, c, true);
  });
  view.setFloat32(at + EventRecord.radius, def.areaOfEffect, true);
  view.setUint32(at + EventRecord.unitId, NO_UNIT, true);
  view.setUint8(at + EventRecord.team, NO_TEAM);
  const epoch = word(word(Header.playbackStatusOffset) + PlaybackStatus.epoch);
  view.setUint32(at + EventRecord.epoch, epoch, true);
  view.setUint32(ring + EventRingHeader.reserved, written + 1, true);
  view.setUint32(ring + EventRingHeader.written, written + 1, true);
}

// A dump's time stands still: from now on each frame published is drawn at once.
function catchUpAtOnce(buffer) {
  const view = new DataView(buffer);
  const status = view.getUint32(Header.playbackStatusOffset, true);
  view.setFloat32(status + PlaybackStatus.speedFactor, 1000, true);
}

/** The explosions of the page's `blast` parameters over the frame in `buffer`, or null. */
export function placedBlasts(buffer, reader, viewer, params, nextFrame) {
  const blasts = params.getAll("blast").map(parseBlast);
  if (blasts.length === 0) return null;
  const defs = new Map(reader.readWeaponDefs().map((def) => [def.name, def]));
  const pulse = new FramePulse(buffer, 0);
  catchUpAtOnce(buffer);
  const first = viewer.units.frame + 1;
  let published = first - 1;
  const publish = () => {
    published++;
    for (const blast of blasts) if (blast.after === published - first) write(blast);
    pulse.pulse();
  };
  const write = (blast) => {
    const def = defs.get(blast.weapon);
    if (!def) throw new Error(`blast: no weapon named ${blast.weapon}`);
    writeExplosion(buffer, def, blast, viewer.surfaceHeight(blast.x, blast.z), published);
  };
  return {
    /** Goes on until `age` frames after the first explosion are drawn. */
    async goTo(age) {
      while (published < first + age) {
        publish();
        await nextFrame();
      }
      while (viewer.drawnFrame() < first + age) await nextFrame();
    },
  };
}
