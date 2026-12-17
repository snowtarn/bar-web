// The viewer test page's own address options: what it checks and measures on top of the
// viewer's (pages/player/viewer/options.mjs).
//   check=F        at simulation frame F, check what is drawn (pixels read back), the camera
//                  round trip and the playback channel, and measure frame times
//   measure=S      seconds of frame times recorded after the check (default 20)
//   bench=N        frames drawn back to back without vsync after that (default 300)
//   benchpause=1   pause the game while they are drawn (their time depends on the machine, and
//                  the game must not end before they are done)
//   at=N,M,...     also measure and take pictures when the replay first has N, M, ... units
//   atframe=F,...  the same at simulation frame F, ..., close up on the densest battle
//   capture=F,...  at frame F, pause and put a compact copy of the block and the minimap into
//                  the result (dumps for tests without an engine)
//   captureviews=A,B  at each capture, also a dump in each of these ally teams' views ("all":
//                  the full view), labelled capture-<frame>-view<A>
//   before=N       with check=F: speed N up to ten seconds of game time before frame F
//   after=N        once measured, play on at speed N (the end and its sync check need frames)
//   stop=measured  report once measured, without waiting for the replay's end
//   ordercheck=1   with skirmish=1: right-click near the commander and measure the order's way
//                  into the engine (pages/player/viewer/skirmish-check.mjs)

import { whole, wholes } from "../../../../pages/player/viewer/options.mjs";

export function testOptions(params) {
  return {
    checkFrame: params.has("check") ? whole(params.get("check")) : null,
    measureSeconds: whole(params.get("measure") ?? "20"),
    benchFrames: whole(params.get("bench") ?? "300"),
    benchPause: params.get("benchpause") === "1",
    captureFrames: wholes(params.get("capture")),
    captureViews: views(params.get("captureviews")),
    unitCounts: wholes(params.get("at")),
    battleFrames: wholes(params.get("atframe")),
    speedBefore: params.has("before") ? whole(params.get("before")) : 0,
    speedAfter: params.has("after") ? whole(params.get("after")) : 0,
    stopWhenMeasured: params.get("stop") === "measured",
    orderCheck: params.get("ordercheck") === "1",
  };
}

// A run that measures: the page's own interface would only disturb it, so LuaUI is the stub.
export const measures = (options) => options.checkFrame !== null || options.stopWhenMeasured;

// Ally teams, "all" for the full view (-1).
function views(text) {
  return (text ?? "")
    .split(",")
    .filter((s) => s !== "")
    .map((s) => (s === "all" ? -1 : whole(s)));
}
