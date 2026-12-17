// The room's top bar and its foot with Ready and Start. Each button only asks: the lobby answers
// through the room's next update.

import { element } from "../../ui/dom.mjs";
import { shareLink } from "../../ui/share.mjs";
import { mine, shareText, startAdvice } from "./room-model.mjs";

function button(text, onclick, { className = "", disabled = false, title = "" } = {}) {
  const e = element("button", { type: "button", textContent: text, className, disabled, title });
  e.onclick = onclick;
  return e;
}

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

// "8 players · 1 watcher · locked", from the members.
export function summaryText(room) {
  const players = room.members.filter((m) => m.kind === "player" || m.kind === "ai").length;
  const spectators = room.members.filter((m) => m.kind === "spectator").length;
  const parts = [plural(players, "player"), plural(spectators, "watcher")];
  if (room.locked || room.settings?.locked === "locked") parts.push("locked");
  return parts.join(" · ");
}

function heading(room, title) {
  return element("div", { className: "room-title" }, [
    element("h2", { textContent: title }),
    element("p", { className: "room-sub", textContent: `${room.map} · ${summaryText(room)}` }),
  ]);
}

export function shareButton(room, className) {
  const share = button("Share", null, { className, title: "Share the room's link" });
  share.onclick = async () => {
    const what = await shareLink({ url: room.link, title: room.title });
    share.textContent =
      what === "copied" ? "Link copied" : what === "failed" ? "Copy failed" : "Share";
  };
  return share;
}

function barButtons(room, act) {
  const leave = button("Leave", act.leave, { className: "leave" });
  return room.link ? [shareButton(room, "quiet share"), leave] : [leave];
}

export function renderBar(container, room, { title, act }) {
  const share = room.link ? null : shareText(room);
  container.replaceChildren(
    heading(room, title),
    element("div", { className: "room-actions" }, barButtons(room, act)),
    ...(share ? [element("p", { className: "room-share", textContent: share })] : []),
  );
}

// Ready is the primary button until we are ready, then Start is. In our own room Start is at once.
export function renderStart(container, room, { progress, act }) {
  const advice = startAdvice(room, progress);
  const me = mine(room);
  const ready =
    room.owner || room.running || me?.kind !== "player"
      ? []
      : [
          button(me.ready ? "Not ready" : "Ready", () => act.ready(!me.ready), {
            className: me.ready ? "quiet" : "",
          }),
        ];
  const primary = advice.enabled && (room.owner || (me?.ready ?? false));
  const start = button(advice.label, advice.watch ? act.watch : act.start, {
    className: primary ? "start" : "quiet start",
    disabled: !advice.enabled,
    title: advice.reason,
  });
  container.replaceChildren(
    element("p", {
      className: `start-note ${advice.enabled ? "" : "blocked"}`,
      textContent: advice.reason,
    }),
    element("div", { className: "start-actions" }, [...ready, start]),
  );
}
