// The attributes that make a replay link a usage event (usage/actions.mjs).
// `via` is where it was opened from: "card", "play" or "link".
export function openedAs(id, via) {
  return { event: "replay_open", eventReplay: id, eventVia: via };
}
