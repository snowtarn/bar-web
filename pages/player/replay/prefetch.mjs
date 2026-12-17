// Which game files the page fetches before the engine needs them, by extension only (never by
// folder, so a reorganised game keeps the rule). Types the simulation does not need are skipped
// (about 1.9 of 2.0 GB for BAR); the engine opens a few anyway while loading and fallback.mjs
// fetches those, so the rule costs time, never correctness.
// ahead: before the engine starts (about 4,000 files, 14 MB for BAR).
// background: models, while the game loads (fallback-worker.mjs lets an opened one jump the queue).

export const MODINFO = "modinfo.lua";

export const EXCLUDED = {
  texture: [".dds", ".tga", ".png", ".jpg", ".jpeg", ".bmp", ".ktx2", ".webp"],
  sound: [".ogg", ".wav", ".mp3", ".flac", ".opus"],
  video: [".ogv", ".webm", ".mp4"],
  "font collection": [".ttc"],
};

const MODELS = [".s3o", ".3do", ".dae", ".obj", ".fbx"];

const extension = (name) => /\.[^./]*$/.exec(name.toLowerCase())?.[0] ?? "";

const excluded = new Set(Object.values(EXCLUDED).flat());

export function kindOf(name) {
  const ext = extension(name);
  if (MODELS.includes(ext)) return "model";
  return Object.keys(EXCLUDED).find((kind) => EXCLUDED[kind].includes(ext)) ?? "data";
}

export const isFetched = (name) => !excluded.has(extension(name));

export const isTexture = (name) => kindOf(name) === "texture";

const smallFirst = (files) => files.sort((a, b) => a.size - b.size);

// sdpFiles: parseSdp's {name, md5, size}.
export function fetchPlan(sdpFiles) {
  const fetched = sdpFiles.filter((f) => isFetched(f.name));
  return {
    ahead: smallFirst(fetched.filter((f) => kindOf(f.name) !== "model")),
    background: smallFirst(fetched.filter((f) => kindOf(f.name) === "model")),
  };
}
