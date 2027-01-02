/** `act` as a function that may be called many times in a turn and then acts once, before the next picture. */
export function oncePerTurn(act) {
  let asked = false;
  return () => {
    if (asked) return;
    asked = true;
    queueMicrotask(() => {
      asked = false;
      act();
    });
  };
}
