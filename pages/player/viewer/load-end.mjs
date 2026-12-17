// The end of an engine page's load (the skirmish's and the engine replay viewer's): the load
// screen goes, and the loader stops ticking (replay/loading.mjs: its status line in the console
// would otherwise go on for the whole game) and keeps the load's time for next time.
// `run.loadEnded` is the loader's loaded().
export function endLoadScreen(run) {
  run.loadScreen?.remove();
  run.loadScreen = null;
  run.removeBackdrop?.(); // the map's picture behind it (map-backdrop.mjs)
  run.removeBackdrop = null;
  run.loadEnded?.();
}

// Whether the load is over for `viewer` (the engine's interface, once it has one): a live game
// shows its map from the start, while the players place their start positions and no frame
// has run yet; a replay once its first frame has.
export const loadOver = (viewer, live) => Boolean(viewer) && (live || viewer.units.frame > 0);
