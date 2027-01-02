// The messages between the page's player (stream-player.ts) and the decoder
// (decoder-host.ts, in a worker): the page says how far it has drawn and how
// far it wants frames, seeks and which tracks it needs, and gives back the
// frames' buffers once it wrote them; the decoder sends decoded frames, the
// result of a seek, a track's state when it is added and its move to the map's full heights.

import type { DecodedFrame, HeightsSwap, Opened, Seeked, TrackCatchUp } from "../decode/decoder.ts";
import type { Wait } from "../decode/wait-log.ts";
import type { BufferStatus } from "../fetch/buffer-status.ts";
import type { FetchReport } from "../fetch/source.ts";
import type { Transfer } from "../fetch/throughput.ts";
import type { Track } from "../format/manifest.ts";
import type { DetailsFrame } from "../tracks/details-track.ts";
import type { ViewFrame } from "../tracks/view-track.ts";

export type ToDecoder =
  | { type: "open"; recording: string; options?: OpenOptions } // the recording's base URL (or path)
  | { type: "want"; applied: number; upTo: number }
  | { type: "playback"; speed: number; paused: boolean } // for the playback buffer
  | { type: "visible"; visible: boolean }
  | { type: "drawn" } // the first picture is drawn: fetching ahead and the full heights may start
  | { type: "transfers"; transfers: Transfer[] } // the page's own requests for the recording
  | { type: "seek"; id: number; frame: number }
  | { type: "track"; track: Track; from: number }
  | { type: "untrack"; track: Track } // the track is not wanted any more (sound off)
  | { type: "release"; buffers: ArrayBuffer[] }; // frame packets written, to be filled again

export type FromDecoder =
  | { type: "opened"; opened: Opened }
  | { type: "frames"; seek: number; frames: DecodedFrame[] }
  | { type: "seeked"; id: number; seeked: Seeked }
  | {
      type: "track";
      seek: number;
      track: Track;
      catchUp: TrackCatchUp<ViewFrame | DetailsFrame> | null;
    }
  | { type: "heights"; seek: number; swap: HeightsSwap } // the frames from now on are over its heights
  | { type: "stats"; stats: DecoderReport }
  | { type: "buffer"; status: BufferStatus } // the playback buffer's status, when it changed
  | { type: "error"; message: string }
  | ({ type: "log" } & WorkerLog);

// How the page wants the recording fetched.
export interface OpenOptions {
  budgetBytes?: number; // files held ahead, at most, unpacked
  decodedAheadBytes?: number; // decoded frames the page has not drawn yet, at most (decoder-host.ts)
  firstByteTimeoutMs?: number; // a file with no answer this long is asked for again
  files?: MessagePort; // who answers for the recording's files instead of the network (port-fetch.ts)
  aheadAfterPicture?: boolean; // fetch ahead and the full heights only once the page says its first picture is drawn
}

// What the worker's own scope reports: an uncaught error, an unhandled
// rejection, a console error or warning; the page forwards it to its debug log.
export interface WorkerLog {
  level: "error" | "warn";
  text: string;
  stack?: string;
}

export interface DecoderReport {
  requests: number;
  bytesRead: number;
  framesDecoded: number;
  decodeMs: number;
  waitMs: number; // of decodeMs, waiting for the source
  transferBytes: number; // what the decoder's thread fetched, as transferred (its resource timing)
  transfers: number;
  byKind: Record<string, { requests: number; bytes: number }>; // by kind of file (decoder-host.ts)
  maxFrameMs: number; // the longest single frame's decode in the worker
  outstandingBytes: number;
  heapBytes: number | null; // the worker's JavaScript heap, where the browser says it
  pumping: boolean; // decoding frames ahead now
  fetches: FetchReport | null; // the source's requests (a recording on a server)
  waits: Wait[]; // what the decoder waited for since the last report
}

// One end of the conversation: a Worker, or an in-process pair (tests).
export interface Port<In, Out> {
  post(message: Out, transfer?: Transferable[]): void;
  onmessage: ((message: In) => void) | null;
  close(): void;
}
