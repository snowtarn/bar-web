// BAR's music on the watch page: a recorded replay runs no LuaUI, so the page chooses tracks as BAR's
// widget would (sound/recorded-music.mjs) from the recording's damage, and fetches them at the lowest
// rank (link-gate.mjs). base, fallbacks: content stores asked in order for the game (package-files.mjs).

import { MusicDirector } from "../sound/music-director.mjs";
import { musicTracks } from "../sound/music-tracks.mjs";
import { RecordedMusic } from "../sound/recorded-music.mjs";
import { damagePerSecond, warMeterSeries } from "../sound/war-meter.mjs";
import { packageInStores } from "../viewer/package-files.mjs";

const TICK_MS = 100;

export function gameClock(player) {
  const { first, perSecond } = player.manifest.frames;
  return {
    second: () => Math.max(0, Math.floor((player.frame - first) / perSecond)),
    begun: () => player.frame > first,
    ended: () => player.frame >= player.lastFrame,
  };
}

export const meterAt = (meter, second) =>
  meter.length === 0 ? 0 : meter[Math.min(second, meter.length - 1)];

// gamePackage adds a "/" before each path.
export const storeBase = (base) => base.replace(/\/+$/, "");

export function recordedMusic({ player, gameName, base, fallbacks = [], fetchFn }) {
  const state = { music: null, read: null, meter: new Float64Array(0), loading: null };
  const clock = gameClock(player);
  const store = storeBase(base);
  const load = () =>
    packageInStores([store, ...fallbacks.map(storeBase)], gameName, fetchFn).then(
      ({ names, read }) => {
        state.read = read;
        state.music = new RecordedMusic({
          player: state.player,
          director: new MusicDirector(musicTracks(names)),
          meterAt: () => meterAt(state.meter, clock.second()),
          ended: clock.ended,
          begun: clock.begun,
          volume: () => state.volume(),
        });
      },
    );
  return {
    sendMusic: (line) => state.music?.heard(line),
    readMusic: (file) => state.read?.(file) ?? Promise.resolve(null),
    setStats(stats) {
      state.meter = warMeterSeries(damagePerSecond(stats));
    },
    start(sound) {
      state.player = sound.music;
      state.volume = () => sound.volume("music");
      setInterval(() => tick(state, sound, load), TICK_MS);
    },
  };
}

function tick(state, sound, load) {
  if (!sound.isOn("musicOn") || sound.silent) return;
  state.loading ??= load().catch((error) =>
    console.warn(`music: the game's tracks could not be listed: ${error?.message ?? error}`),
  );
  state.music?.tick(TICK_MS / 1000);
}
