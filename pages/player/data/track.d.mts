// Types of track.mjs, for TypeScript code that reuses it (tools/replay/src/publish).
import type { ReplayMessages } from "./replay-messages.d.mts";

export const TRACK_FORMAT: string;
export const TRACK_VERSION: number;
export const PART_FRAMES: number;
export const TRACK_DIR: string;
export const INDEX_FILE: string;

export interface TrackPart {
  firstFrame: number;
  frames: number;
  players: { player: number; samples: number[][]; clicks: number[][] }[];
}

export interface TrackIndex {
  format: string;
  version: number;
  perSecond: number;
  partFrames: number;
  lastFrame: number;
  players: number[];
  samples: number;
  clicks: number;
  parts: { file: string; firstFrame: number; frames: number; bytes?: number; sha256?: string }[];
}

export function buildTrack(
  messages: ReplayMessages,
  lastFrame: number,
  partFrames?: number,
): { index: TrackIndex; parts: TrackPart[] };
export function encodePart(part: TrackPart): Uint8Array;
export function partFile(index: number): string;
