// What the watch and engine pages know about this device and replay, as the plain snapshot for the
// information view and the feedback form (ui/about-model.mjs). Read when the view is open, never per frame.

import { RenderInterface } from "../../../renderer/ts/scene/dist/index.js";
import { deviceInfo } from "../../ui/device-info.mjs";
import { engineVersion } from "../data/demo.mjs";
import { replayInfoOf } from "../data/replay-info.mjs";
import { rendererWhy } from "../ui/settings.mjs";

// Bytes fetched by the page by kind; `cached`: served from the browser's cache (a body, no bytes over the link).
export function pageDownloads(entries) {
  const bytes = { recording: 0, assets: 0, page: 0 };
  const requests = { recording: 0, assets: 0, page: 0 };
  let cached = 0;
  for (const e of entries) {
    const kind = e.name.includes("/recording/")
      ? "recording"
      : e.name.includes("/content/")
        ? "assets"
        : "page";
    bytes[kind] += e.transferSize || 0;
    requests[kind]++;
    if (e.transferSize === 0 && e.decodedBodySize > 0) cached++;
  }
  return { bytes, requests, cached, files: entries.length };
}

export function textureFormats(caps, phone, size) {
  const taken = [caps.bc && "BC", caps.astc && "ASTC", caps.etc2 && "ETC2"].filter(Boolean);
  const takes = taken.length > 0 ? taken.join(", ") : "none compressed";
  const drawn = phone?.textures
    ? `the phone set's ${phone.formats.join(", ")} (${phone.textures} textures, ${size} size)`
    : caps.bc
      ? "the game's BC textures"
      : "the game's textures, decoded";
  return `takes ${takes}; drawing ${drawn}`;
}

export function rendererInfo({
  viewer,
  choice,
  setting,
  adapter,
  gpu,
  phone,
  size,
  specular,
  groundTextures,
}) {
  return {
    why: rendererWhy(choice, setting),
    adapter,
    gpu: gpu?.webgl?.renderer ?? gpu?.webgpu?.description ?? null,
    limits: gpu?.limits ?? [],
    formats: textureFormats(viewer.caps, phone, size),
    groundSpecular: specular && `${specular.on ? "on" : "off"} (${specular.why})`,
    groundTextures: groundTextures?.level && `${groundTextures.level} (${groundTextures.why})`,
    scale: `${Math.round(viewer.pixelRatio * 100) / 100}× (${viewer.canvasWidth}×${viewer.canvasHeight})`,
    gpuMemory: viewer.gpuMemory,
  };
}

export function replayInfo(manifest) {
  const { replay = {}, frames } = manifest;
  return {
    id: replay.id,
    map: replay.map,
    engine: replay.engineVersion,
    game: replay.gameVersion,
    interfaceVersion: manifest.interfaceVersion,
    firstFrame: frames.first,
    lastFrame: frames.last,
  };
}

// sources: {player, viewer, renderer: {choice, setting, adapter, gpu}, textures(): {phone, size}, profile()}.
export function watchSnapshot(sources, env = globalThis) {
  const { player, viewer } = sources;
  return () => {
    const decoder = player.stats.decoder;
    const status = player.status(env.performance.now());
    const page = pageDownloads(env.performance.getEntriesByType("resource"));
    return {
      renderer: rendererInfo({ viewer, ...sources.renderer, ...sources.textures() }),
      device: deviceInfo(env, sources.profile(), decoder?.heapBytes ?? null),
      replay: replayInfo(player.manifest),
      downloads: {
        decoder: decoder?.transferBytes ?? 0,
        ...page.bytes,
        cached: page.cached,
        files: page.files + (decoder?.transfers ?? 0),
        queued: status.queued,
        queuedBytes: status.queuedBytes,
      },
    };
  };
}

export function engineReplayInfo(bytes) {
  if (!bytes) return null;
  const { id, gameVersion, map } = replayInfoOf(bytes);
  return { id, map, engine: engineVersion(bytes), game: gameVersion };
}

// sources: {viewer, renderer: {choice, setting, adapter, gpu}, replay(): engineReplayInfo's
// result or null (the file is read after the interface mounts), lastFrame()}.
export function engineSnapshot(sources, env = globalThis) {
  const { viewer, renderer } = sources;
  return () => {
    const replay = sources.replay();
    return {
      renderer: rendererInfo({ viewer, ...renderer, phone: null, size: null }),
      device: deviceInfo(env, null, null),
      replay: replay && {
        ...replay,
        interfaceVersion: RenderInterface.LAYOUT_VERSION,
        firstFrame: 0,
        lastFrame: sources.lastFrame(),
      },
    };
  };
}
