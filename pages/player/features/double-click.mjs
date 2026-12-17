// A double click on a unit selects the player's units of its kind, on screen or with Ctrl on the map
// (engine CMouseHandler::MouseRelease, CSelectedUnitsHandler::HandleSingleUnitClickSelection).

import { inputSettings } from "./input-settings.mjs";

export function isDoubleClick(last, unit, ms) {
  return (
    last !== null && unit >= 0 && unit === last.unit && ms - last.ms <= inputSettings.doubleClickMs
  );
}

// Shift or Ctrl adds to `before`.
export function kindSelection(before, unit, candidates, kindOf, { shiftKey, ctrlKey } = {}) {
  const kind = kindOf(unit);
  const same = candidates.filter((id) => kindOf(id) === kind);
  return shiftKey || ctrlKey ? [...new Set([...before, ...same])] : same;
}
