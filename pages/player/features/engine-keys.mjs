// The keyboard (a feature): keys go to the engine as SDL key and scan codes, resolved by BAR's
// bindings (BAR cmd_bar_hotkeys). The page keeps the camera's keys, field typing and the browser's.
// A reported action a page feature provides (togglelos) runs on the page. With BAR's panels in
// LuaUI a typing key also sends its text, as SDL does after the press.

import { KeyEdge, optionsOf } from "../../../renderer/ts/scene/dist/index.js";
import { keyCodeOf, scanCodeOf } from "./key-codes.mjs";
import { composing, isChatField, keyText, pastes, textLine } from "./key-text.mjs";
import { feature } from "./manifest.mjs";

const TYPING = new Set(["INPUT", "TEXTAREA", "SELECT"]);
const BROWSER_KEYS = new Set(["F5", "F11", "F12"]);
const BROWSER_WITH_CTRL = new Set(["KeyR"]); // reload
const BROWSER_WITH_CTRL_SHIFT = new Set(["KeyI", "KeyJ", "KeyC"]); // the developer tools

export function browserOwns(e) {
  if (BROWSER_KEYS.has(e.code)) return true;
  const ctrl = Boolean(e.ctrlKey || e.metaKey);
  if (ctrl && e.shiftKey && BROWSER_WITH_CTRL_SHIFT.has(e.code)) return true;
  return ctrl && !e.shiftKey && BROWSER_WITH_CTRL.has(e.code);
}

// BAR's chat field takes only typing keys; its others are the chat's keys in the engine.
function fieldTakes(e) {
  if (e.isComposing) return true;
  if (!TYPING.has(e.target?.tagName)) return false;
  return !isChatField(e.target) || composing(e) || keyText(e) !== null || pastes(e);
}

// `cameraKeys` lists KeyboardEvent.key in lower case.
export function forwarded(e, cameraKeys = {}) {
  if (fieldTakes(e) || scanCodeOf(e) === 0) return false;
  const key = e.key?.toLowerCase();
  if (Object.values(cameraKeys).some((keys) => keys.includes(key))) return false;
  return !browserOwns(e);
}

// `actions` are "command extra" lines.
export function pageActions(actions, provides) {
  return actions
    .map((line) => {
      const [name, ...args] = line.split(" ");
      return [name, args.join(" ")];
    })
    .filter(([name]) => provides(name));
}

function keySender(channel, ui, counts) {
  const held = new Map(); // DOM code -> codes sent, so the release matches the press
  const send = (edge, codes, e) => {
    if (channel.key(edge, codes.key, codes.scan, optionsOf(e)) === 0) counts.dropped++;
  };
  const release = (code, e) => {
    const codes = held.get(code);
    held.delete(code);
    send(KeyEdge.Release, codes, e);
    counts.releases++;
  };
  return {
    held,
    press(e) {
      const repeat = held.has(e.code);
      const codes = { key: keyCodeOf(e), scan: scanCodeOf(e) };
      held.set(e.code, codes);
      send(repeat ? KeyEdge.Repeat : KeyEdge.Press, codes, e);
      counts[repeat ? "repeats" : "presses"]++;
      const text = ui ? keyText(e) : null;
      if (text !== null && channel.uiInput([textLine(text)])) counts.texts++;
    },
    release(e) {
      if (!held.has(e.code)) return false;
      release(e.code, e);
      return true;
    },
    releaseAll() {
      for (const code of [...held.keys()]) release(code, {});
    },
  };
}

const keyCounts = () => ({
  presses: 0,
  repeats: 0,
  releases: 0,
  dropped: 0,
  texts: 0,
  pageActions: {},
  ms: 0,
});

function create({ channel, host, viewer, ui = null }) {
  const counts = keyCounts();
  const keys = keySender(channel, ui, counts);
  const releaseAll = keys.releaseAll;
  let heard = channel.lastKey()?.message ?? 0;
  const runPageActions = (actions) => {
    for (const [name, args] of pageActions(actions, host.provides)) {
      host.run(name, args, {});
      counts.pageActions[name] = (counts.pageActions[name] ?? 0) + 1;
    }
  };
  let frame = 0;
  const listen = () => {
    const report = channel.lastKey();
    if (report && report.message !== heard) {
      heard = report.message;
      runPageActions(report.actions);
    }
    frame = requestAnimationFrame(listen);
  };
  frame = requestAnimationFrame(listen);
  globalThis.addEventListener?.("blur", releaseAll);
  return {
    keyDown(e) {
      if (!forwarded(e, viewer?.cameraKeys)) return false;
      const started = performance.now();
      keys.press(e);
      counts.ms += performance.now() - started;
      return true;
    },
    keyUp: (e) => keys.release(e),
    report: () => ({ ...counts, held: keys.held.size, lastKey: channel.lastKey() }),
    stop() {
      cancelAnimationFrame(frame);
      globalThis.removeEventListener?.("blur", releaseAll);
      releaseAll();
    },
  };
}

export const engineKeys = feature({
  id: "engine-keys",
  modes: ["skirmish", "scenario"],
  devices: ["desktop"],
  needs: ["orders"],
  parts: ["input"],
  create,
});
