// What the watch page and the engine page set up alike around the renderer: the map's colours,
// the advanced section's renderer and quality settings, and the shared interface's mounting.

import { decodeBc1 } from "../../../renderer/ts/assets/dist/index.js";
import {
  BLAST_STYLES,
  CameraTouch,
  Look,
  PRESETS,
  preset,
} from "../../../renderer/ts/scene/dist/index.js";
import { mountInterface } from "../ui/interface.mjs";
import { qualitySetting, reloadAddress, rememberRenderer } from "../ui/settings.mjs";
import { minimapTexture } from "./minimap.mjs";

// The map's colours from the SMF minimap's BC1 levels, decoded where BC is off or unsupported.
export function showMapColours(viewer, levels, bc) {
  viewer.setMapTexture(minimapTexture(levels, bc && viewer.supportsBc, decodeBc1));
}

export function rendererOption(setting, choice) {
  return {
    setting,
    choice,
    choose(value, link) {
      rememberRenderer(value);
      location.replace(reloadAddress(link));
    },
  };
}

export const rendererLabel = (choice, adapter) =>
  `${choice.renderer === "webgpu" ? "WebGPU" : "WebGL2"} · ${adapter}`;

// Ultra's looks exist in WebGPU's shaders only.
export const qualityNames = (renderer) =>
  Object.keys(PRESETS).filter((name) => name !== "ultra" || renderer === "webgpu");

// A preset's settings, with the looks of the address: ?explosions=dirt to compare the styles,
// ?shots=new for ultra's shapes of shots at any level.
export function presetFor(name, params) {
  const quality = preset(name);
  const style = params.get("explosions");
  if (Object.hasOwn(BLAST_STYLES, style ?? "")) quality.blasts = style;
  if (params.get("shots") === "new") quality.look = (quality.look ?? 0) | Look.shotShapes;
  return quality;
}

// onQuality(name): told each time a quality is set.
export function viewerQuality(viewer, params, profileQuality, onQuality = () => {}) {
  return qualitySetting({
    params,
    presets: qualityNames(viewer.caps.name),
    profileQuality,
    apply: (name) => {
      viewer.setQuality(presetFor(name, params));
      onQuality(name);
    },
  });
}

export function mountPlayerInterface(viewer, hud, canvas, settings) {
  return mountInterface(document.body, {
    ...settings,
    world: () => ({ teams: viewer.teams, players: viewer.players(), states: viewer.teamStates() }),
    viewer,
    hud,
    canvas,
    CameraTouch,
  });
}
