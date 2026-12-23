// The tables of records: the format's names, and where this player's render interface has each field.
// Shots, events, sounds and features are rows by the frame they are written in; what each name means
// is in docs/recorded-stream-7.md. A name is for good; the interface may move.
import {
  EventRecord,
  ExplosionEventFlags,
  FeatureEventFlags,
  FeatureRecord,
  GameEventRecord,
  ProjectileRecord,
} from "../../../scene/dist/interface.js";
import type { Field, FieldType, Table } from "./records.ts";

const NOBODY = 0xffffffff;
const NO_TEAM = 0xff;

const field = (name: string, at: number, type: FieldType, missing?: number): Field => ({
  name,
  at,
  type,
  ...(missing === undefined ? {} : { missing }),
});

/** Fields next to each other, 32-bit floats. */
const floats = (at: number, ...names: string[]): Field[] =>
  names.map((name, k) => field(name, at + 4 * k, "f32"));

const shots = (name: string): Table => ({
  name,
  words: ProjectileRecord.bytes / 4,
  by: "weapon",
  fields: [
    field("slot", ProjectileRecord.sequence, "u32"), // the interface's sequence is the reader's own
    field("weapon", ProjectileRecord.weaponDefId, "u16"),
    field("kind", ProjectileRecord.kind, "u8"),
    field("team", ProjectileRecord.team, "u8", NO_TEAM),
    field("id", ProjectileRecord.id, "u32"),
    field("owner", ProjectileRecord.ownerId, "u32", NOBODY),
    field("age", ProjectileRecord.frame, "u32"),
    field("flown", ProjectileRecord.createdFrame, "u32"),
    field("flags", ProjectileRecord.flags, "u32"),
    ...floats(ProjectileRecord.position, "x", "y", "z"),
    ...floats(ProjectileRecord.velocity, "vx", "vy", "vz"),
    ...floats(ProjectileRecord.acceleration, "ax", "ay", "az"),
  ],
});

const events = (name: string, flags: Field): Table => ({
  name,
  words: EventRecord.bytes / 4,
  by: "what",
  fields: [
    field("type", EventRecord.type, "u8"),
    field("what", EventRecord.weaponDefId, "u16"),
    field("kind", EventRecord.kind, "u8"),
    field("late", EventRecord.frame, "u32"),
    field("unit", EventRecord.unitId, "u32", NOBODY),
    field("team", EventRecord.team, "u8", NO_TEAM),
    flags,
    field("duration", EventRecord.duration, "u16"),
    field("size", EventRecord.radius, "f32"),
    ...floats(EventRecord.position, "x", "y", "z"),
    ...floats(EventRecord.vector, "toX", "toY", "toZ"),
  ],
});

const features = (name: string): Table => ({
  name,
  words: FeatureRecord.bytes / 4,
  by: "type",
  fields: [
    field("id", FeatureRecord.sequence, "u32"), // as with a shot's slot
    field("type", FeatureRecord.featureDefId, "u16"),
    field("team", FeatureRecord.team, "u8", NO_TEAM),
    field("flags", FeatureRecord.flags, "u8"),
    field("age", FeatureRecord.frame, "u32"),
    ...floats(FeatureRecord.position, "x", "y", "z"),
    ...["qx", "qy", "qz", "qw"].map((name, k) =>
      field(name, FeatureRecord.orientation + 2 * k, "i16"),
    ),
  ],
});

/** In flight when the chunk starts, and written in its frames. */
export const FLYING = shots("flying");
export const SHOT = shots("shot");
const ofAnEvent: Field = {
  ...field("seenByAll", EventRecord.flags, "u8"),
  bit: ExplosionEventFlags.SeenByAll,
};
const ofASound = field("flags", EventRecord.flags, "u8");

/** Of the frames just before the chunk, for effects still to be seen, and of its frames. */
export const RECENT = events("recent", ofAnEvent);
export const EVENT = events("event", ofAnEvent);
export const SOUND = events("sound", ofASound);
/** All of them in a world file; those that differ from it at a chunk's start; written in its frames. */
export const ALL_FEATURES = features("features");
export const CHANGED_FEATURE = features("changed");
export const FEATURE = features("feature");

const featureFlag = (name: string, bit: number): Field => ({
  ...field(name, EventRecord.flags, "u8"),
  bit,
});

/** The interface's events of the features made, moved and gone in the frames just before the chunk. */
export const RECENT_FEATURE: Table = {
  name: "recentFeature",
  words: EventRecord.bytes / 4,
  by: "type",
  fields: [
    field("id", EventRecord.unitId, "u32"),
    field("type", EventRecord.weaponDefId, "u16"),
    field("late", EventRecord.frame, "u32"),
    field("team", EventRecord.team, "u8", NO_TEAM),
    featureFlag("made", FeatureEventFlags.Created),
    featureFlag("gone", FeatureEventFlags.Removed),
    ...floats(EventRecord.position, "x", "y", "z"),
  ],
};

/** What the playback bar marks: every one up to the chunk's end. */
export const MARK: Table = {
  name: "mark",
  words: GameEventRecord.bytes / 4,
  fields: [
    field("frame", GameEventRecord.frame, "u32"), // of the recording
    field("kind", GameEventRecord.kind, "u8"),
    field("team", GameEventRecord.team, "u8", NO_TEAM),
    field("side", GameEventRecord.allyTeam, "u8", NO_TEAM),
    field("type", GameEventRecord.def, "u32"),
    field("unit", GameEventRecord.unitId, "u32", NOBODY),
  ],
};
