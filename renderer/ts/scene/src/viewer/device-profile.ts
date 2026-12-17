// A low-resource device, by measurement first. The page starts with a
// profile chosen from hints (a software renderer, an old phone GPU, little
// memory, few cores on a small screen with a high pixel ratio) and corrects it
// while playing from what it measures: frames still slow at the lowest render
// scale, or a decoder that cannot keep real time, make a standard device low;
// a device guessed low that draws fast and decodes in time becomes standard.
// A device made low by measurement stays low (no back and forth).
// What the low profile turns on: the low quality preset, the render scale
// capped at 1.5, the phone textures at half size, the minimap's dots 4 times a
// second. Each choice says why (for the debug log and the page's information).
// The ground's textures follow the profile too (ground-level.ts).
import { defaultBounds, isPhoneScreen, type ScaleBounds, type ScreenSize } from "./render-scale.ts";

export type ProfileName = "low" | "standard";
export type ProfileBy = "hints" | "measured" | "address";

/** What the page knows of the device before drawing. */
export interface DeviceHints {
  cores: number | null; // navigator.hardwareConcurrency
  memoryGb: number | null; // navigator.deviceMemory (Chromium; rounded, at most 8)
  gpu: string | null; // the renderer string (WebGL's unmasked renderer, or WebGPU's description)
  timerQuery: boolean; // GPU timestamps offered (old phone GPUs offer none)
  screen: ScreenSize;
}

export interface DeviceProfile {
  name: ProfileName;
  by: ProfileBy;
  why: string[];
  quality: "low" | "medium";
  scale: ScaleBounds;
  textureSize: "half" | "full";
  minimapHz: number; // the minimap's dots written this often (0: every frame)
}

/** What the page measures while playing, about once a second. */
export interface Measured {
  frameMs: number; // the median frame interval of the last window (-1: none yet)
  scaleAtMin: boolean; // the render scale is at its lowest
  decodeLimited: boolean; // the player plays slower than asked (decode-pace.ts)
}

const LOW_SCALE_CAP = 1.5;
const LOW_MINIMAP_HZ = 4;
const SLOW_FRAME_MS = 1000 / 24; // still this slow at the lowest scale: a low device
const FAST_FRAME_MS = 1000 / 50; // a device guessed low that draws this fast is not
const LOW_AFTER_S = 5; // seconds of slow measurements in a row before going low
const STANDARD_AFTER_S = 15; // seconds of fast ones before a guess of low is undone

// Old phone GPUs (Mali Midgard and Utgard, Adreno 3xx/4xx, PowerVR SGX and Rogue G6xxx).
const OLD_MOBILE_GPU = /mali-[t4]\d|adreno[^\d]*[34]\d\d\b|powervr (sgx|rogue g6)/i;
const SOFTWARE_GPU = /swiftshader|llvmpipe|softpipe|software/i;

/** Why the hints say a device is low; empty: they do not. */
export function lowHints(h: DeviceHints): string[] {
  const why: string[] = [];
  if (h.gpu && SOFTWARE_GPU.test(h.gpu)) why.push(`software renderer (${h.gpu})`);
  if (h.gpu && OLD_MOBILE_GPU.test(h.gpu)) why.push(`old phone GPU (${h.gpu})`);
  if (h.memoryGb !== null && h.memoryGb <= 2) why.push(`${h.memoryGb} GB of memory`);
  if (isPhoneScreen(h.screen) && h.cores !== null && h.cores <= 4 && !h.timerQuery)
    why.push(`${h.cores} cores, a small screen and no GPU timer`);
  return why;
}

/** A profile's settings on this screen. */
export function profileFor(
  name: ProfileName,
  screen: ScreenSize,
  by: ProfileBy,
  why: string[],
): DeviceProfile {
  const bounds = defaultBounds(screen);
  if (name === "standard")
    return {
      name,
      by,
      why,
      quality: "medium",
      scale: bounds,
      textureSize: "half",
      minimapHz: 0,
    };
  const max = Math.min(bounds.max, LOW_SCALE_CAP);
  return {
    name,
    by,
    why,
    quality: "low",
    scale: { min: Math.min(bounds.min, max), max },
    textureSize: "half",
    minimapHz: LOW_MINIMAP_HZ,
  };
}

/** The profile the hints choose, before anything is measured. */
export function startingProfile(hints: DeviceHints): DeviceProfile {
  const why = lowHints(hints);
  return why.length > 0
    ? profileFor("low", hints.screen, "hints", why)
    : profileFor("standard", hints.screen, "hints", ["no sign of a low-resource device"]);
}

/** The address's profile= (low or standard; auto or none: null). */
export function profileSetting(value: string | null): ProfileName | null {
  if (value === null || value === "" || value === "auto") return null;
  if (value === "low" || value === "standard") return value;
  throw new Error(`profile: ${value} is not auto, low or standard`);
}

/** Corrects the profile from measurements; a profile given by the address is kept. */
export class ProfileWatch {
  profile: DeviceProfile;
  private readonly screen: ScreenSize;
  private slowFor = 0; // seconds of measurements in a row that say low
  private fastFor = 0;

  constructor(start: DeviceProfile, screen: ScreenSize) {
    this.profile = start;
    this.screen = screen;
  }

  /** One second's measurement; returns the new profile when it changed, else null. */
  observe(m: Measured): DeviceProfile | null {
    if (this.profile.by === "address") return null;
    const drawn = m.frameMs >= 0; // (a fixed render scale measures no frames)
    const slowDraw = drawn && m.scaleAtMin && m.frameMs > SLOW_FRAME_MS;
    this.slowFor = slowDraw || m.decodeLimited ? this.slowFor + 1 : 0;
    this.fastFor = drawn && m.frameMs < FAST_FRAME_MS && !m.decodeLimited ? this.fastFor + 1 : 0;
    if (this.profile.name === "standard" && this.slowFor >= LOW_AFTER_S)
      return this.change("low", slowDraw ? slowWhy(m) : "the decoder cannot keep real time");
    if (
      this.profile.by === "hints" &&
      this.profile.name === "low" &&
      this.fastFor >= STANDARD_AFTER_S
    )
      return this.change(
        "standard",
        `frames fast (${Math.round(m.frameMs)} ms) and decoding in time`,
      );
    return null;
  }

  private change(name: ProfileName, why: string): DeviceProfile {
    this.profile = profileFor(name, this.screen, "measured", [why]);
    this.slowFor = 0;
    this.fastFor = 0;
    return this.profile;
  }
}

function slowWhy(m: Measured): string {
  return `frames slow (${Math.round(m.frameMs)} ms) at the lowest render scale`;
}
