// Debug mode's entry point (docs/interface-guide.md, address parameters in session.mjs).
// Small on purpose: mode.mjs and the rest load only once debugging is known to be on.

import { watchErrors } from "../../usage/errors.mjs";
import { loadPart } from "../ui/load-part.mjs";
import { showPageProblem } from "../ui/page-problem.mjs";
import { setActiveDebug } from "./active.mjs";
import { requested, serverConfig, sessionId, stamped } from "./session.mjs";

const EARLY_ENTRIES = 30; // kept until it is known whether debugging is on

export function browserEnv() {
  return {
    window,
    document,
    navigator,
    screen,
    location,
    console,
    performance,
    crypto,
    net: globalThis,
    setInterval: (...a) => setInterval(...a),
    requestAnimationFrame: (f) => requestAnimationFrame(f),
  };
}

class DebugHandle {
  constructor(env, params, page) {
    this.env = env;
    this.params = params;
    this.page = page;
    this.session = sessionId(env.crypto);
    this.mode = null;
    this.early = [];
    this.player = null;
    this.viewer = null; // [viewer, info]
    this.stopEarly = watchErrors(env.window, (entry) => {
      if (this.early.length < EARLY_ENTRIES) this.early.push(stamped(env, entry));
    });
  }

  get mark() {
    return this.mode?.mark ?? null;
  }

  get enabled() {
    return this.mode !== null;
  }

  tail() {
    return this.mode?.tail.text() ?? "";
  }

  attachPlayer(player) {
    this.player = player;
    this.mode?.attachPlayer(player);
  }

  note(entry) {
    this.mode?.log(entry);
  }

  // A page restored from the back-forward cache runs no scripts again but is a new load
  // to the person: it gets a new session.
  async renew() {
    this.session = sessionId(this.env.crypto);
    if (!this.mode) return;
    this.mode.stop();
    this.mode = null;
    await this.turnOn(this.params, this.page, null);
  }

  attachViewer(viewer, info) {
    this.viewer = [viewer, info];
    this.mode?.attachViewer(viewer, info);
  }

  turnOff() {
    this.stopEarly();
    this.early = [];
  }

  async turnOn(params, page, config) {
    const loaded = await loadPart(() => import("./mode.mjs")).catch((p) => void showPageProblem(p));
    if (!loaded) return;
    const { DebugMode } = loaded;
    this.stopEarly();
    const mode = new DebugMode({ params, page, env: this.env, session: this.session });
    if (!mode.start(config, this.early.splice(0))) return;
    this.mode = mode;
    if (this.player) mode.attachPlayer(this.player);
    if (this.viewer) mode.attachViewer(...this.viewer);
  }
}

// Debugging may start a moment later, once the server's config has come.
export function startDebug(params, page, env = browserEnv()) {
  const debug = new DebugHandle(env, params, page);
  setActiveDebug(debug);
  env.window.addEventListener("pageshow", (event) => event.persisted && debug.renew());
  const asked = requested(params);
  if (asked === "off") debug.turnOff();
  else if (asked === "on") debug.turnOn(params, page, null);
  else
    serverConfig(env.location.origin, env.net).then((config) =>
      config ? debug.turnOn(params, page, config) : debug.turnOff(),
    );
  return debug;
}
