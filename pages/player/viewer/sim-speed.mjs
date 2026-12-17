// The viewer's speed readout, from the render interface (the simulation frame it
// publishes and the engine side's playback state), so that it does not depend on
// the logger widget, which is off by default (the worker's own progress counts
// the widget's lines and stays at frame 0 without it).

const GAME_FPS = 30;
const WINDOW_MS = 3000;

// Simulation frames per second over the last WINDOW_MS of samples {frame, at}.
export function createSpeedMeter(windowMs = WINDOW_MS) {
  let samples = [];
  return {
    add(frame, at) {
      samples.push({ frame, at });
      samples = samples.filter((s) => at - s.at <= windowMs);
    },
    fps() {
      const first = samples[0];
      const last = samples[samples.length - 1];
      if (!first || last.at <= first.at) return 0;
      return ((last.frame - first.frame) * 1000) / (last.at - first.at);
    },
  };
}

// One line: where the playback is and how fast it runs.
export function playingText({ frame, lastFrame, fps, wantedSpeed, paused }) {
  const of = lastFrame ? ` of ${lastFrame}` : "";
  const state = paused ? "paused" : `${fps.toFixed(0)} frames/s (x${(fps / GAME_FPS).toFixed(1)})`;
  const wanted = wantedSpeed > 0 ? `, speed asked x${wantedSpeed.toFixed(1)}` : "";
  return `frame ${frame}${of}, ${state}${wanted}`;
}
