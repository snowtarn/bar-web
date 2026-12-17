// The viewer test page's checks on the product viewer (startViewer's harness): it samples the
// playback's progress from the start, runs the checks and measurements its address asks for
// once the viewer draws, and adds what they found to the page's result.

import { scaleReport } from "../../../../pages/player/ui/render-resolution.mjs";
import { modelSummary } from "../../../../pages/player/viewer/model-assets.mjs";
import { checkOrder } from "../../../../pages/player/viewer/skirmish-check.mjs";
import { checkInterface, interfaceControls } from "./interface-check.mjs";
import { measures, testOptions } from "./options.mjs";
import { createProgressLog } from "./progress-log.mjs";
import { checkAndMeasure } from "./session.mjs";

const PROGRESS_MS = 1000;

export function viewerHarness(params) {
  const options = testOptions(params);
  let progress = null;
  let progressTimer;
  return {
    measuring: measures(options),
    stopWhenMeasured: options.stopWhenMeasured,
    start(ctx) {
      progress = createProgressLog(PROGRESS_MS);
      progressTimer = setInterval(() => {
        if (ctx.reader?.running) progress.add(ctx.reader.latestFrame(), performance.now());
      }, PROGRESS_MS / 4);
    },
    async measure({ viewer, reader, run, source }) {
      if (options.orderCheck && run.hud && run.skirmish)
        run.measured.order = await checkOrder({ viewer, hud: run.hud, skirmish: run.skirmish });
      const ui = run.ui && {
        controls: interfaceControls(run.ui),
        check: () => checkInterface(run.ui, viewer),
      };
      return checkAndMeasure(
        viewer,
        reader,
        { ...options, playback: true },
        run.measured,
        source,
        ui,
      );
    },
    // Adds the run's details to `info`; returns the problems the checks found.
    report({ run, reader, address }, info, measured) {
      clearInterval(progressTimer);
      info.progress = progress?.log;
      if (reader) info.interface = interfaceInfo(reader, address);
      info.tables = tablesInfo(run.viewer);
      info.models = modelsInfo(run.viewer);
      info.hud = run.hud && hudInfo(run.hud);
      info.details = detailsInfo(run.viewer);
      info.ui = run.ui && uiInfo(run.ui);
      info.scale = run.viewer && scaleReport(run.viewer);
      return checkProblems(measured);
    },
  };
}

function interfaceInfo(reader, address) {
  return {
    blockAddress: address,
    maxUnits: reader.maxUnits,
    capacity: reader.capacity,
    heightmap: [reader.heightmapWidth, reader.heightmapHeight],
    squareSize: reader.squareSize,
    framesPublished: reader.publishCount,
    map: reader.mapInfo(),
    water: reader.water(), // null when the block has none
  };
}

// The tables as the run ended: the teams in full, the unit definitions counted.
function tablesInfo(viewer) {
  if (!viewer) return null;
  const defs = viewer.unitDefs.filter((d) => d.present);
  return {
    teams: viewer.teams,
    unitDefs: defs.length,
    unitDefsWithModel: defs.filter((d) => d.modelKnown).length,
    unitDefExamples: defs.filter((d) => d.modelKnown).slice(0, 3),
  };
}

// What the model loader did by the end: counts, and each failure with its reason.
function modelsInfo(viewer) {
  const report = viewer?.models;
  if (!report) return null;
  const name = (def) => viewer.unitDefs[def]?.name ?? `#${def}`;
  const named = (failures) => failures.map((f) => ({ ...f, name: name(f.def) }));
  return {
    ...modelSummary(viewer),
    failed: named(report.loader.failed),
    textureFailures: named(report.loader.textureFailures),
  };
}

// The last details answer, in short (to see that one came).
function detailsInfo(viewer) {
  const d = viewer?.details();
  if (!d) return null;
  const { unitId, frame, found, humanName, buildPic, health, maxHealth, commandCount } = d;
  return { unitId, frame, found, humanName, buildPic, health, maxHealth, commandCount };
}

// The minimap's updates and the fog's changes (the minimap's cost is in the frame times).
function hudInfo(hud) {
  hud.stop();
  return {
    minimapFrames: hud.stats.minimapUpdates(),
    fogChanges: hud.stats.fogChanges(),
  };
}

// The shared interface at the end: the seeks made, the graphs' data.
function uiInfo(engineUi) {
  const stats = engineUi.live.result();
  return {
    seeks: engineUi.transport.seeks,
    graphBins: stats.unitsAlive.map((s) => s.length),
    damageBins: stats.damageTaken.map((s) => s.length),
    events: stats.events.length,
    chat: stats.chat.length,
    sound: engineUi.sound?.stats() ?? null,
  };
}

function checkProblems(measured) {
  return [
    ...(measured?.pixels?.problems ?? []),
    ...(measured?.camera?.problems ?? []),
    ...(measured?.playback?.problems ?? []),
    ...(measured?.interface?.problems ?? []),
  ];
}
