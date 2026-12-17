// The interface's pictures: the watch page in the states a design review
// looks at (player overview, a player expanded, a unit and several
// units selected, chat, the graph and its dots, the gear's menu) at a phone in
// landscape, a phone held upright and a laptop, for looking at as a designer
// before and after a change. The states are set through the interface's own
// calls (globalThis.ui of watch.mjs), as a tap would; each starts from the same
// paused moment of the game.
import { setTimeout as wait } from "node:timers/promises";
import type { CDPSession, Page } from "playwright-core";
import { emulate, Fingers, LAPTOP, PHONE, type Screen } from "./touch.ts";

export const SHOT_SIZES: Record<string, Screen> = {
  phone: PHONE,
  small: { width: 592, height: 280, touch: true }, // an old, small phone
  portrait: { width: 390, height: 844, touch: true },
  laptop: LAPTOP,
};

export const SHOT_STATES = [
  "overview",
  "player",
  "unit",
  "units",
  "chat",
  "graph",
  "menu",
  // the gear menu's "About" entry pressed: the graph's legend and the keyboard shortcuts,
  // centred on the page
  "legend",
  // the mouse over the bar's sound button: the volume slider above it (mouse sizes only)
  "volume",
  // the advanced section, the information view, the on-screen
  // information, toasts, and the unit view's handle with the view collapsed
  "advanced",
  // the advanced section scrolled to its end (debug, usage statistics)
  "advanced-end",
  "about",
  "overlay",
  "toasts",
  "unit-hidden",
  // the player overview collapsed to its handle
  "players-hidden",
  // the gear menu's feedback entry, the empty form, and the form filled in with
  // an attachment opened
  "feedback-menu",
  "feedback",
  "feedback-filled",
  // one unit's orders, and a group's (the units given by --select, the camera on the first)
  "orders",
  "orders-group",
  // the time label over the playback bar: a finger dragging along it (touch), the mouse over it
  "scrub",
  // following the last player's camera (through its row's "Camera"), then with the fog
  // switched on (it takes the followed player's team)
  "follow",
  "follow-fog",
] as const;
type State = (typeof SHOT_STATES)[number];

// Seeks to `frame` (paused) and waits until it is drawn. The watch page lands on the
// frame. The engine viewer only goes forward (going back restarts the replay): it seeks
// only when the frame is still ahead, at the engine's top speed, and lands where the
// engine stopped after reaching it, some frames later.
async function seekPaused(page: Page, frame: number, forwardOnly: boolean): Promise<void> {
  await page.evaluate(
    async ({ frame: f, forwardOnly: forward }) => {
      const { ctx } = globalThis.ui.ui;
      ctx.transport.setPlayback(1, true);
      if (!forward || globalThis.ui.viewer.units.frame < f) await ctx.transport.seek(f);
    },
    { frame, forwardOnly },
  );
  await page.waitForFunction(
    ({ frame: f, forwardOnly: forward }) => {
      const { units } = globalThis.ui.viewer;
      if (!forward) return Math.abs(units.frame - f) < 60;
      return units.frame > f - 60 && !globalThis.ui.ui.ctx.transport.seeking;
    },
    { frame, forwardOnly },
    { timeout: 60_000 },
  );
}

// Back to the plain picture: nothing selected or expanded, no menu, the
// players' and minimap's views open, the bar shown.
async function reset(page: Page): Promise<void> {
  await page.evaluate(() => {
    const { ui, hud } = globalThis.ui;
    const { ctx } = ui;
    hud.select([]);
    if (ctx.players) ctx.players.expanded = null;
    ctx.setView?.(-1);
    ctx.followCamera?.(null);
    ctx.chat?.set?.(false);
    ctx.bar.closeMenu();
    ctx.bar.setSpoilers(false);
    ctx.settings.spoilers = false;
    const legend = document.getElementById("bar-legend");
    if (legend) legend.hidden = true;
    for (const p of ["minimap", "players", "unit"]) ctx.panels[p]?.set(true);
    ctx.about?.set(false);
    ctx.feedback?.set(false);
    ctx.advancedOpen = false;
    ctx.refillMenu();
    ctx.setOverlay?.(false);
    for (const t of [...ctx.toasts.shown]) ctx.toasts.dismiss(t.id);
    ctx.bar.poke();
  });
}

// The page's units of its first team, nearest the camera's target first.
function unitsToSelect(page: Page, count: number): Promise<number[]> {
  return page.evaluate((n) => {
    const { viewer } = globalThis.ui;
    const ids: number[] = viewer.units.ids();
    const team = viewer.units.team(ids[0]);
    return ids.filter((id) => viewer.units.team(id) === team).slice(0, n);
  }, count);
}

// Units of every ally team, `count` of them in all and alike for each: the group view's headings.
function unitsOfEachTeam(page: Page, count: number): Promise<number[]> {
  return page.evaluate((n) => {
    const { viewer } = globalThis.ui;
    const byAlly = new Map<number, number[]>();
    for (const id of viewer.units.ids() as number[]) {
      const ally = viewer.teams[viewer.units.team(id)]?.allyTeam;
      if (ally !== undefined) byAlly.set(ally, [...(byAlly.get(ally) ?? []), id]);
    }
    const each = Math.ceil(n / Math.max(1, byAlly.size));
    return [...byAlly.values()].flatMap((ids) => ids.slice(0, each));
  }, count);
}

// Selects `ids` and looks at the first from `distance` elmos.
async function selectAndLook(page: Page, ids: number[], distance: number): Promise<void> {
  await page.evaluate(
    ({ list, d }) => {
      const { viewer, hud } = globalThis.ui;
      hud.select(list);
      const at = viewer.units.position(list[0]);
      if (at) viewer.camera.target.set(at);
      Object.assign(viewer.camera, { distance: d, pitch: 0.9, yaw: 0 });
    },
    { list: ids, d: distance },
  );
}

async function enter(page: Page, state: State, select: number[] = []): Promise<void> {
  if (state === "orders" && select.length > 0) await selectAndLook(page, select.slice(0, 1), 2400);
  if (state === "orders-group" && select.length > 0) await selectAndLook(page, select, 3000);
  if (state === "player")
    await page.evaluate(() => {
      const row = document.querySelector("#players .player[data-team]") as HTMLElement | null;
      row?.click();
    });
  if (state === "unit" || state === "units") {
    const ids = state === "unit" ? await unitsToSelect(page, 1) : await unitsOfEachTeam(page, 12);
    await page.evaluate((list) => globalThis.ui.hud.select(list), ids);
  }
  if (state === "chat")
    await page.evaluate(() => {
      const { ctx } = globalThis.ui.ui;
      ctx.chat?.set?.(true);
    });
  if (state === "graph")
    await page.evaluate(() => {
      const { ctx } = globalThis.ui.ui;
      ctx.bar.setSpoilers(true);
      ctx.settings.spoilers = true;
      // the legend open, and a marker's label shown as a tap shows it
      ctx.bar.panel.showLegend();
      const marker = document.querySelector("#bar .marker") as HTMLElement | null;
      marker?.dispatchEvent(new PointerEvent("pointerenter", { pointerType: "mouse" }));
    });
  if (state === "menu") await page.evaluate(() => globalThis.ui.ui.ctx.bar.ui.gear.click());
  if (state === "legend") await openLegendFromMenu(page);
  if (state === "volume") await page.hover("#bar .sound-group button.sound");
  await enterAdvancedStates(page, state);
  await enterFeedbackStates(page, state);
  await enterCameraFogStates(page, state);
}

// The gear menu opened and its "About" entry pressed.
async function openLegendFromMenu(page: Page): Promise<void> {
  await page.evaluate(() => {
    globalThis.ui.ui.ctx.bar.ui.gear.click();
    const entries = [...document.querySelectorAll("#bar-menu button")] as HTMLElement[];
    entries.find((b) => b.textContent === "About")?.click();
  });
}

// The last row's player followed through its own controls, and then the fog switched on.
async function enterCameraFogStates(page: Page, state: State): Promise<void> {
  if (state !== "follow" && state !== "follow-fog") return;
  await page.evaluate((fog) => {
    const rows = document.querySelectorAll("#players .player[data-team]");
    (rows[rows.length - 1] as HTMLElement).click();
    (document.querySelector("#players .more .camera") as HTMLElement).click();
    if (fog) (document.querySelector("#players .head .fog") as HTMLElement).click();
  }, state === "follow-fog");
  await wait(1500); // the camera moved, the fog's grid answered
}

// The feedback entry in the menu, and the form empty and filled in.
async function enterFeedbackStates(page: Page, state: State): Promise<void> {
  if (state === "feedback-menu")
    await page.evaluate(() => {
      globalThis.ui.ui.ctx.bar.ui.gear.click();
      (document.querySelector('#bar-menu [data-action="feedback"]') as HTMLElement).scrollIntoView({
        block: "end",
      });
    });
  if (state === "feedback" || state === "feedback-filled")
    await page.evaluate(() => globalThis.ui.ui.ctx.feedback.set(true));
  if (state === "feedback-filled") {
    await page.fill("#feedback textarea", "The picture freezes for a second when I seek back.");
    await page.fill("#feedback input.contact", "me@example.org");
    await page.evaluate(() => {
      const first = document.querySelector("#feedback details.attachment") as HTMLDetailsElement;
      first.open = true;
    });
  }
}

// The states of the advanced settings, the information view, the overlay and toasts.
async function enterAdvancedStates(page: Page, state: State): Promise<void> {
  if (state === "advanced" || state === "advanced-end")
    await page.evaluate((end) => {
      const { ctx } = globalThis.ui.ui;
      ctx.bar.ui.gear.click();
      const open = document.querySelector("#bar-menu .disclosure") as HTMLElement;
      open.click();
      const last = document.querySelector("#bar-menu .advanced")?.lastElementChild;
      (end ? (last as HTMLElement) : open).scrollIntoView({ block: end ? "end" : "start" });
    }, state === "advanced-end");
  if (state === "about") await page.evaluate(() => globalThis.ui.ui.ctx.about.set(true));
  if (state === "overlay") {
    await page.evaluate(() => {
      const { ctx } = globalThis.ui.ui;
      ctx.setOverlay(true);
      ctx.transport.setPlayback(1, false); // frames to measure
    });
    await wait(2000);
    await page.evaluate(() => globalThis.ui.ui.ctx.transport.setPlayback(1, true));
  }
  if (state === "toasts")
    await page.evaluate(() => {
      const { toasts } = globalThis.ui.ui.ctx;
      toasts.show({
        kind: "error",
        text: "The map's colours did not load (HTTP 404); reload the page to try again.",
      });
      toasts.show({
        kind: "warning",
        text: "This browser has WebGPU but offers it no graphics adapter on this device. Drawing with WebGL2 instead. Another can be chosen in the gear menu, under Advanced.",
      });
      toasts.show({ text: "Link to this moment copied" });
    });
  if (state === "players-hidden")
    await page.evaluate(() => globalThis.ui.ui.ctx.panels.players.set(false));
  if (state === "unit-hidden") {
    const ids = await unitsToSelect(page, 1);
    await page.evaluate((list) => {
      globalThis.ui.hud.select(list);
      globalThis.ui.ui.ctx.panels.unit.set(false);
    }, ids);
  }
}

// A finger dragging along the bar's line to 60% (a mouse hovering there), and the label's
// text and its frame as a seek there would land. `release` ends the drag.
async function pointAtBar(page: Page, cdp: CDPSession, touch: boolean) {
  const box = await page.locator("#bar .track").boundingBox();
  if (!box) throw new Error("no track");
  const y = box.y + box.height / 2;
  const [from, to]: [number, number][] = [
    [box.x + box.width * 0.2, y],
    [box.x + box.width * 0.6, y],
  ];
  const fingers = new Fingers(cdp);
  if (touch) await fingers.hold(from, to);
  else await page.mouse.move(...to, { steps: 5 });
  await wait(300);
  const label = await page.evaluate(() => {
    const el = document.querySelector("#bar .scrub") as HTMLElement;
    return { text: el.textContent, hidden: el.hidden };
  });
  return { label, release: () => (touch ? fingers.lift() : page.mouse.move(0, 0)) };
}

// The chat state is taken at a moment with chat on screen: just after a line.
function chatFrame(page: Page): Promise<number | null> {
  return page.evaluate(() => {
    const chat = globalThis.ui.ui.ctx.stats?.chat ?? [];
    const line = chat.find((l: { frame: number }) => l.frame > 300) ?? chat[0];
    return line ? line.frame + 45 : null;
  });
}

export async function interfaceShots(
  page: Page,
  cdp: CDPSession,
  shot: (name: string) => Promise<void>,
  {
    frame,
    scale,
    sizes,
    states,
    select = [],
    forwardOnly = false,
  }: {
    frame: number;
    scale?: number;
    sizes?: Set<string>;
    states?: Set<string>;
    select?: number[];
    forwardOnly?: boolean; // the engine viewer: seeks go forward only
  },
): Promise<Record<string, unknown>> {
  const done: string[] = [];
  const scrubLabels: Record<string, unknown> = {};
  const chatAt = await chatFrame(page);
  for (const [size, screen] of Object.entries(SHOT_SIZES)) {
    if (sizes && !sizes.has(size)) continue;
    await emulate(page, cdp, { ...screen, scale: screen.touch ? scale : 1 });
    await wait(600);
    for (const state of SHOT_STATES) {
      if (screen.touch && state === "volume") continue;
      if (states && !states.has(state)) continue;
      await seekPaused(page, state === "chat" && chatAt !== null ? chatAt : frame, forwardOnly);
      await reset(page);
      await enter(page, state, select);
      await wait(state.startsWith("orders") ? 2500 : 900); // the details answers
      const bar = state === "scrub" ? await pointAtBar(page, cdp, screen.touch) : null;
      await shot(`${size}-${state}`);
      if (bar) {
        scrubLabels[size] = bar.label;
        await bar.release();
      }
      done.push(`${size}-${state}`);
    }
  }
  return { frame, chatAt, shots: done, scrubLabels };
}
