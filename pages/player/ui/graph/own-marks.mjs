// Marks on the timeline beside those of the replay's statistics, in groups that the viewer can
// switch off in the gear menu: {groups: [{id, label, icon, shape, colour}], events: [{id, group,
// frame, label, team, place}]}. Each owner has marks of its own: the page around the player, or a
// part of the interface (player/parts/). The panel (panel.mjs) draws them as its own.

/** The owner that is the page around the player. */
export const PAGE = "page";

const given = (fields) =>
  Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== null && v !== undefined));

const keyOf = (owner, id) => `${owner}:${id}`;

// As the graph's model takes an event (model.mjs markers).
function markOf({ id, frame, label, team, place }, { owner, ...group }) {
  return {
    ...given({ team, place, icon: group.icon, shape: group.shape, colour: group.colour }),
    own: true,
    owner,
    kind: `own:${keyOf(owner, group.id)}`,
    kindLabel: group.label,
    id,
    frame,
    label,
  };
}

export class OwnMarks {
  #of = new Map(); // owner -> {groups: [group with its owner], events}
  #off = new Set(); // the groups switched off, which stay so when new marks come

  /** `onChange()` after every change, `onPress(mark)` when the viewer goes to one. */
  constructor({ onChange = () => {}, onPress = () => {} } = {}) {
    this.onChange = onChange;
    this.onPress = onPress;
  }

  /** In place of the owner's before. An event of a group that is not there is left out. */
  set({ groups, events }, owner = PAGE) {
    const known = new Set(groups.map((group) => group.id));
    this.#of.set(owner, {
      groups: groups.map((group) => ({ ...group, owner })),
      events: events.filter((event) => known.has(event.group)),
    });
    this.onChange();
  }

  get groups() {
    return [...this.#of.values()].flatMap(({ groups }) => groups);
  }

  isOn({ id, owner = PAGE }) {
    return !this.#off.has(keyOf(owner, id));
  }

  toggle({ id, owner = PAGE }) {
    const key = keyOf(owner, id);
    if (!this.#off.delete(key)) this.#off.add(key);
    this.onChange();
  }

  get shown() {
    return [...this.#of.values()].flatMap(({ groups, events }) => {
      const on = new Map(groups.filter((g) => this.isOn(g)).map((g) => [g.id, g]));
      return events.filter((e) => on.has(e.group)).map((e) => markOf(e, on.get(e.group)));
    });
  }
}
