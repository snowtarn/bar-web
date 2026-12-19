// The device profile on the watch page (renderer's device-profile.ts): chosen from the device's
// hints (or profile=low|standard), corrected every second from measurements, and applied.

import {
  ProfileWatch,
  profileFor,
  profileSetting,
  startingProfile,
} from "../../../renderer/ts/scene/dist/index.js";
import { toldMemory } from "../../ui/engine-support.mjs";
import { renderResolution, screenSize } from "../ui/render-resolution.mjs";
import { decodeLimit } from "./notice.mjs";

function deviceHints(viewer, gpuInfo, screen) {
  return {
    cores: navigator.hardwareConcurrency ?? null,
    memoryGb: toldMemory(navigator) ?? null,
    gpu: gpuInfo?.webgl?.renderer ?? gpuInfo?.webgpu?.description ?? null,
    timerQuery: viewer.caps.timestamps,
    screen,
  };
}

function firstProfile(params, hints) {
  const asked = profileSetting(params.get("profile"));
  return asked
    ? profileFor(asked, hints.screen, "address", ["profile= in the address"])
    : startingProfile(hints);
}

export function measured(viewer) {
  const scale = viewer.renderScale;
  const adaptive = scale?.adaptive ?? false;
  return {
    frameMs: adaptive ? scale.medianMs : -1,
    scaleAtMin: adaptive && scale.ratio <= scale.bounds.min + 1e-6,
    decodeLimited: decodeLimit(viewer.playback) !== null,
  };
}

// The address's minimaphz= wins; the viewer's own quality choice wins over the preset (player/ui/settings.mjs).
function applyProfile(viewer, profile, params, { onScale, onQuality }) {
  if (!params.has("minimaphz")) viewer.setMinimapRate(profile.minimapHz);
  onScale(profile);
  onQuality(profile);
}

function startProfile(viewer, profile, { screen, params, onScale, onQuality, log }) {
  const watch = new ProfileWatch(profile, screen);
  const state = { profile, changes: 0 };
  const listeners = [];
  const apply = (p) => {
    state.profile = p;
    applyProfile(viewer, p, params, { onScale, onQuality });
    log?.({ kind: "device-profile", ...status(state) });
  };
  apply(profile);
  const timer = setInterval(() => {
    const changed = watch.observe(measured(viewer));
    if (!changed) return;
    state.changes++;
    apply(changed);
    for (const listener of listeners) listener(changed);
  }, 1000);
  return {
    get: () => status(state),
    stop: () => clearInterval(timer),
    current: () => state.profile,
    onChange: (listener) => listeners.push(listener),
  };
}

function status({ profile, changes }) {
  const { name, by, why, quality, scale, textureSize, minimapHz } = profile;
  return { name, by, why, quality, scale, textureSize, minimapHz, changes };
}

// The profile and the render scale it bounds, for pages that draw with the viewer. Returns { profile, scale }.
export function profileAndScale(viewer, gpuInfo, params, { onQuality = () => {}, log } = {}) {
  const size = screenSize();
  const first = firstProfile(params, deviceHints(viewer, gpuInfo, size));
  let bounds = first.scale;
  const scale = renderResolution(viewer, params, size, () => bounds);
  const profile = startProfile(viewer, first, {
    screen: size,
    params,
    onScale: (p) => {
      bounds = p.scale;
      scale.reapply();
    },
    onQuality,
    log,
  });
  return { profile, scale };
}
