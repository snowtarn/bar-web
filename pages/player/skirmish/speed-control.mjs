// A local skirmish's pause, speed and FPS switch on a computer, under BAR's menu buttons. It uses
// the engine's own pause and speed, so it shares state with BAR's Pause, + and - keys.

export const SPEEDS = Object.freeze([0.5, 1, 2, 3, 5]);
const GAP_PX = 6;
const TOP_PX = 40; // under BAR's buttons before they are drawn
const PLACE_MS = 500;

export function stepSpeed(current, step) {
  const distances = SPEEDS.map((speed) => Math.abs(speed - current));
  const nearest = distances.indexOf(Math.min(...distances));
  return SPEEDS[Math.max(0, Math.min(SPEEDS.length - 1, nearest + step))];
}

export const speedText = (speed) => `×${Number(speed.toFixed(2))}`;

// Of the panel's top line, since BAR draws the question after Quit with the same panel. In CSS
// pixels, null while BAR's buttons are not drawn.
export function bottomOfLabels(labels, panel) {
  const own = labels.filter((label) => label.panel === panel);
  if (own.length === 0) return null;
  const top = Math.min(...own.map((label) => label.at[1]));
  const line = own.filter((label) => label.at[1] < top + label.size);
  return Math.max(...line.map((label) => label.at[1] + label.size));
}

function button(doc, text, label, onClick) {
  const element = doc.createElement("button");
  element.type = "button";
  element.textContent = text;
  element.setAttribute("aria-label", label);
  element.addEventListener("click", onClick);
  element.addEventListener("mousedown", (e) => e.preventDefault()); // the game keeps the keys
  return element;
}

function frameButton(doc, frameInfo) {
  if (!frameInfo) return null;
  const element = button(doc, "FPS", "Frame rate and times", () => frameInfo.toggle());
  element.classList.add("speed-control-fps");
  return element;
}

function buildBar(doc, viewer, ask, frameInfo) {
  const state = () => viewer.playback;
  const speed = () => state().wantedSpeed || 1;
  const bar = doc.createElement("div");
  bar.className = "speed-control";
  const pause = button(doc, "Pause", "Pause or resume", () =>
    ask({ speed: 0, paused: !state().paused }),
  );
  const slower = button(doc, "−", "Slower", () =>
    ask({ speed: stepSpeed(speed(), -1), paused: state().paused }),
  );
  const shown = doc.createElement("span");
  shown.className = "speed-control-speed";
  const faster = button(doc, "+", "Faster", () =>
    ask({ speed: stepSpeed(speed(), 1), paused: state().paused }),
  );
  const fps = frameButton(doc, frameInfo);
  bar.append(pause, slower, shown, faster, ...(fps ? [fps] : []));
  let last = null;
  // Written only when it changes: the browser lays out and paints again after every write.
  const show = () => {
    const now = [state().paused, speed(), frameInfo?.on].join();
    if (now === last) return;
    last = now;
    fps?.setAttribute("aria-pressed", frameInfo.on ? "true" : "false");
    pause.textContent = state().paused ? "Resume" : "Pause";
    shown.textContent = speedText(speed());
    slower.disabled = speed() <= SPEEDS[0];
    faster.disabled = speed() >= SPEEDS[SPEEDS.length - 1];
  };
  return { bar, show };
}

export function mountSpeedControl({
  root,
  viewer,
  below = () => null,
  frameInfo = null,
  win = globalThis,
}) {
  const doc = root.ownerDocument;
  const ask = (playback) => viewer.setPlayback(playback);
  const { bar, show } = buildBar(doc, viewer, ask, frameInfo);
  root.append(bar);
  const place = () => {
    const bottom = below();
    bar.style.top = `${bottom === null ? TOP_PX : Math.round(bottom + GAP_PX)}px`;
  };
  let frame = 0;
  const loop = () => {
    show();
    frame = win.requestAnimationFrame(loop);
  };
  loop();
  place();
  const placing = win.setInterval(place, PLACE_MS);
  return {
    element: bar,
    stop() {
      win.cancelAnimationFrame(frame);
      win.clearInterval(placing);
      bar.remove();
    },
  };
}
