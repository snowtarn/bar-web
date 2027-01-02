// Marks on the timeline beside those of the replay's statistics, in groups that the viewer can
// switch off in the gear menu: {groups: [{id, label, icon, colour}], events: [{id, group, frame,
// label, team, place}]}. The panel (panel.mjs) draws them as its own.

const given = (fields) =>
  Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== null && v !== undefined));

// As the graph's model takes an event (model.mjs markers).
function markOf({ id, frame, label, team, place }, group) {
  return {
    ...given({ team, place, icon: group.icon, colour: group.colour }),
    own: true,
    kind: `own:${group.id}`,
    kindLabel: group.label,
    id,
    frame,
    label,
  };
}

export class OwnMarks {
  #groups = new Map();
  #events = [];
  #off = new Set(); // the groups switched off, which stay so when new marks come

  /** `onChange()` after every change, `onPress(mark)` when the viewer goes to one. */
  constructor({ onChange = () => {}, onPress = () => {} } = {}) {
    this.onChange = onChange;
    this.onPress = onPress;
  }

  /** In place of those before. An event of a group that is not there is left out. */
  set({ groups, events }) {
    this.#groups = new Map(groups.map((group) => [group.id, group]));
    this.#events = events.filter((event) => this.#groups.has(event.group));
    this.onChange();
  }

  get groups() {
    return [...this.#groups.values()];
  }

  isOn(id) {
    return !this.#off.has(id);
  }

  toggle(id) {
    if (!this.#off.delete(id)) this.#off.add(id);
    this.onChange();
  }

  get shown() {
    return this.#events
      .filter((event) => this.isOn(event.group))
      .map((event) => markOf(event, this.#groups.get(event.group)));
  }
}
