// The playback bar, YouTube's way: play, time, a seekable line with graphs and markers,
// chat, share, gear and fullscreen. It hides itself (bar-model.mjs) and comes back on a poke.
//   transport: {first, last, perSecond, frame(), paused(), speed(), playingAt() (optional),
//               setPlayback(speed, paused), seek(frame) -> Promise, rewinds (optional: a seek
//               back is quick, so the keys step back and ahead and
//               a button goes to the next fight)}
//   sound:     {silent, muted, problem, setMuted(on), volume(channel), setVolume(channel, v),
//              onChange(f)} or null
//   live:      {text(), title(), settled()} or null: a live battle has a read-only bar, since the
//              engine cannot go back; it stays shown until settled()

import { clock } from "../../ui/clock.mjs";
import { DomWriter, element, setFlag, tagEvent, tagTracked } from "../../ui/dom.mjs";
import { icon } from "../../ui/icons.mjs";
import { track } from "../../usage/track.mjs";
import {
  BarVisibility,
  fractionIn,
  fractionOf,
  frameAt,
  nextSpeed,
  pixelFraction,
  playLook,
  SeekQueue,
  scrubAt,
} from "./bar-model.mjs";
import { chatMarks } from "./chat-model.mjs";
import { DEFAULT_METRIC } from "./graph/metrics.mjs";
import { mountGraphPanel } from "./graph/panel.mjs";
import { fullscreenLook, isFullscreen, onFullscreenChange, toggleFullscreen } from "./screen.mjs";
import { shortcutsFor } from "./shortcuts.mjs";
import { soundLook } from "./sound-look.mjs";
import { allyTeamName } from "./team-name.mjs";

const SWIPE_PX = 30;
const SHARE_CHOICES = "Choose where the link starts";

const percent = (fraction) => `${(fraction * 100).toFixed(3)}%`;

function button(props, children = []) {
  return element("button", { type: "button", ...props }, children);
}

// Shown while the mouse is over it or the sound button, or it has the focus (interface.css).
function volumeSlider() {
  const input = element("input", {
    type: "range",
    min: "0",
    max: "100",
    step: "1",
    className: "volume-level",
    title: "Volume",
  });
  input.setAttribute("aria-label", "Volume");
  input.setAttribute("aria-orientation", "vertical");
  tagEvent(input, "volume", { channel: "master", read: "value", as: "level" });
  return input;
}

function soundGroup() {
  const button = tagTracked(element("button", { type: "button", className: "sound" }), "sound");
  const volume = volumeSlider();
  const group = element("div", { className: "sound-group" }, [
    button,
    element("div", { className: "volume-pop" }, [volume]),
  ]);
  return { group, button, volume };
}

function buildBar(root, { withSound, withFullscreen, withFights }) {
  const play = tagTracked(button({ className: "play" }), "play");
  const sound = withSound ? soundGroup() : null;
  const fight = withFights
    ? tagTracked(
        button({ className: "next-fight", title: "Next fight (N)", ariaLabel: "Next fight" }, [
          icon("ahead", 20),
        ]),
        "seek",
      )
    : null;
  const time = element("span", { className: "time", textContent: "0:00" });
  const speed = tagTracked(button({ className: "speed", dataset: { label: "Speed" } }), "speed");
  const fill = element("div", { className: "fill" });
  const dot = element("div", { className: "dot" });
  const chatTicks = element("div", { className: "chat-ticks" });
  const track = element("div", { className: "track", title: "Drag to a time" }, [
    element("div", { className: "line" }),
    chatTicks,
    fill,
    dot,
  ]);
  const scrub = element("div", { className: "scrub", hidden: true });
  const chat = tagEvent(
    button({ className: "chat", title: "Chat", dataset: { label: "Chat" } }, [icon("chat", 18)]),
    "panel",
    {
      item: "chat",
      read: "pressed",
      as: "open",
    },
  );
  const share = tagEvent(
    button(
      {
        className: "share",
        title: "Share this moment",
        "aria-label": "Share this moment",
        dataset: { label: "Share" },
      },
      [icon("share", 18)],
    ),
    "share",
    { via: "bar" },
  );
  const shareMore = tagEvent(
    button({ className: "share-more", title: SHARE_CHOICES, "aria-label": SHARE_CHOICES }, [
      icon("up", 12),
    ]),
    "panel",
    { item: "share", read: "expanded", as: "open" },
  );
  const gear = tagEvent(
    button({
      className: "gear",
      textContent: "⚙",
      title: "Settings",
      dataset: { label: "Settings" },
    }),
    "panel",
    { item: "menu", read: "active", as: "open" },
  );
  const fullscreen = withFullscreen
    ? tagTracked(
        button({ className: "fullscreen", dataset: { label: "Full screen" } }),
        "fullscreen",
      )
    : null;
  const canvas = element("canvas");
  const marks = element("div", { className: "marks" });
  const playhead = element("div", { className: "playhead" });
  const graph = element("div", { className: "graph" }, [canvas, playhead, marks]);
  const row = element(
    "div",
    { className: "row" },
    [
      play,
      fight,
      sound?.group,
      time,
      track,
      speed,
      chat,
      share,
      shareMore,
      gear,
      fullscreen,
    ].filter(Boolean),
  );
  const bar = element("div", { id: "bar", className: "ui" }, [graph, row, scrub]);
  const menu = element("div", { id: "bar-menu", className: "ui", hidden: true });
  const peekFill = element("div", { className: "fill" });
  const peek = element("div", { id: "bar-peek" }, [peekFill]);
  const edge = element("div", { id: "bar-edge", title: "Show the playback bar" });
  root.append(bar, menu, peek, edge);
  return {
    bar,
    play,
    fight,
    sound: sound?.button ?? null,
    volume: sound?.volume ?? null,
    speed,
    time,
    scrub,
    track,
    chatTicks,
    fill,
    dot,
    chat,
    share,
    shareMore,
    gear,
    fullscreen,
    canvas,
    marks,
    playhead,
    graph,
    row,
    menu,
    peekFill,
    edge,
  };
}

// An icon, not a text mark: "⏸" is drawn as an emoji on some systems.
function showPlaying(button, playing) {
  const look = playLook(playing);
  button.replaceChildren(icon(look.icon, 20));
  button.title = look.says;
  button.setAttribute("aria-label", look.says);
}

function wireSound(ui, sound) {
  const show = () => {
    const look = soundLook(sound);
    ui.sound.replaceChildren(icon(look.icon, 20));
    ui.sound.title = look.title;
    ui.sound.setAttribute("aria-label", look.title);
    ui.sound.setAttribute("aria-pressed", String(!look.on));
    ui.sound.toggleAttribute("data-problem", look.problem === true);
  };
  // A tap that starts the sound (the browser's first gesture) only starts it.
  let startsSound = false;
  ui.sound.addEventListener("pointerdown", () => {
    startsSound = sound.silent && !sound.muted;
  });
  ui.sound.addEventListener("click", () => {
    if (!startsSound) sound.setMuted(!sound.muted);
    startsSound = false;
    show();
  });
  sound.onChange(show);
  show();
  wireVolume(ui.volume, sound);
}

// Moving the slider while muted unmutes, as YouTube's does.
function wireVolume(input, sound) {
  const show = () => {
    if (document.activeElement !== input)
      input.value = String(Math.round(sound.volume("master") * 100));
  };
  input.addEventListener("input", () => {
    const level = Number(input.value) / 100;
    sound.setVolume("master", level);
    if (sound.muted && level > 0) sound.setMuted(false);
  });
  sound.onChange(show);
  show();
}

function wireFullscreen(button) {
  const show = (on) => {
    const look = fullscreenLook(on);
    button.replaceChildren(icon(look.icon, 18));
    button.title = look.says;
    button.setAttribute("aria-label", look.says);
    button.setAttribute("aria-pressed", String(on));
  };
  button.addEventListener("click", async () =>
    track("fullscreen", { on: await toggleFullscreen() }),
  );
  onFullscreenChange(show);
  show(isFullscreen());
}

function timeText(frame, last, layout) {
  return layout === "phone" ? clock(frame) : `${clock(frame)} / ${clock(last)}`;
}

export function mountPlaybackBar(
  root,
  transport,
  {
    layout,
    stats = null,
    allyColour = () => "#fff",
    names = { teamName: String, allyName: allyTeamName, teamColour: () => "#fff" },
    metric = DEFAULT_METRIC,
    sound = null,
    fullscreen = false,
    cameraKeys = null,
    live = null,
    speed = () => transport.speed(),
    onSpeed = () => {},
    onSeek = () => {},
    onEvent = () => {},
    onFight = () => {},
    onMetric = () => {},
    ownMarks = () => [], // beside those of the statistics (graph/own-marks.mjs)
  },
) {
  const ui = buildBar(root, {
    withSound: sound !== null,
    withFullscreen: fullscreen,
    withFights: Boolean(transport.rewinds),
  });
  ui.bar.classList.toggle("live", live !== null);
  if (sound) wireSound(ui, sound);
  if (ui.fullscreen) wireFullscreen(ui.fullscreen);
  const visibility = new BarVisibility({ pinned: layout === "large" });
  visibility.poke(performance.now()); // shown on load, and then for HIDE_MS while playing
  const queue = new SeekQueue((frame) => transport.seek(frame));
  // detailFor: what the readout and chat ticks were made for ("": make them again).
  const state = {
    layout,
    dragFrame: null,
    spoilers: false,
    stats,
    drawnFor: "",
    detailFor: "",
    metric,
    playing: null,
  };
  const setMetric = (id) => {
    state.metric = id;
    state.drawnFor = "";
    state.detailFor = "";
    onMetric(id);
  };
  // Measured only after a resize: reading layout every frame forces a reflow every frame.
  const size = { stale: true, track: 1, trackLeft: 0, barLeft: 0, peek: 1, graph: "" };
  const resized = new ResizeObserver(() => {
    size.stale = true;
  });
  for (const el of [ui.row, ui.track, ui.graph, ui.peekFill.parentElement]) resized.observe(el);
  const writer = new DomWriter();
  const panel = mountGraphPanel(
    { ui },
    {
      stats: () => state.stats,
      frames: { first: transport.first, last: transport.last },
      ownMarks,
      metric: () => state.metric,
      spoilers: () => state.spoilers,
      allyColour,
      ...names,
      cameraKeys,
      shortcuts: shortcutsFor({ recorded: Boolean(transport.rewinds) }),
      onMetric: (id) => setMetric(id),
      onMetricsOpen: (open) => visibility.hold("metrics", open, performance.now()),
      onEvent,
    },
  );
  const now = () => performance.now();
  ui.speed.addEventListener("click", () => onSpeed(nextSpeed(speed())));
  const shownFrame = () => state.dragFrame ?? transport.frame();
  const seekTo = (frame) => {
    state.dragFrame = frame;
    queue.request(frame);
  };
  const userSeek = (frame) => {
    onSeek(frame);
    seekTo(frame);
  };
  const fractionAtPointer = (e, box) => {
    const r = box.getBoundingClientRect();
    return fractionIn(e.clientX, r.left, r.width);
  };
  // The time a seek at the pointer would land on. Hidden over a marker, which has its own tip.
  const showScrub = (e) => {
    if (e.target.closest?.(".marker")) return hideScrub();
    const line = { left: size.trackLeft, width: size.track };
    const at = scrubAt(e.clientX, line, transport.first, transport.last);
    writer.text(ui.scrub, at.text);
    writer.style(ui.scrub, "left", `${size.trackLeft - size.barLeft + at.offset}px`);
    if (ui.scrub.hidden) ui.scrub.hidden = false;
  };
  const hideScrub = () => {
    if (!ui.scrub.hidden) ui.scrub.hidden = true;
  };

  ui.play.addEventListener("click", () => {
    transport.setPlayback(transport.speed(), !transport.paused());
    visibility.poke(now());
  });
  ui.fight?.addEventListener("click", onFight);
  if (ui.fight) ui.fight.disabled = !stats;
  if (!live)
    for (const box of [ui.track, ui.graph]) {
      wireDrag(box, visibility, (e) =>
        userSeek(frameAt(fractionAtPointer(e, box), transport.first, transport.last)),
      );
      wireScrub(box, showScrub, hideScrub);
    }
  ui.graph.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse") return;
    const f = Math.min(1, Math.max(0, fractionAtPointer(e, ui.graph)));
    panel.hover(frameAt(f, transport.first, transport.last), f);
    state.detailFor = "";
  });
  ui.graph.addEventListener("pointerleave", () => {
    panel.hover(null);
    state.detailFor = "";
  });
  ui.gear.addEventListener("click", () => {
    ui.menu.hidden = !ui.menu.hidden;
    ui.gear.classList.toggle("on", !ui.menu.hidden);
    visibility.hold("menu", !ui.menu.hidden, now());
  });
  ui.edge.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    visibility.poke(now());
  });
  wireSwipeDown(ui.row, () => {
    closeMenu();
    visibility.hide();
  });
  const closeMenu = () => {
    ui.menu.hidden = true;
    ui.gear.classList.remove("on");
    visibility.hold("menu", false, now());
  };

  const drawChatTicks = (frame) => {
    const marks = chatMarks(state.stats?.chat ?? [], transport, frame, {
      spoilers: state.spoilers,
      mergeWithin: 4 / size.track,
    });
    const key = marks.map((m) => `${m.at}:${m.count}`).join();
    if (key === state.ticksFor) return;
    state.ticksFor = key;
    ui.chatTicks.replaceChildren(
      ...marks.map((m) =>
        element("i", {
          style: `left: ${(m.at * 100).toFixed(2)}%`,
          className: m.count > 1 ? "many" : "",
          title: `${m.count} chat line${m.count > 1 ? "s" : ""} at ${clock(m.frame)}`,
        }),
      ),
    );
  };

  // The graph spans exactly the line under it.
  const measure = () => {
    const left = ui.track.offsetLeft;
    size.track = Math.max(1, ui.track.offsetWidth);
    size.trackLeft = ui.track.getBoundingClientRect().left;
    size.barLeft = ui.bar.getBoundingClientRect().left;
    const right = ui.row.clientWidth - left - size.track;
    writer.style(ui.graph, "margin", `0 ${right}px 0 ${left}px`);
    writer.style(panel.ui.label, "width", `${Math.max(0, left - 12)}px`);
    size.peek = Math.max(1, ui.peekFill.parentElement.offsetWidth);
    size.graph = `${ui.graph.clientWidth}x${ui.graph.clientHeight}`;
    size.stale = false;
    state.detailFor = "";
  };

  const redrawGraph = () => {
    const key = `${size.graph}:${state.spoilers}:${state.metric}`;
    if (key === state.drawnFor) return;
    state.drawnFor = key;
    panel.draw();
  };

  // Whole pixels only.
  const writeLines = (fraction) => {
    const line = percent(pixelFraction(fraction, size.track));
    writer.style(ui.fill, "width", line);
    writer.style(ui.dot, "left", line);
    writer.style(ui.playhead, "left", line);
    writer.style(ui.peekFill, "width", percent(pixelFraction(fraction, size.peek)));
  };

  const writeDetail = (frame, time) => {
    const detail = `${time}:${state.metric}:${state.spoilers}`;
    if (detail === state.detailFor) return;
    state.detailFor = detail;
    panel.readout(frame);
    drawChatTicks(frame);
  };

  // Every display frame: writes only what changed.
  const update = () => {
    const t = now();
    const playing = !transport.paused();
    // A live battle keeps its bar shown until the engine has caught up.
    const shown = visibility.shown(t, { playing: playing && (live?.settled() ?? true) });
    setFlag("bar", shown ? "shown" : "hidden");
    const dragging =
      ui.track.classList.contains("dragging") || ui.graph.classList.contains("dragging");
    if (!dragging && queue.running === null) state.dragFrame = null;
    const frame = shownFrame();
    if (size.stale) measure();
    writeLines(fractionOf(frame, transport.first, transport.last));
    const time = timeText(frame, transport.last, state.layout);
    writer.text(ui.time, live ? live.text() : time);
    if (live) ui.time.title = live.title();
    const speedNow = speed();
    if (writer.text(ui.speed, `×${speedNow}`)) {
      ui.speed.title = `Speed ×${speedNow} (tap: ×${nextSpeed(speedNow)})`;
      ui.gear.dataset.speed = `×${speedNow}`;
    }
    if (playing !== state.playing) {
      state.playing = playing;
      showPlaying(ui.play, playing);
    }
    if (!shown) {
      state.detailFor = "";
      return;
    }
    redrawGraph();
    writeDetail(frame, time);
  };

  return {
    ui,
    visibility,
    queue,
    update,
    poke: () => visibility.poke(now()),
    seek: seekTo,
    frame: shownFrame,
    closeMenu,
    panel,
    setStats(stats) {
      state.stats = stats;
      if (ui.fight) ui.fight.disabled = !stats;
      state.drawnFor = "";
      state.detailFor = "";
    },
    setLayout(next) {
      state.layout = next;
    },
    setSpoilers(on) {
      state.spoilers = on;
      setFlag("spoilers", on ? "on" : "off");
      state.drawnFor = "";
      state.detailFor = "";
    },
    get metric() {
      return state.metric;
    },
    setMetric,
    redrawMarks() {
      state.drawnFor = "";
    },
  };
}

function wireDrag(target, visibility, onPosition) {
  let active = null;
  target.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    active = e.pointerId;
    target.setPointerCapture(e.pointerId);
    target.classList.add("dragging");
    visibility.hold("drag", true, performance.now());
    onPosition(e);
  });
  target.addEventListener("pointermove", (e) => {
    if (e.pointerId === active) onPosition(e);
  });
  const end = (e) => {
    if (e.pointerId !== active) return;
    active = null;
    target.classList.remove("dragging");
    visibility.hold("drag", false, performance.now());
  };
  target.addEventListener("pointerup", end);
  target.addEventListener("pointercancel", end);
}

// A mouse shows on hover, a finger or pen only while pressed.
function wireScrub(target, show, hide) {
  let pressed = false;
  target.addEventListener("pointerdown", (e) => {
    pressed = e.button === 0;
    if (pressed) show(e);
  });
  target.addEventListener("pointermove", (e) => {
    if (pressed || e.pointerType === "mouse") show(e);
  });
  const release = (e) => {
    pressed = false;
    if (e.pointerType !== "mouse") hide();
  };
  target.addEventListener("pointerup", release);
  target.addEventListener("pointercancel", release);
  target.addEventListener("pointerleave", () => {
    if (!pressed) hide();
  });
}

function wireSwipeDown(row, onSwipe) {
  let start = null;
  row.addEventListener("pointerdown", (e) => {
    start = e.target.closest("button, .track") ? null : e.clientY;
  });
  row.addEventListener("pointermove", (e) => {
    if (start !== null && e.clientY - start > SWIPE_PX) {
      start = null;
      onSwipe();
    }
  });
  row.addEventListener("pointerup", () => {
    start = null;
  });
}
