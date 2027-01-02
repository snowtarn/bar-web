// The shared interface (docs/interface-guide.md): the playback bar and gear menu, collapsible
// views, chat, touch camera, share links, laid out by screen size and input. The pages give it
// what they have; every option but transport and world() may be absent:
//   transport (with `connection` when streamed), world(), viewer, hud, canvas, CameraTouch,
//   cameraKeys, stats, cameras, sound, resolution, renderer, quality, snapshot(),
//   windKnown (the recording has the wind), rendererLabel, toasts, helpMode,
//   moment (where to go on: moment.mjs), live {text(), title(), settled()}, say(text),
//   embedded (in another website's page: nothing that leads to our site or writes its address)

import { remember, stored } from "../../shared/settings-store.mjs";
import { browserStorage } from "../../shared/storage.mjs";
import { clock } from "../../ui/clock.mjs";
import { deviceInfo } from "../../ui/device-info.mjs";
import { element, setFlag } from "../../ui/dom.mjs";
import { pageAttachments } from "../../ui/feedback/attachments.mjs";
import { mountFeedback } from "../../ui/feedback/index.mjs";
import { icon } from "../../ui/icons.mjs";
import { isPortrait, layoutOf, minimapPlace, openAtStart } from "../../ui/layout.mjs";
import { shareLink } from "../../ui/share.mjs";
import { mountToasts } from "../../ui/toasts.mjs";
import { track } from "../../usage/track.mjs";
import { CursorView, cursorSettings } from "../cursors/wiring.mjs";
import { debugHandle } from "../debug/active.mjs";
import { Parts } from "../parts/host.mjs";
import { mountPlayerList } from "../parts/players/panel.mjs";
import { mountResourceBars } from "../parts/resources/panel.mjs";
import { mountAboutView } from "./about-view.mjs";
import { staysShown } from "./bar-model.mjs";
import {
  cameraFogChoices,
  cameraFogLink,
  mountCameraFog,
  startCameraFog,
  wireCameraFree,
} from "./camera-fog-wiring.mjs";
import { mountCaptions } from "./captions.mjs";
import { chatSeekFrame, isChatEnter, senderTeam } from "./chat-model.mjs";
import { mountChatView } from "./chat-view.mjs";
import { cssColour } from "./colour.mjs";
import { mountConnectionMark } from "./connection/mark.mjs";
import { ExtraButtons } from "./extra-buttons.mjs";
import { mountFrameOverlay, ownPing } from "./frame-overlay.mjs";
import { fillMenu, markMenu } from "./gear-menu.mjs";
import { availableMetrics } from "./graph/metrics.mjs";
import { OwnMarks } from "./graph/own-marks.mjs";
import { barNames, goToEvent, rememberMetric, startMetric } from "./graph/wiring.mjs";
import { mountHelp } from "./help-view.mjs";
import { mountHomeButton } from "./home-link.mjs";
import { momentOf, restoreShown } from "./moment.mjs";
import { cameraPose, moveCamera } from "./move-camera.mjs";
import { collapsible, panelBody } from "./panels.mjs";
import { mountPlaybackBar } from "./playback-bar.mjs";
import { cameraAt, poseOnScreen } from "./player-model.mjs";
import { updatePlayers } from "./player-wiring.mjs";
import { wireResume } from "./resume.mjs";
import { fullscreenSupported, installedApp, offersFullscreen } from "./screen.mjs";
import { seekByToggle, seekToFight, stepBy } from "./seeks.mjs";
import { applyTeamColours, isOn, ordersStart, resourcesStart } from "./settings.mjs";
import { linkTo, readLink } from "./share-link.mjs";
import { mountShareMenu } from "./share-menu.mjs";
import { shortcutOf, shortcutsFor } from "./shortcuts.mjs";
import { Toggle, UndoStack } from "./toggle.mjs";
import { wireTouchCamera } from "./touch-camera.mjs";

const PANEL_MS = 250;
const LINK_MS = 2000;

function currentLayout() {
  const coarse = matchMedia("(pointer: coarse)").matches;
  return layoutOf({ width: innerWidth, height: innerHeight, coarse });
}

function allyColourOf(world) {
  return (allyTeam) => {
    const team = world().teams.find((t) => t.allyTeam === allyTeam && !t.gaia && t.present);
    return team ? cssColour(team.colour) : "#ccc";
  };
}

function minimapOf(ctx) {
  return ctx.hud?.minimap ?? null;
}

// Where the minimap ends, for the panels under it (interface.css: --minimap-bottom).
function noteMinimap(ctx) {
  const m = minimapOf(ctx);
  const right = m?.visible ? m.rect.x + m.rect.width : 0;
  document.documentElement.style.setProperty("--minimap-right", `${right}px`);
  const bottom = m?.visible ? m.rect.y + m.rect.height + 8 : 0;
  document.documentElement.style.setProperty("--minimap-bottom", `${bottom}px`);
}

// For the chat view above the unit view.
function noteInfo() {
  const info = document.getElementById("info");
  const shown = info !== null && info.getClientRects().length > 0;
  const space = shown ? info.offsetHeight + 8 : 0;
  document.documentElement.style.setProperty("--info-space", `${space}px`);
}

function wireLayout(ctx) {
  const apply = () => {
    const layout = currentLayout();
    setFlag("layout", layout);
    ctx.bar.setLayout(layout);
    ctx.bar.visibility.pinned = staysShown(layout, ctx.keepBar);
    minimapOf(ctx)?.place(
      minimapPlace(layout, {
        height: innerHeight,
        portrait: isPortrait({ width: innerWidth, height: innerHeight }),
      }),
    );
    noteMinimap(ctx);
    return layout;
  };
  addEventListener("resize", apply);
  ctx.setKeepBar = (on) => {
    ctx.keepBar = on;
    apply();
  };
  return apply();
}

// The camera a link or a return starts with; null for the whole map, which each screen shows from
// its own distance (a phone's upright picture needs to be further away than a wide screen's).
function keptCamera({ viewer }) {
  return viewer && !viewer.showsWholeMap ? cameraPose(viewer) : null;
}

// A handle for a view the HUD draws; interface.css places it over the view's corner.
function handleFor(root, name, iconName) {
  const handle = element(
    "button",
    { type: "button", className: "ui handle", id: `${name}-handle` },
    [icon(iconName, 14)],
  );
  root.append(handle);
  return handle;
}

function shortcutActions(ctx) {
  return {
    play: () => ctx.transport.setPlayback(ctx.transport.speed(), !ctx.transport.paused()),
    // the first key only starts the sound
    mute: () => {
      const { sound } = ctx;
      if (sound && (!sound.silent || sound.muted)) sound.setMuted(!sound.muted);
    },
    back: () => onEscape(ctx),
    step: ({ seconds }) => stepBy(ctx, seconds),
    fight: () => seekToFight(ctx),
    keys: () => ctx.bar.panel.toggleLegend(),
  };
}

function wireKeys(ctx) {
  const actions = shortcutActions(ctx);
  const shortcuts = shortcutsFor({ recorded: Boolean(ctx.transport.rewinds) });
  // A focused button would also be pressed by Space's release, undoing the toggle, so the page
  // takes the key's press and release itself.
  addEventListener("keydown", (e) => {
    const shortcut = shortcutOf(e, shortcuts);
    if (!shortcut) return;
    if (shortcut.once) e.preventDefault();
    if (shortcut.once && e.repeat) return;
    actions[shortcut.id](shortcut);
  });
  addEventListener("keyup", (e) => {
    if (shortcutOf(e, shortcuts)?.once) e.preventDefault();
  });
  // The bar shows on any input, as YouTube's does; capture so the camera's presses count too.
  addEventListener("pointermove", (e) => {
    if (e.pointerType === "mouse") ctx.bar.poke();
  });
  addEventListener("pointerdown", () => ctx.bar.poke(), true);
  addEventListener("keydown", () => ctx.bar.poke(), true);
}

function wireTouch(ctx) {
  const { viewer, hud, canvas, CameraTouch } = ctx;
  if (!viewer || !canvas || !CameraTouch) return;
  ctx.touch = new CameraTouch(viewer.camera);
  ctx.touch.bounds = viewer.mapSize();
  wireTouchCamera(canvas, {
    viewer,
    touch: ctx.touch,
    onTap: (id) => {
      if (id >= 0) select(ctx, [id]);
      else {
        hud?.select([]);
        ctx.bar.poke();
      }
    },
    onBox: (ids) => select(ctx, ids),
    onGesture: wireCameraFree(ctx, canvas),
  });
}

// Tapping the one selected unit again clears the selection.
function select(ctx, ids) {
  const before = ctx.viewer?.selection ?? [];
  const again = ids.length === 1 && before.length === 1 && before[0] === ids[0];
  const next = again ? [] : ids;
  ctx.hud?.select(next);
  noteSelection(ctx, before, next);
  if (next.length > 0) {
    ctx.panels.unit.set(true);
    navigator.vibrate?.(10);
  }
}

async function startAtLink(ctx) {
  const { frame, camera, paused, view, speed = null, shown = null } = ctx.resume.start();
  if (camera && ctx.viewer) moveCamera(ctx.viewer, camera);
  // remembered view choices come back through their hook
  if (!view) startCameraFog(ctx, readLink(new URLSearchParams(location.search)));
  if (speed !== null) ctx.wantedSpeed = speed;
  if (paused || speed !== null) ctx.transport.setPlayback(speed ?? ctx.transport.speed(), paused);
  if (shown) restoreShown(ctx, shown);
  if (frame !== null)
    await ctx.transport.seek(Math.min(ctx.transport.last, Math.max(ctx.transport.first, frame)));
}

// Null at the end: a replay watched to its end starts anew.
function placeNow(ctx) {
  if (ctx.transport.atEnd()) return null;
  return { frame: ctx.transport.frame(), camera: keptCamera(ctx) };
}

function linkNow(ctx, frame = ctx.transport.frame()) {
  return linkTo(location.href, {
    frame,
    camera: keptCamera(ctx),
    graph: ctx.bar.metric,
    ...cameraFogLink(ctx),
  });
}

function keepLinkCurrent(ctx) {
  return setInterval(() => {
    const href = linkNow(ctx);
    if (href !== location.href) history.replaceState(null, "", href);
  }, LINK_MS);
}

async function share(ctx, frame) {
  const url = linkNow(ctx, frame);
  const outcome = await shareLink({ url, title: document.title });
  const view = ctx.viewer ? " with this view" : "";
  if (outcome === "copied")
    ctx.toasts.show({ text: `Link copied, it starts at ${clock(frame)}${view}` });
  if (outcome === "failed") ctx.shareMenu.showLink(url);
}

function mountShare(root, ctx) {
  const { bar, transport } = ctx;
  ctx.shareNow = () => share(ctx, transport.frame());
  const buttons = { share: bar.ui.share, more: bar.ui.shareMore };
  return mountShareMenu(root, buttons, {
    transport,
    steps: shortcutsFor({ recorded: Boolean(transport.rewinds) }).filter((s) => s.seconds),
    onStep: (seconds) => stepBy(ctx, seconds),
    onShare: (frame) => share(ctx, frame),
    onOpen: (open) => {
      if (open) bar.closeMenu();
      bar.visibility.hold("share", open, performance.now());
    },
  });
}

// What leads to the site's other pages, or to this one again.
function mountSiteParts(root, ctx) {
  ctx.home = mountHomeButton(ctx.bar.ui.gear);
  ctx.shareMenu = mountShare(root, ctx);
  ctx.feedback = mountFeedback(root, {
    attachments: () => feedbackAttachments(ctx),
    toast: (spec) => ctx.toasts.show(spec),
  });
}

function updatePanels(ctx) {
  if (ctx.viewer) setFlag("has-selection", ctx.viewer.selection.length > 0);
  noteInfo();
  markMenu(ctx);
  ctx.chatView.update();
  updatePlayers(ctx);
  ctx.cursorView.update();
}

function noteSelection(ctx, before, next) {
  track("select", { count: next.length });
  if (next.length === 0) ctx.undo.drop("select");
  else ctx.undo.push("select", () => ctx.hud?.select(before));
}

// Escape closes an open view, else undoes the latest choice, one at a time.
function onEscape(ctx) {
  if (ctx.about?.open) ctx.about.set(false);
  else if (ctx.feedback?.open) ctx.feedback.set(false);
  else if (ctx.shareMenu?.open) ctx.shareMenu.set(false);
  else if (ctx.bar.panel.metricsOpen) ctx.bar.panel.closeMetrics();
  else if (!ctx.bar.ui.menu.hidden) ctx.bar.closeMenu();
  else ctx.undo.undoLatest();
}

function colourOfSender(ctx) {
  return (name) => {
    const team = senderTeam(ctx.world(), name, ctx.stats?.teams);
    return team ? cssColour(team.colour) : "var(--ui-dim)";
  };
}

// Counted from 0: what "-> team N" names.
function allyTeamOfSender(ctx) {
  return (name) => senderTeam(ctx.world(), name, ctx.stats?.teams)?.allyTeam ?? null;
}

function mountChat(root, ctx) {
  ctx.chat = {
    get open() {
      return !ctx.chatView.view.hidden;
    },
    set(on) {
      if (on) ctx.parts.places.closeColumn(); // the chat takes it
      ctx.chatView.view.hidden = !on;
      setFlag("chat-open", on);
      ctx.bar.ui.chat.classList.toggle("on", on);
      ctx.bar.ui.chat.setAttribute("aria-pressed", String(on));
      if (on) {
        ctx.chatView.follow();
        ctx.chatView.update(true);
      }
    },
  };
  ctx.chatView = mountChatView(root, {
    lines: () => ctx.stats?.chat ?? [],
    frame: () => ctx.transport.frame(),
    spoilers: () => ctx.settings.spoilers,
    colourOf: colourOfSender(ctx),
    allyTeamOf: allyTeamOfSender(ctx),
    chosen: (index) => ctx.seekToggle.isActive(`chat:${index}`),
    onLine: (line) => {
      track("chat", { action: "line" });
      return seekByToggle(
        ctx,
        `chat:${ctx.stats.chat.indexOf(line)}`,
        chatSeekFrame(line, ctx.transport.first, ctx.transport.perSecond),
      );
    },
    onClose: () => ctx.chat.set(false),
    send: ctx.say ?? null,
    sendHint: "Message the spectators",
  });
  ctx.bar.ui.chat.addEventListener("click", () => ctx.chat.set(!ctx.chat.open));
  if (ctx.say) addEventListener("keydown", (e) => startTypingOnEnter(ctx, e));
  ctx.captions = mountCaptions(
    root,
    (index) => {
      track("panel", { item: "chat", open: true });
      ctx.chat.set(true);
      ctx.chatView.showLine(index);
    },
    allyTeamOfSender(ctx),
  );
  ctx.chat.set(false);
}

// In a live game Enter opens the chat on its typing line, as in BAR.
function startTypingOnEnter(ctx, e) {
  if (!isChatEnter(e)) return;
  e.preventDefault();
  ctx.chat.set(true);
  ctx.chatView.startTyping();
}

function overlayStart(params) {
  const asked = { 1: "on", 0: "off" }[params.get("overlay")];
  return asked ?? stored("overlay") ?? "off";
}

function mountOverlay(root, ctx) {
  if (!ctx.viewer) return;
  ctx.overlay = mountFrameOverlay(root, {
    viewer: ctx.viewer,
    renderer: () => ctx.rendererLabel ?? ctx.viewer.caps.name,
    ping: () => ownPing(ctx.viewer.players?.(), ctx.self),
  });
  ctx.setOverlay = (on) => {
    ctx.overlay.show(on);
    remember("overlay", on ? "on" : "off");
  };
  ctx.overlay.show(overlayStart(new URLSearchParams(location.search)) === "on");
}

function aboutSnapshot(ctx) {
  const page = ctx.snapshot?.() ?? {};
  const debug = debugHandle();
  const { transport } = ctx;
  return {
    ...page,
    device: page.device ?? deviceInfo(globalThis, null, null), // for the engine viewer
    session: debug ? { id: debug.session, debug: debug.enabled } : null,
    replay: page.replay && {
      ...page.replay,
      frame: transport.frame(),
      firstFrame: transport.first,
    },
    connection: transport.connection?.value ?? null,
    sound: soundInfo(ctx.sound),
  };
}

function soundInfo(sound) {
  if (!sound?.voices) return null;
  const rate = sound.stats().sampleRate ?? sound.sampleRate.effective; // before the sound starts
  return {
    voices: sound.voices.effective,
    voicesWhy: sound.voices.why,
    sampleRate: rate,
    sampleRateWhy: sound.sampleRate.setting === "auto" ? "automatic" : "chosen",
  };
}

function feedbackAttachments(ctx) {
  return pageAttachments({
    snapshot: () => aboutSnapshot(ctx),
    transport: ctx.transport,
    camera: () => keptCamera(ctx),
    link: () => linkNow(ctx),
    debug: () => debugHandle()?.tail() ?? "",
  });
}

function followTick(ctx) {
  if (ctx.followed === null || !ctx.viewer) return;
  const pose = cameraAt(ctx.cameras?.samples[ctx.followed], ctx.transport.frame());
  if (pose) moveCamera(ctx.viewer, poseOnScreen(pose, innerWidth / innerHeight));
}

export function mountInterface(root, options) {
  const ctx = {
    cameras: null,
    stats: null,
    followed: null,
    settings: { spoilers: false, rotate: false },
    seekToggle: new Toggle(),
    speedToggle: new Toggle(),
    graphToggle: new Toggle(),
    undo: new UndoStack(),
    players: { expanded: null, shown: true }, // expanded: whose details are open
    keepBar: isOn("keepbar", new URLSearchParams(location.search)),
    resources: resourcesStart(new URLSearchParams(location.search)),
    ...options,
  };
  ctx.toasts ??= mountToasts(root);
  ctx.marks = new OwnMarks({
    onChange: () => {
      ctx.bar.redrawMarks();
      ctx.refillMenu();
    },
    onPress: ({ id, owner }) => ctx.parts.pressed(owner, "timelineClick", id),
  });
  ctx.parts = new Parts(root, ctx);
  const toast = (spec) => ctx.toasts.show(spec);
  ctx.bar = mountPlaybackBar(root, ctx.transport, {
    layout: currentLayout(),
    stats: ctx.stats,
    allyColour: allyColourOf(ctx.world),
    names: barNames(ctx),
    metric: startMetric(),
    sound: ctx.sound ?? null,
    cameraKeys: ctx.cameraKeys ?? null,
    live: ctx.live ?? null,
    fullscreen: offersFullscreen({ supported: fullscreenSupported(), installed: installedApp() }),
    speed: () => ctx.wantedSpeed ?? ctx.transport.speed(),
    onSpeed: (speed) => {
      ctx.speedToggle.forget();
      ctx.wantedSpeed = speed;
      ctx.transport.setPlayback(speed, ctx.transport.paused());
      markMenu(ctx);
    },
    onSeek: () => ctx.seekToggle.forget(),
    ownMarks: () => ctx.marks.shown,
    onEvent: (e) => {
      if (e.own) ctx.marks.onPress(e);
      return goToEvent(ctx, e);
    },
    onFight: () => seekToFight(ctx),
    onMetric: (id) => {
      track("graph", { metric: id });
      rememberMetric(id);
      markMenu(ctx);
    },
  });
  ctx.extras = new ExtraButtons(ctx.bar.ui.chat, (id, owner) =>
    ctx.parts.pressed(owner, "buttonClick", id),
  );
  if (ctx.transport.connection)
    ctx.connection = mountConnectionMark(root, ctx.bar, ctx.transport, ctx.transport.connection);
  if (ctx.viewer) ctx.viewer.showOrders = ordersStart(new URLSearchParams(location.search));
  applyTeamColours(ctx.viewer, new URLSearchParams(location.search));
  ctx.layout = wireLayout(ctx);
  ctx.cursorView = new CursorView(
    ctx,
    ctx.canvas,
    cursorSettings(new URLSearchParams(location.search)),
  );
  const open = openAtStart(ctx.layout, {
    width: innerWidth,
    portrait: isPortrait({ width: innerWidth, height: innerHeight }),
  });
  mountCameraFog(ctx);
  ctx.onCameraFog = () => {
    markMenu(ctx);
    updatePlayers(ctx);
  };
  ctx.playerList = mountPlayerList(ctx.parts.player("players"));
  ctx.resourceBars = mountResourceBars(ctx.parts.player("resources"), ctx.resources);
  ctx.panels = {
    minimap: collapsible("minimap", handleFor(root, "minimap", "map"), {
      title: "the minimap",
      open: open.minimap,
      onChange: (on) => {
        minimapOf(ctx)?.show(on);
        noteMinimap(ctx);
      },
    }),
    players: collapsible("players", ctx.playerList.handle, {
      title: "the players",
      open: open.players,
    }),
    unit: collapsible("unit", handleFor(root, "unit", "unit"), {
      title: "the unit view",
      open: open.unit,
    }),
  };
  panelBody(document.getElementById("minimap"), "minimap");
  mountChat(root, ctx);
  ctx.linkNow = () => linkNow(ctx);
  if (ctx.embedded) for (const b of [ctx.bar.ui.share, ctx.bar.ui.shareMore]) b.remove();
  else mountSiteParts(root, ctx);
  ctx.select = (ids) => select(ctx, ids);
  mountOverlay(root, ctx);
  ctx.about = mountAboutView(root, { snapshot: () => aboutSnapshot(ctx), toast });
  ctx.help = ctx.helpMode
    ? mountHelp(root, {
        touch: matchMedia("(pointer: coarse)").matches,
        steps: Boolean(ctx.transport.rewinds),
        storage: browserStorage(),
        mode: ctx.helpMode,
      })
    : null;
  ctx.refillMenu = () => fillMenu(ctx.bar.ui.menu, ctx);
  ctx.refillMenu();
  ctx.bar.setSpoilers(false);
  wireKeys(ctx);
  wireTouch(ctx);
  if (ctx.hud?.hooks)
    ctx.hud.hooks.onSelect = (before, next) => {
      noteSelection(ctx, before, next);
      if (next.length > 0) ctx.panels.unit.set(true);
    };
  addEventListener("resize", () => {
    ctx.layout = currentLayout();
    ctx.cursorView.resize(ctx.layout);
  });
  let running = true;
  const frame = (now) => {
    if (!running) return;
    ctx.overlay?.tick(now);
    followTick(ctx);
    ctx.cursorView.tick(now);
    ctx.markers?.tick(ctx.transport.frame());
    ctx.bar.update();
    ctx.shareMenu?.update();
    ctx.captions(ctx.stats?.chat, ctx.transport.frame(), {
      max: ctx.layout === "phone" ? 2 : 4,
      speed: ctx.transport.paused() ? 1 : ctx.transport.speed(),
    });
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  const panelTimer = setInterval(() => updatePanels(ctx), PANEL_MS);
  const linkTimer = ctx.embedded ? null : keepLinkCurrent(ctx);
  ctx.resume = wireResume(() => placeNow(ctx), { moment: ctx.moment });
  ctx.resume.viewChoices(cameraFogChoices(ctx));
  ctx.ready = startAtLink(ctx);
  return {
    ctx,
    toasts: ctx.toasts,
    moment: () => momentOf(ctx, keptCamera(ctx)),
    setStats(stats) {
      ctx.stats = stats;
      ctx.bar.setStats(stats);
      // the engine viewer's metrics grow as it runs
      const metrics = availableMetrics(stats)
        .map((m) => m.id)
        .join();
      if (metrics !== ctx.metricsInMenu) {
        ctx.metricsInMenu = metrics;
        fillMenu(ctx.bar.ui.menu, ctx);
      }
    },
    setCameras(cameras) {
      ctx.cameras = cameras;
      fillMenu(ctx.bar.ui.menu, ctx);
    },
    setCursors(source) {
      ctx.cursorView.onAbsent = () => fillMenu(ctx.bar.ui.menu, ctx);
      ctx.cursorView.setSource(source);
      fillMenu(ctx.bar.ui.menu, ctx);
    },
    stop() {
      running = false;
      ctx.parts.stop();
      clearInterval(panelTimer);
      clearInterval(linkTimer);
    },
  };
}
