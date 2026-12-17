// How loud BAR plays a sound, as numbers: the engine's OpenAL distance model (engine
// CSoundSource::Play, CSound::UpdateListenerReal) and BAR snd_battle_volume_controller.lua.

export const REFERENCE_DISTANCE = 200; // elmos (REFERENCE_DIST)
const ROLLOFF_FACTOR = 5; // ROLLOFF_FACTOR, times the item's rolloff
const FULL_ROLLOFF_HEIGHT = 600; // up to this height above the ground, the full rolloff

// Far above the ground sounds carry further.
export function heightFactor(cameraHeight) {
  return Math.min(1, FULL_ROLLOFF_HEIGHT / Math.max(1, cameraHeight));
}

export function rolloffOf(itemRolloff, cameraHeight) {
  return ROLLOFF_FACTOR * itemRolloff * heightFactor(cameraHeight);
}

// Web Audio's "inverse" model is the same formula.
export function distanceGain(distance, rolloff) {
  const d = Math.max(distance, REFERENCE_DISTANCE);
  return REFERENCE_DISTANCE / (REFERENCE_DISTANCE + rolloff * (d - REFERENCE_DISTANCE));
}

// 0.03..1 by the orbit camera's distance.
export function battleZoomScale(cameraDistance) {
  const percent = 100 - Math.sqrt(Math.max(0, cameraDistance) * 0.5);
  return Math.min(100, Math.max(3, percent)) / 100;
}

// base · (1 ± mod) (engine GetGain, GetPitch)
export function varied(base, mod, random = Math.random) {
  return mod > 0 ? base * (1 + (random() * 2 - 1) * mod) : base;
}
