// Debug mode once it is on: hooks the page and sends entries in batches to its own origin.

import { watchErrors } from "../../usage/errors.mjs";
import { Batcher, serialise } from "./batcher.mjs";
import { describeDevice, describeRenderer } from "./device.mjs";
import {
  watchConsole,
  watchContext,
  watchLifecycle,
  watchLongTasks,
  watchStatus,
} from "./hooks.mjs";
import { createMark } from "./mark.mjs";
import { PlaybackMonitor } from "./monitor.mjs";
import { createSender, ENDPOINT, OriginError } from "./sender.mjs";
import { stamped, verbose } from "./session.mjs";
import { Tail } from "./tail.mjs";

export class DebugMode {
  // env: index.mjs browserEnv
  constructor({ params, page, env, session }) {
    this.params = params;
    this.page = page;
    this.env = env;
    this.session = session;
    this.markView = createMark(env.document, session);
    this.on = false;
    this.batcher = null;
    this.monitor = null;
    this.player = null;
    this.viewer = null;
    this.stops = [];
    this.tail = new Tail(); // what the feedback form may attach
  }

  get mark() {
    return this.on ? this.markView.element : null;
  }

  log(entry) {
    if (this.on) this.record(stamped(this.env, entry));
  }

  record(entry) {
    this.batcher.add(entry);
    this.tail.push(serialise(entry));
  }

  // False, and nothing sent, if the endpoint is not on the page's own origin.
  start(config, early) {
    const sender = this.senderFor(config);
    if (!sender) return false;
    this.batcher = new Batcher(sender);
    this.batcher.onStop = (status) => this.markView.refused(status);
    this.on = true;
    this.markView.on();
    for (const entry of early) this.record(entry);
    this.hook();
    this.log(describeDevice(this.env));
    return true;
  }

  senderFor(config) {
    const { env } = this;
    try {
      return createSender({
        origin: env.location.origin,
        endpoint: config?.endpoint ?? ENDPOINT,
        session: this.session,
        net: env.net,
      });
    } catch (error) {
      if (error instanceof OriginError) return null;
      throw error;
    }
  }

  hook() {
    const { env, page } = this;
    const log = (entry) => this.log(entry);
    this.stops.push(
      watchErrors(env.window, log),
      watchConsole(env.console, log, { verbose: verbose(this.params) }),
      watchLongTasks(log),
      watchLifecycle(env.window, env.document, log),
      watchContext(page.canvas, log),
      this.flushWhenLeaving(),
    );
    if (page.status) this.stops.push(watchStatus(page.status, log));
    this.monitor = new PlaybackMonitor(log, env);
    this.monitor.attach({ player: this.player, viewer: this.viewer });
    this.monitor.start();
    this.stops.push(() => this.monitor.stop());
  }

  // On hidden too: a phone switching apps may never send pagehide.
  flushWhenLeaving() {
    const { window, document } = this.env;
    const flush = () => this.batcher.flushNow();
    const onHidden = () => document.hidden && flush();
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onHidden);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onHidden);
    };
  }

  stopAll() {
    for (const stop of this.stops.splice(0)) stop();
  }

  stop() {
    if (!this.on) return;
    this.log({ kind: "debug-off" });
    this.batcher.flushNow();
    this.stopAll();
    this.on = false;
  }

  attachPlayer(player) {
    this.player = player;
    this.monitor?.attach({ player });
    player.onWorkerLog = (log) => this.log({ kind: "worker", ...log });
    player.connection?.listen((status, previous) => {
      if (status && status.state !== previous?.state) this.log({ kind: "buffer", ...status });
    });
  }

  attachViewer(viewer, info) {
    this.viewer = viewer;
    this.monitor?.attach({ viewer });
    this.log(describeRenderer(viewer, info));
    const previous = viewer.onLost;
    viewer.onLost = (lost) => {
      this.log({ kind: "device-lost", ...lost });
      previous?.(lost);
    };
  }
}
