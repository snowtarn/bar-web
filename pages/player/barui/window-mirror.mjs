// Mirrors the page's range toggles, volumes and overlay into BAR's settings window,
// the reverse of option-settings.mjs. Lines go to lua/switches.lua.

import { RANGE_WIDGETS, VOLUMES } from "./option-settings.mjs";
import { OVERLAY_KEY } from "./overlay-setting.mjs";

const percent = (fraction) => Math.round(fraction * 100);

export function rangeLines(name, on) {
  return RANGE_WIDGETS.filter((r) => r.toggle === name).map(
    (r) => `widget ${on ? "on" : "off"} ${r.widget}`,
  );
}

// Only volumes that differ from `sent`, key -> percent, which is updated.
export function volumeLines(sound, sent) {
  const lines = [];
  for (const { key, volume } of VOLUMES) {
    const now = percent(sound.volume(volume));
    if (sent[key] === now) continue;
    sent[key] = now;
    lines.push(`config ${key} ${now}`);
  }
  return lines;
}

export function mirrorToWindow({ ranges, sound, frameInfo = null, send, sent = {} }) {
  frameInfo?.onChange((on) => send(`config ${OVERLAY_KEY} ${on ? 1 : 0}`));
  ranges.onChange((name, on) => {
    for (const line of rangeLines(name, on)) send(line);
  });
  sound.onChange(() => {
    for (const line of volumeLines(sound, sent)) send(line);
  });
}
