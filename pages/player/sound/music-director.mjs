// BAR's choice of music for recorded replays, as its music widget makes it (BAR
// gui_advplayerslist_music_new.lua PlayNewTrack and its interruptions), without the event and
// boss-fight tracks. Game over plays a spectator's track: neither victory nor defeat. A track
// gives way after 20 to 60 seconds when the battle has moved away from its kind.

import { LEVELS } from "./war-meter.mjs";

const INTERRUPT_SECONDS = [20, 60];

function shuffled(list, random) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export class MusicDirector {
  constructor(tracks, { random = Math.random, levels = LEVELS } = {}) {
    this.random = random;
    this.levels = levels;
    this.lists = Object.fromEntries(
      Object.entries(tracks).map(([kind, list]) => [kind, shuffled(list, random)]),
    );
    this.turn = Object.fromEntries(Object.keys(tracks).map((kind) => [kind, 0]));
    this.interlude = false; // BAR's playInterlude
  }

  next(meter, gameOver) {
    const kind = this.kindFor(meter, gameOver);
    const list = this.lists[kind] ?? [];
    if (list.length === 0) return null;
    const file = list[this.turn[kind] % list.length];
    this.turn[kind]++;
    return { kind, file };
  }

  kindFor(meter, gameOver) {
    if (gameOver) return "gameover";
    if (meter >= this.levels.high) {
      this.interlude = true;
      return "warhigh";
    }
    if (this.interlude && this.lists.interludes?.length > 0) {
      this.interlude = false;
      return "interludes";
    }
    const warLow = meter >= this.levels.low;
    this.interlude = this.random() <= (warLow ? 0.5 : 0.75);
    return warLow ? "warlow" : "peace";
  }

  interruptAfter() {
    const [low, high] = INTERRUPT_SECONDS;
    return low + Math.floor(this.random() * (high - low + 1));
  }

  givesWay(kind, meter) {
    const { low, high } = this.levels;
    if (kind === "peace") return meter > (high + low) * 0.5;
    if (kind === "warlow") return meter > high * 2 || meter <= low * 0.25;
    if (kind === "warhigh") return meter <= low * 0.5;
    if (kind === "interludes") return meter > high * 1.05;
    return false;
  }
}
