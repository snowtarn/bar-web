// The skirmish's frame rate overlay. Off until asked for by `overlay=1`, Ctrl+Shift+F, BAR's
// settings window or the phone menu. The choice is kept on the device, shared with the replayer.

import { remember } from "../../shared/settings-store.mjs";
import { overlayStart } from "../barui/overlay-setting.mjs";
import { mountFrameOverlay, ownPing } from "../ui/frame-overlay.mjs";

export const OVERLAY_KEY = "KeyF";

export function isToggleKey(e) {
  return e.code === OVERLAY_KEY && e.ctrlKey && e.shiftKey && !e.altKey && !e.metaKey;
}

export function mountFrameInfo({
  root,
  viewer,
  params = new URLSearchParams(globalThis.location?.search),
  storage = undefined,
  win = globalThis,
  self = () => null,
}) {
  const overlay = mountFrameOverlay(root, {
    viewer,
    renderer: () => viewer.caps?.name ?? "",
    ping: () => ownPing(viewer.players?.(), self()),
  });
  const listeners = [];
  const set = (on) => {
    if (on === overlay.shown) return;
    overlay.show(on);
    remember("overlay", on ? "on" : "off", storage);
    for (const fn of listeners) fn(on);
  };
  const onKey = (e) => {
    if (!isToggleKey(e)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    set(!overlay.shown);
  };
  win.addEventListener("keydown", onKey, true); // before the engine's keys, which take every key
  let frame = 0;
  const loop = (now) => {
    overlay.tick(now);
    frame = win.requestAnimationFrame(loop);
  };
  frame = win.requestAnimationFrame(loop);
  overlay.show(overlayStart(params, storage));
  return {
    get on() {
      return overlay.shown;
    },
    set,
    toggle: () => set(!overlay.shown),
    onChange: (fn) => listeners.push(fn),
    stop() {
      win.removeEventListener("keydown", onKey, true);
      win.cancelAnimationFrame(frame);
      overlay.element.remove();
    },
  };
}
