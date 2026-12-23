// The encoding a recording gets unless told otherwise (for the compressor:
// Brotli 9 encodes the 8v8 in 5.5 minutes
// on 4 threads against 64 for Brotli 11, for 19 % more bytes; a recording that
// is kept can be encoded again at 11 from its raw file, the reader is the same).
export const DEFAULTS = {
  chunkSeconds: 8,
  tier: "full",
  compressor: "brotli-9",
  tracks: ["view", "details", "sound"],
};

/** Seconds of the game in a chunk of format 7, and so in a file. */
export const CHUNK_SECONDS_7 = 8;
