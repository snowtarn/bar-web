// The viewer's sound settings: mute, the music and effects switches and the volumes (0..1), kept
// in this browser. Music starts on where the connection allows it (music-default.mjs).

import { browserStorage } from "../../shared/storage.mjs";
import { musicAllowedHere } from "./music-default.mjs";

const KEY = "bar-web.sound";
export const DEFAULT_SETTINGS = Object.freeze({
  muted: false,
  musicOn: true,
  effectsOn: true,
  master: 0.6, // the engine's snd_volmaster 60
  effects: 1,
  music: 0.5, // BAR's snd_volmusic 50: the music widget's own volume, kept for the next game
  // BAR's settings window's channel volumes, each a factor of the effects volume
  battle: 1,
  general: 1,
  interface: 1,
  unitReply: 1,
});

// The Sound events' kind (interface/src/definition/sound.ts) -> its volume setting.
export const CHANNEL_VOLUMES = Object.freeze({
  1: "battle",
  2: "general",
  3: "unitReply",
  4: "interface",
});

const clamp01 = (v, fallback) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : fallback);

export const defaultsHere = (allowed = musicAllowedHere()) => ({
  ...DEFAULT_SETTINGS,
  musicOn: allowed,
});

const switchFrom = (value, fallback) => (typeof value === "boolean" ? value : fallback);

export function settingsFrom(text, defaults = DEFAULT_SETTINGS) {
  try {
    const s = JSON.parse(text ?? "{}") ?? {};
    return {
      muted: s.muted === true,
      musicOn: switchFrom(s.musicOn, defaults.musicOn),
      effectsOn: switchFrom(s.effectsOn, defaults.effectsOn),
      master: clamp01(s.master, DEFAULT_SETTINGS.master),
      effects: clamp01(s.effects, DEFAULT_SETTINGS.effects),
      music: clamp01(s.music, DEFAULT_SETTINGS.music),
      battle: clamp01(s.battle, DEFAULT_SETTINGS.battle),
      general: clamp01(s.general, DEFAULT_SETTINGS.general),
      interface: clamp01(s.interface, DEFAULT_SETTINGS.interface),
      unitReply: clamp01(s.unitReply, DEFAULT_SETTINGS.unitReply),
    };
  } catch {
    return { ...defaults };
  }
}

// Muting stays as it was.
export const resetSettings = (settings, defaults = defaultsHere()) => ({
  ...defaults,
  muted: settings.muted,
});

export function loadSettings(storage = browserStorage(), defaults = defaultsHere()) {
  try {
    return settingsFrom(storage?.getItem(KEY), defaults);
  } catch {
    return { ...defaults };
  }
}

export function saveSettings(settings, storage = browserStorage()) {
  try {
    storage?.setItem(KEY, JSON.stringify(settings));
  } catch {
    // private window or blocked storage: the settings last for this visit
  }
}
