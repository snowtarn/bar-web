// The players' cursors in the interface: the menu toggles, the layer drawn each display frame and
// refreshed with the panels. Off, nothing is fetched, made or drawn.

import { remember } from "../../shared/settings-store.mjs";
import { tagEvent } from "../../ui/dom.mjs";
import { cssColour } from "../ui/colour.mjs";
import { isOn } from "../ui/settings.mjs";
import { CursorLayer } from "./layer.mjs";
import { shownPlayers } from "./look.mjs";

export function cursorSettings(params) {
  return { on: isOn("cursors", params), names: isOn("cursornames", params) };
}

export class CursorView {
  constructor(ctx, under, settings) {
    this.ctx = ctx;
    this.under = under;
    this.on = settings.on;
    this.names = settings.names;
    this.source = null;
    this.timeline = null;
    this.layer = null;
    this.absent = false; // the replay turned out to have no cursors
    this.onAbsent = () => {}; // rebuilds the menu
    this.shown = new Uint8Array(256);
  }

  setSource(source) {
    this.source = source;
    this.update();
  }

  get available() {
    return this.source !== null && this.ctx.viewer !== undefined;
  }

  setOn(on) {
    this.on = on;
    remember("cursors", on ? "1" : "0");
    if (!on) this.layer?.hide();
    this.update();
  }

  setNames(on) {
    this.names = on;
    remember("cursornames", on ? "1" : "0");
    this.update();
  }

  update() {
    if (!this.on || !this.available) return;
    if (!this.layer) {
      this.layer = new CursorLayer(this.under, this.ctx.viewer);
      this.resize(this.ctx.layout);
    }
    if (!this.timeline) {
      this.source.timeline().then((t) => this.setTimeline(t));
      return;
    }
    this.source.want(this.ctx.transport.frame());
    this.updatePlayers();
    this.layer.setMinimap(this.minimapPlace());
  }

  setTimeline(timeline) {
    if (this.timeline || this.absent) return;
    this.timeline = timeline;
    if (timeline) return;
    this.absent = true;
    this.layer?.hide();
    this.onAbsent();
  }

  updatePlayers() {
    const { players, teams } = this.ctx.world();
    if (!players || !teams) return;
    shownPlayers(players, teams, this.ctx.wantedView ?? -1, this.shown);
    const colours = new Map(teams.map((t) => [t.id, cssColour(t.colour)]));
    for (const p of players) {
      const colour = colours.get(p.team);
      if (this.shown[p.id] && colour) this.layer.setPlayer(p.id, p.name, colour, this.names);
    }
  }

  minimapPlace() {
    const minimap = this.ctx.hud?.minimap;
    if (!minimap?.visible) return null;
    return { rect: minimap.rect, map: this.ctx.viewer.mapSize() };
  }

  resize(layout) {
    this.layer?.resize(layout === "phone");
  }

  tick(now) {
    if (!this.on || !this.layer || !this.timeline) return;
    this.layer.draw(this.timeline.at(this.ctx.viewer.drawnFrame(now), this.shown));
  }
}

export function cursorChoices(view, choice) {
  if (!view?.available) return [];
  if (view.absent) {
    const none = choice("Cursors", "This replay has no players' cursors", () => {});
    none.disabled = true;
    return [tagEvent(none, "setting", { item: "cursors", value: "off" })];
  }
  const cursors = choice("Cursors", "Where each player's mouse is, and their clicks", () => {
    view.setOn(!view.on);
    mark();
  });
  const names = choice("Cursor names", "Each cursor with its player's name", () => {
    view.setNames(!view.names);
    mark();
  });
  const mark = () => {
    cursors.classList.toggle("on", view.on);
    names.classList.toggle("on", view.names);
    names.disabled = !view.on;
  };
  mark();
  tagEvent(cursors, "setting", { item: "cursors", read: "on" });
  tagEvent(names, "setting", { item: "cursor_names", read: "on" });
  return [cursors, names];
}
