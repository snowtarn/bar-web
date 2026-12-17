// How much of the map's own ground textures a device takes: full (the tiles,
// detail and blend normals and specular at the size the map's files have,
// as the engine draws them), reduced (the phone set's half-size variants,
// a quarter of the memory and download) or none (the minimap alone). Chosen
// once, before the ground's files are fetched (switching later downloads
// them again), from the device profile (device-profile.ts) and what the page
// knows of the device and its link: a small pure rule that says why. Every
// limit names the level it allows; the lowest of those that apply decides.
// A device made low by measurement afterwards steps down from full to
// reduced, never back up.
//
// Thresholds (reduced below the first, none below the second):
//   device memory      6 GB, 3 GB   (the full ground takes 100 to 250 MB of GPU memory)
//   cores              4 (reduced only)
//   texture side       8192, 4096   (the full blend normals are up to 7,168 texels a side)
//   connection type    3g: reduced; 2g and slow-2g: none
//   save-data flag     none
//   download time      90 s for the full ground, 360 s (the reduced ground is a quarter
//                      of the bytes: the same 90 s) at the measured rate, else the hinted one
//   low device profile reduced
import type { DeviceProfile } from "../viewer/device-profile.ts";

export type GroundLevel = "full" | "reduced" | "none";

/** The network's hints (navigator.connection, where the browser offers it). */
export interface NetworkHints {
  saveData: boolean;
  effectiveType: string | null; // "slow-2g", "2g", "3g" or "4g"
  downlinkMbps: number | null;
}

/** What decides the level besides the profile; null: not known. */
export interface GroundInputs {
  memoryGb: number | null; // navigator.deviceMemory (Chromium; rounded, at most 8)
  cores: number | null;
  maxTextureSize: number | null; // the GPU's largest texture side
  network: NetworkHints | null;
  /** Measured from the page's own downloads so far (Mbit/s). */
  throughputMbps: number | null;
  /** What the full ground would download (the asset list's ground files, as stored). */
  fullBytes: number | null;
}

/** A level and the reasons for it (for the debug log and the page's information). */
export interface GroundChoice {
  level: GroundLevel;
  why: string[];
}

export const MIN_MEMORY_GB = 6;
export const MIN_MEMORY_REDUCED_GB = 3;
export const MIN_CORES = 4;
export const MIN_TEXTURE_SIZE = 8192;
export const MIN_TEXTURE_SIZE_REDUCED = 4096;
export const MAX_DOWNLOAD_S = 90;
export const MAX_DOWNLOAD_REDUCED_S = 360;
const SLOW_LINKS = ["3g"];
const SLOWEST_LINKS = ["slow-2g", "2g"];

/** A reason for a level: the ground can be no more than `allows`. */
interface Limit {
  allows: GroundLevel;
  why: string;
}

/** Seconds the full ground would take at the measured rate, else the hinted one; null: not known. */
export function downloadSeconds(i: GroundInputs): number | null {
  const rate = i.throughputMbps ?? i.network?.downlinkMbps ?? null;
  if (rate === null || rate <= 0 || i.fullBytes === null) return null;
  return (i.fullBytes * 8) / (rate * 1e6);
}

const below = (value: number | null, limit: number) => value !== null && value < limit;

function deviceLimits(profile: DeviceProfile, i: GroundInputs): Limit[] {
  const out: Limit[] = [];
  if (profile.name === "low")
    out.push({ allows: "reduced", why: `low device profile (${profile.why.join(", ")})` });
  if (below(i.memoryGb, MIN_MEMORY_GB))
    out.push({
      allows: below(i.memoryGb, MIN_MEMORY_REDUCED_GB) ? "none" : "reduced",
      why: `${i.memoryGb} GB of memory`,
    });
  if (below(i.cores, MIN_CORES)) out.push({ allows: "reduced", why: `${i.cores} cores` });
  if (below(i.maxTextureSize, MIN_TEXTURE_SIZE))
    out.push({
      allows: below(i.maxTextureSize, MIN_TEXTURE_SIZE_REDUCED) ? "none" : "reduced",
      why: `textures at most ${i.maxTextureSize} texels a side`,
    });
  return out;
}

function linkLimits(i: GroundInputs): Limit[] {
  const out: Limit[] = [];
  if (i.network?.saveData) out.push({ allows: "none", why: "the browser asks to save data" });
  const type = i.network?.effectiveType ?? "";
  if (SLOWEST_LINKS.includes(type)) out.push({ allows: "none", why: `a ${type} connection` });
  if (SLOW_LINKS.includes(type)) out.push({ allows: "reduced", why: `a ${type} connection` });
  const seconds = downloadSeconds(i);
  if (seconds !== null && seconds > MAX_DOWNLOAD_S) {
    const why = `the ground would take ${Math.round(seconds)} s to download`;
    out.push({ allows: seconds > MAX_DOWNLOAD_REDUCED_S ? "none" : "reduced", why });
  }
  return out;
}

const RANK: GroundLevel[] = ["none", "reduced", "full"];

/** The level for this device, with why (every limit's reason). */
export function groundLevelFor(profile: DeviceProfile, inputs: GroundInputs): GroundChoice {
  const limits = [...deviceLimits(profile, inputs), ...linkLimits(inputs)];
  if (limits.length === 0) return { level: "full", why: ["no sign of a limit"] };
  const level = RANK[Math.min(...limits.map((l) => RANK.indexOf(l.allows)))];
  return { level, why: limits.map((l) => l.why) };
}

/** The level chosen by the setting: auto decides, full and reduced are as asked. */
export function groundLevelSetting(
  setting: "auto" | GroundLevel,
  profile: DeviceProfile,
  inputs: GroundInputs,
): GroundChoice {
  if (setting === "auto") return groundLevelFor(profile, inputs);
  return { level: setting, why: ["chosen"] };
}

/** The level after the profile changed: a device made low steps down from full, and stays down. */
export function steppedDown(current: GroundChoice, profile: DeviceProfile): GroundChoice {
  if (current.level !== "full" || profile.name !== "low") return current;
  return { level: "reduced", why: [`low device profile (${profile.why.join(", ")})`] };
}
