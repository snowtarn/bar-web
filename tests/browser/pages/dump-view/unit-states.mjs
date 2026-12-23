// The states drawn on a dump's units, which a dump does not hold (states=...): every unit
// paralysed, stunned or cloaked, or "mixed": by turns none, paralysed, stunned and cloaked.

const STATES = {
  none: { paralysis: 0, cloaked: false },
  paralysed: { paralysis: 0.7, cloaked: false },
  stunned: { paralysis: 1.4, cloaked: false },
  cloaked: { paralysis: 0, cloaked: true },
};
const TURNS = Object.values(STATES);

export function unitStates(name, ids) {
  if (name === null) return [];
  if (name !== "mixed" && !Object.hasOwn(STATES, name))
    throw new Error(`states: no state named ${name}`);
  return ids.map((id, i) => ({ id, ...(STATES[name] ?? TURNS[i % TURNS.length]) }));
}
