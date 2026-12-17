// The players' cursors on the watch page, opened with cursors=0: nothing of
// the track is fetched while they are off; "Cursors" in the gear menu turns
// them on, the track's index and the play head's parts arrive and cursors are
// drawn; a team's view shows only that ally team's players; off again hides
// the layer. Frame times while playing, with cursors off and on, and the
// layer's own time per display frame.
import { setTimeout as wait } from "node:timers/promises";
import type { Page } from "playwright-core";

const PLAY_MS = 8000;

// Display frame intervals (ms) while playing for `ms`, and the layer's time per frame.
async function playing(ms: number) {
  const { ctx } = globalThis.ui.ui;
  const view = ctx.cursorView;
  const tick = view.tick.bind(view);
  let tickMs = 0;
  let ticks = 0;
  view.tick = (now: number) => {
    const t0 = performance.now();
    tick(now);
    tickMs += performance.now() - t0;
    ticks++;
  };
  ctx.transport.setPlayback(1, false);
  const intervals: number[] = [];
  await new Promise<void>((done) => {
    let last = performance.now();
    const start = last;
    const frame = (now: number) => {
      intervals.push(now - last);
      last = now;
      if (now - start < ms) requestAnimationFrame(frame);
      else done();
    };
    requestAnimationFrame(frame);
  });
  ctx.transport.setPlayback(1, true);
  view.tick = tick;
  intervals.sort((a, b) => a - b);
  const at = (q: number) =>
    Number((intervals[Math.floor(q * (intervals.length - 1))] ?? 0).toFixed(1));
  const heap = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
  return {
    frames: intervals.length,
    medianMs: at(0.5),
    p95Ms: at(0.95),
    over50Ms: intervals.filter((v) => v > 50).length,
    layerMsPerFrame: ticks ? Number((tickMs / ticks).toFixed(3)) : 0,
    heapMB: heap ? Number((heap.usedJSHeapSize / 2 ** 20).toFixed(1)) : null,
  };
}

// What the page's cursor source fetched so far (the resource timing buffer may be full).
function cursorRequests(): { requests: number; bytes: number } {
  const source = globalThis.ui.ui.ctx.cursorView.source;
  return { requests: source.stats.requests, bytes: source.stats.bytes };
}

// What the layer shows now: cursors drawn, the players placed, whether the canvas shows.
function shownNow() {
  const { ctx } = globalThis.ui.ui;
  const view = ctx.cursorView;
  const f = view.timeline?.frame;
  const layer = document.querySelector("canvas.cursor-layer") as HTMLCanvasElement | null;
  return {
    count: f?.count ?? 0,
    players: f ? [...f.players.slice(0, f.count)] : [],
    pulses: f?.pulses ?? 0,
    layerShown: layer !== null && !layer.hidden,
  };
}

// The ally team of each player in the render interface's tables.
function allyTeams(): Record<number, number> {
  const { teams, players } = globalThis.ui.ui.ctx.world();
  const ally = new Map(teams.map((t: { id: number; allyTeam: number }) => [t.id, t.allyTeam]));
  return Object.fromEntries(
    players.map((p: { id: number; team: number }) => [p.id, ally.get(p.team)]),
  );
}

function clickMenu(label: string) {
  const { ctx } = globalThis.ui.ui;
  ctx.bar.ui.gear.click();
  const button = [...document.querySelectorAll("#bar-menu button")].find(
    (b) => b.textContent === label,
  ) as HTMLButtonElement | undefined;
  if (!button) throw new Error(`no menu button "${label}"`);
  button.click();
  ctx.bar.closeMenu();
}

export async function cursorChecks(
  page: Page,
  frame: number,
  shot: (name: string) => Promise<void>,
) {
  await page.evaluate(async (f) => {
    const { ctx } = globalThis.ui.ui;
    ctx.transport.setPlayback(1, true);
    await ctx.transport.seek(f);
  }, frame);
  await wait(1500);
  const off = await page.evaluate(playing, PLAY_MS);
  const requestsOff = await page.evaluate(cursorRequests);
  await page.evaluate(clickMenu, "Cursors");
  await wait(2500);
  const on = await page.evaluate(playing, PLAY_MS);
  const requestsOn = await page.evaluate(cursorRequests);
  const all = await page.evaluate(shownNow);
  await shot("cursors-all");
  await page.evaluate(() => globalThis.ui.ui.ctx.setView(0));
  await wait(1200);
  const team = await page.evaluate(shownNow);
  const allies = await page.evaluate(allyTeams);
  await shot("cursors-team");
  await page.evaluate(() => globalThis.ui.ui.ctx.setView(-1));
  await page.evaluate(clickMenu, "Cursors");
  await wait(600);
  const after = await page.evaluate(shownNow);
  return judgeCursors({ off, on, requestsOff, requestsOn, all, team, allies, after });
}

interface Fetched {
  requests: number;
  bytes: number;
}

interface Observed {
  requestsOff: Fetched;
  requestsOn: Fetched;
  all: { count: number; players: number[]; layerShown: boolean };
  team: { count: number; players: number[] };
  allies: Record<number, number>;
  after: { layerShown: boolean };
  off: unknown;
  on: unknown;
}

// Each rule with its outcome, and the measures.
export function judgeCursors(o: Observed) {
  const checks = {
    nothingFetchedWhileOff: o.requestsOff.requests === 0,
    indexAndPartsFetchedWhenOn: o.requestsOn.requests >= 2 && o.requestsOn.bytes > 0,
    cursorsDrawn: o.all.count > 0 && o.all.layerShown,
    teamViewShowsOnlyThatTeam: o.team.players.every((p) => o.allies[p] === 0),
    layerHiddenWhenOff: !o.after.layerShown,
  };
  return {
    passed: Object.values(checks).every(Boolean),
    checks,
    requestsOn: o.requestsOn,
    shown: { all: o.all.players, teamView0: o.team.players },
    framesOff: o.off,
    framesOn: o.on,
  };
}
