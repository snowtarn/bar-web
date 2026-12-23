// The recording's version: what the stream of a published recording is made by beyond the
// format and interface versions (the engine's patch series with the exporter and the
// recorder, the encoder). It is part of the key's hash, so a recording made again by a
// changed exporter or encoder gets a new folder beside the old one: nothing published is
// overwritten, and an upload never mistakes it for the folder the bucket already holds.
//
// recording.test.ts records a fingerprint of those sources (recording-sources.ts) with this
// version; when one changes, the test fails until the version is raised (a recording's
// content changes for the same replay) or the new fingerprint is recorded (it does not).

/** Raise it when a recording's stream changes for the same replay. */
export const RECORDING_VERSION = 1;

/** The same of a format 7 recording, whose encoder is another one. */
export const RECORDING_7_VERSION = 1;
