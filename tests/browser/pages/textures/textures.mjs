// What a recording's textures cost a device, kind by kind: every
// texture the recording's asset list names is fetched, made ready for the GPU
// by the pages' own loaders (player/viewer/model-assets.mjs, player/viewer/ground-textures.mjs)
// and uploaded through a backend's own upload code, with nothing drawn. For each
// kind: the bytes downloaded, the time to fetch, to read or decode and to
// upload, the bytes the GPU holds and the JavaScript heap.
//   ?rec=URL          the recording's directory (assets.json, phone-textures.json)
//   &content=URL      the content store (pool/, sha256/)
//   &renderer=R       webgpu (default) or webgl2
//   &path=P           bc (as stored), decode (as a device without BC does today),
//                     astc or etc2 (the phone set's variants), auto (the device's best)
//   &size=S           with the phone set: full (default) or half

import {
  mapTexture,
  splatNormals,
  tiles,
} from "../../../../pages/player/viewer/ground-textures.mjs";
import { minimapTexture } from "../../../../pages/player/viewer/minimap.mjs";
import { decodePng, parseTexture } from "../../../../pages/player/viewer/model-assets.mjs";
import { phoneTextures } from "../../../../pages/player/viewer/phone-textures.mjs";
import { assetReader } from "../../../../pages/player/watch/assets.mjs";
import {
  decodeBc1,
  MINIMAP_SUFFIX,
  readKtx2,
  readSmf,
} from "../../../../renderer/ts/assets/dist/index.js";
import { InterfaceReader, textureBytes } from "../../../../renderer/ts/scene/dist/index.js";
import { openInWorker } from "../../../../renderer/ts/stream/dist/index.js";
import { GroundGpu, openGpu, uploadTexture } from "../../../../renderer/ts/webgpu/dist/index.js";

const KINDS = ["units", "tiles", "splats", "normals", "minimap", "icons"];

const heap = () => performance.memory?.usedJSHeapSize ?? null;
const ms = (from) => Math.round(performance.now() - from);
const isTexture = (path) => /\.(dds|tga|png)$/.test(path);

// A backend's upload code on a bare device or context: each kind's textures,
// then the ground's together, as the backends take them.
async function webGpuTarget() {
  const opened = await openGpu();
  if (!opened.ok) throw new Error(`no WebGPU: ${opened.detail}`);
  const { device } = opened;
  const errors = [];
  device.addEventListener("uncapturederror", (event) => {
    if (errors.length < 10) errors.push(event.error.message);
  });
  const has = (f) => device.features.has(f);
  const ground = new GroundGpu(device);
  return {
    name: "webgpu",
    adapter: opened.adapter.info.description || opened.adapter.info.vendor,
    caps: {
      bc: has("texture-compression-bc"),
      astc: has("texture-compression-astc"),
      etc2: has("texture-compression-etc2"),
      maxTextureSize: device.limits.maxTextureDimension2D,
    },
    upload: (texture) => uploadTexture(device, texture),
    setGround: (parts) => ground.set(parts),
    finish: () => device.queue.onSubmittedWorkDone(),
    errors: () => errors,
  };
}

async function webGl2Target(canvas) {
  const gl2 = await import("../../../../renderer/ts/webgl2/dist/index.js");
  const gl = canvas.getContext("webgl2");
  if (!gl) throw new Error("no WebGL2");
  const caps = gl2.glCaps(gl);
  const ground = new gl2.GroundGl(gl, caps);
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  return {
    name: "webgl2",
    adapter: info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : "?",
    caps: {
      bc: caps.s3tc,
      astc: caps.astc,
      etc2: caps.etc2,
      maxTextureSize: Math.min(8192, gl.getParameter(gl.MAX_TEXTURE_SIZE)),
    },
    upload: (texture) => gl2.uploadTexture(gl, caps, texture),
    setGround: (parts) => ground.set(parts),
    finish: async () => gl.finish(),
    errors: () => {
      const error = gl.getError();
      return error === gl.NO_ERROR ? [] : [`GL error ${error}`];
    },
  };
}

// The texture files of the asset list by kind (ground files by the record's names).
function filesByKind(list, record, mapFile) {
  const ground = new Set(
    [record?.splatDistrTex, ...(record?.splatDetailNormalTex ?? []), record?.blendNormalsTex]
      .filter(Boolean)
      .map((p) => p.toLowerCase()),
  );
  const of = (test) => list.files.filter((f) => test(f.path));
  return {
    units: of((p) => p.startsWith("unittextures/") && isTexture(p)),
    tiles: of((p) => p.endsWith(".smt")),
    splats: of(
      (p) =>
        p === record?.splatDistrTex?.toLowerCase() ||
        record?.splatDetailNormalTex.some((n) => n.toLowerCase() === p),
    ),
    normals: of((p) => p === record?.blendNormalsTex?.toLowerCase() && ground.has(p)),
    minimap: of((p) => p === `${mapFile.toLowerCase()}${MINIMAP_SUFFIX}`).concat(
      of((p) => p === mapFile.toLowerCase()),
    ),
    icons: of((p) => p.startsWith("icons/") && isTexture(p)),
  };
}

// The files a kind's loader reads: none for the tiles where the pages skip them.
function filesRead(kind, files, ctx) {
  if (kind === "minimap") return files.slice(0, 1); // the variant if there is one, else the SMF
  return kind === "tiles" && !ctx.bc && !ctx.phoneTiles ? [] : files;
}

// Every file's bytes, fetched one after the other (as a loader does), by path.
async function fetchAll(read, files) {
  const bytes = new Map();
  for (const f of files) bytes.set(f.path, await read(f.path));
  return bytes;
}

// The kind's textures made ready for the GPU from fetched bytes; {textures, ground?, note?}.
async function prepare(kind, bytes, ctx) {
  const { bc, record, smf, maxSize } = ctx;
  const read = async (path) => bytes.get(path.toLowerCase()) ?? null;
  const entries = [...bytes.entries()];
  if (kind === "units") {
    const textures = [];
    for (const [path, b] of entries) textures.push(await parseTexture(b, path, bc));
    return { textures };
  }
  if (kind === "tiles") {
    if (!bc && !ctx.phoneTiles)
      return { textures: [], note: "skipped without BC, as the pages do" };
    return { textures: [], ground: { tiles: await tiles(smf, read) } };
  }
  if (kind === "splats") {
    const distribution = await mapTexture(
      await read(record.splatDistrTex),
      record.splatDistrTex,
      ctx,
    );
    const files = record.splatDetailNormalTex.map((path) => ({
      path,
      bytes: bytes.get(path.toLowerCase()),
    }));
    const normals = await splatNormals(files.filter((f) => f.bytes));
    return {
      textures: [distribution, ...normals],
      ground: { distribution, splatNormals: normals },
    };
  }
  if (kind === "normals") {
    const blend = await mapTexture(await read(record.blendNormalsTex), record.blendNormalsTex, {
      bc,
      maxSize,
    });
    return { textures: [blend], ground: { blendNormals: blend } };
  }
  if (kind === "minimap") {
    const variant = entries.find(([path]) => path.endsWith(MINIMAP_SUFFIX));
    if (variant) return { textures: [readKtx2(variant[1])], note: "the phone variant" };
    return { textures: [minimapTexture(smf.minimap, bc, decodeBc1)], note: "inside the SMF" };
  }
  const textures = [];
  for (const [, b] of entries) {
    const image = await decodePng(b);
    const level = { ...image, bytesPerRow: image.width * 4, rowsPerImage: image.height };
    textures.push({ format: "rgba8unorm", levels: [level] });
  }
  return { textures, note: "decoded into the icon atlas (a fixed 16 MiB texture)" };
}

const tileBytes = (t) => t.levels.reduce((n, l) => n + l.length, 0);

function gpuBytes(prepared) {
  const tilesHeld = prepared.ground?.tiles ? tileBytes(prepared.ground.tiles) : 0;
  return tilesHeld + prepared.textures.reduce((n, t) => n + textureBytes(t), 0);
}

const formats = (prepared) => [
  ...new Set([
    ...prepared.textures.map((t) => t.format),
    ...(prepared.ground?.tiles ? [prepared.ground.tiles.format ?? "bc1-rgba-unorm"] : []),
  ]),
];

// Bytes the page held for a kind before upload: the files as fetched (unpacked)
// and what was made from them (decoded levels; levels as stored are views).
function heldBytes(bytes, prepared) {
  const fetched = new Set([...bytes.values()].map((b) => b.buffer));
  const levels = [...prepared.textures.flatMap((t) => t.levels.map((l) => l.data))];
  if (prepared.ground?.tiles) levels.push(...prepared.ground.tiles.levels);
  const made = levels.filter((d) => !fetched.has(d.buffer)).reduce((n, d) => n + d.byteLength, 0);
  const unpacked = [...bytes.values()].reduce((n, b) => n + b.byteLength, 0);
  return { unpacked, made };
}

async function measureKind(kind, all, ctx) {
  const files = filesRead(kind, all, ctx);
  const heapBefore = heap();
  let started = performance.now();
  const bytes = await fetchAll(ctx.read, files);
  const fetchMs = ms(started);
  started = performance.now();
  const prepared = await prepare(kind, bytes, ctx);
  const prepareMs = ms(started);
  const heapHeld = heap();
  started = performance.now();
  // The ground's parts go up together at the end (setGround), icons into the atlas.
  if (prepared.ground) Object.assign(ctx.ground, prepared.ground);
  else if (kind !== "icons") for (const t of prepared.textures) ctx.target.upload(t);
  await ctx.target.finish();
  const uploadMs = ms(started);
  return {
    files: files.length,
    downloadBytes: files.reduce((n, f) => n + f.bytes, 0),
    fetchMs,
    prepareMs,
    uploadMs,
    gpuBytes: gpuBytes(prepared),
    formats: formats(prepared),
    held: heldBytes(bytes, prepared),
    heapHeldBytes: heapHeld === null ? null : heapHeld - heapBefore,
    note: prepared.note,
  };
}

// The recording's ground record and map file, from its header.
async function recordingNames(rec) {
  const player = await openInWorker(rec);
  await player.start(performance.now());
  const reader = new InterfaceReader(player.buffer, 0);
  const names = { record: reader.ground(), mapFile: reader.mapInfo().fileName };
  player.close();
  return names;
}

export async function bench(canvas, params) {
  const rec = new URL(params.get("rec") ?? "/recording/", location.href).href;
  const content = params.get("content") ?? "/content/";
  const path = params.get("path") ?? "bc";
  const target =
    params.get("renderer") === "webgl2" ? await webGl2Target(canvas) : await webGpuTarget();
  const list = await (await fetch(new URL("assets.json", rec))).json();
  const phone = await phoneTextures(rec, list, target.caps, {
    path,
    size: params.get("size") ?? "full",
  });
  const groups = ["models", "interface", "map", "ground"];
  const assets = assetReader(phone.list, content, { groups });
  const { record, mapFile } = await recordingNames(rec);
  const smf = readSmf(await assets.read(mapFile));
  const bc = (path === "bc" || path === "auto") && target.caps.bc;
  if (path === "bc" && !bc) throw new Error("path=bc on a device without BC");
  const ctx = {
    read: assets.read,
    target,
    bc,
    phoneTiles: [...phone.chosen.keys()].some((p) => p.endsWith(".smt")),
    record,
    smf,
    maxSize: target.caps.maxTextureSize,
    ground: { record, flipDistribution: true, flipBlendNormals: true, flipSpecular: true },
  };
  const files = filesByKind(phone.list, record, mapFile);
  const kinds = {};
  for (const kind of KINDS) kinds[kind] = await measureKind(kind, files[kind], ctx);
  const started = performance.now();
  const empty = {
    tiles: null,
    distribution: null,
    splatNormals: null,
    blendNormals: null,
    specular: null,
  };
  target.setGround({ ...empty, ...ctx.ground });
  await target.finish();
  return {
    renderer: target.name,
    adapter: target.caps,
    adapterName: target.adapter,
    path,
    phone: phone.summary,
    kinds,
    groundUploadMs: ms(started),
    gpuErrors: target.errors(),
    heapUsed: heap(),
  };
}
