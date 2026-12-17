// The toggle rule in the page: for each control, act
// on it, act again, and the state from before is back. Clicks go through the
// controls themselves (the DOM's click, as a tap or a mouse would); states are
// read from the interface (globalThis.ui of watch.mjs). Escape: a selection
// made, Escape, the state from before.
import type { Page } from "playwright-core";

type Result = Record<string, unknown>;

// Runs in the page: each control's [before, after one action, after two].
async function inPage(): Promise<Result> {
  const { ui, viewer, hud } = globalThis.ui;
  const { ctx } = ui;
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const settle = async () => {
    await wait(400);
    await ctx.bar.queue.idle();
    await wait(300);
  };
  const click = (selector: string) => {
    const e = document.querySelector(selector) as HTMLElement | null;
    if (!e) throw new Error(`no ${selector}`);
    e.click();
  };
  const twice = async (act: () => void, read: () => unknown) => {
    const before = read();
    act();
    await settle();
    const once = read();
    act();
    await settle();
    return { before, once, back: read() };
  };
  const out: Result = {};
  // the view asked for (the renderer shows it once the source has answered)
  const view = () => ctx.wantedView;
  ctx.transport.setPlayback(1, true);
  await settle();
  out.allyHeader = await twice(() => click("#players .ally-head"), view);
  out.fogInHeader = await twice(() => click("#players .fog"), view);
  ctx.bar.ui.gear.click();
  out.fogInMenu = await twice(() => ctx.fogButton.click(), view);
  out.frameRate = await twice(
    () => ctx.frameRateButton.click(),
    () => ctx.overlay.shown,
  );
  out.speed = await twice(
    () =>
      (ctx.speedButtons.find((b: HTMLElement) => b.dataset.speed === "4") as HTMLElement).click(),
    () => ctx.wantedSpeed ?? ctx.transport.speed(),
  );
  out.spoilers = await twice(
    () => ctx.spoilersButton.click(),
    () => ctx.settings.spoilers,
  );
  ctx.bar.closeMenu();
  out.gear = await twice(
    () => ctx.bar.ui.gear.click(),
    () => !ctx.bar.ui.menu.hidden,
  );
  out.expandRow = await twice(
    () => click("#players .player"),
    () => ctx.players.expanded,
  );
  // the row of a player whose camera the replay has, if any
  const cameraTeam = ctx.cameras?.players[0]?.team;
  const row =
    cameraTeam === undefined ? "#players .player" : `#players .player[data-team="${cameraTeam}"]`;
  click(row);
  await settle();
  out.theirView = await twice(() => click("#players .more .their-view"), view);
  const camera = document.querySelector("#players .more .camera") as HTMLButtonElement;
  out.camera = camera.disabled
    ? "no camera of this player"
    : await twice(
        () => camera.click(),
        () => ctx.followed,
      );
  click(row);
  for (const name of ["minimap", "players"])
    out[`handle ${name}`] = await twice(
      () => ctx.panels[name].handle.click(),
      () => ctx.panels[name].open,
    );
  out.chatButton = await twice(
    () => ctx.bar.ui.chat.click(),
    () => ctx.chat.open,
  );
  ctx.settings.spoilers = true;
  ctx.transport.setPlayback(1, true); // the speed buttons played on
  ctx.chat.set(true);
  await settle();
  out.chatLine = await twice(
    () => click("#chat li[data-index]"),
    () => Math.round(ctx.transport.frame() / 30),
  );
  ctx.chat.set(false);
  ctx.settings.spoilers = false;
  // a marker: seek to just before its event (and the camera to its unit), again: back
  ctx.bar.poke();
  await settle();
  const marker = document.querySelector('#bar .marker[data-count=""]') as HTMLElement | null;
  const cam = () => Math.round(viewer.camera.target[0]);
  const camBefore = cam();
  out.marker = marker
    ? await twice(
        () => marker.click(),
        () => Math.round(ctx.transport.frame() / 30),
      )
    : "no marker";
  out.markerMovedCamera = { before: camBefore, after: cam() };
  ctx.bar.ui.gear.click();
  const metal = ctx.metricButtons.find((b: HTMLElement) => b.dataset.metric === "metal");
  out.graphChoice = metal
    ? await twice(
        () => metal.click(),
        () => ctx.bar.metric,
      )
    : "no metal series";
  ctx.bar.closeMenu();
  const id = viewer.units.ids()[0];
  hud.select([]);
  out.unitTap = await twice(
    () => ctx.select([id]),
    () => viewer.selection.join(","),
  );
  // Escape: a team's view, then Escape gives back everything
  const beforeEscape = view();
  click("#players .ally-head");
  await settle();
  const chosen = view();
  dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
  await settle();
  out.escapeView = { before: beforeEscape, once: chosen, back: view() };
  return out;
}

// A control passes when one action changed the state and a second gave back the first.
export function judgeToggles(results: Result): Record<string, boolean | string> {
  const verdicts: Record<string, boolean | string> = {};
  for (const [name, r] of Object.entries(results)) {
    if (name === "markerMovedCamera") continue; // read by itself
    if (typeof r === "string") verdicts[name] = r;
    else {
      const { before, once, back } = r as { before: unknown; once: unknown; back: unknown };
      verdicts[name] =
        JSON.stringify(before) !== JSON.stringify(once) &&
        JSON.stringify(before) === JSON.stringify(back);
    }
  }
  return verdicts;
}

export async function toggleChecks(page: Page): Promise<Result> {
  const results = await page.evaluate(inPage);
  return { results, verdicts: judgeToggles(results) };
}
