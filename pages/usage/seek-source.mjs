// How a seek was asked for, told from the input just before it. "auto" is nothing the viewer
// did, such as a link's start.

export const RECENT_MS = 1500; // an input this long before the seek asked for it
const TIMELINE = "#bar .track, #bar .graph"; // the playback bar's (player/ui/playback-bar.mjs)

export class SeekSource {
  constructor(now) {
    this.now = now;
    this.last = null; // {via, at}
  }

  input(event) {
    const via =
      event.type === "keydown" ? "keys" : onTimeline(event.target) ? "timeline" : "control";
    this.last = { via, at: this.now() };
  }

  via() {
    const recent = this.last !== null && this.now() - this.last.at <= RECENT_MS;
    return recent ? this.last.via : "auto";
  }
}

const onTimeline = (target) => Boolean(target?.closest?.(TIMELINE));

export function listenForSeeks(document, source) {
  const onInput = (event) => source.input(event);
  document.addEventListener("pointerdown", onInput, true);
  document.addEventListener("keydown", onInput, true);
  return () => {
    document.removeEventListener("pointerdown", onInput, true);
    document.removeEventListener("keydown", onInput, true);
  };
}
