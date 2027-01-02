// What a recording says of its units beside their records, told to the viewer as the page of the
// engine viewer tells it (features/unit-states.mjs): how far each is paralysed.

/** Tells the viewer, each time it is called, what is new: a change, or all after a jump in time,
 * at which the viewer forgets it. */
export function unitReporter(player, viewer) {
  let told = null;
  let restarts;
  return () => {
    const states = player.unitStates();
    const now = viewer.epoch.restarts;
    if (states === told && now === restarts) return;
    viewer.setUnitStates(states);
    told = states;
    restarts = now;
  };
}
