// The card for a past game's address: how it ended, or that another tab still plays it. Tabs ask
// each other over a BroadcastChannel.

import { clock } from "../../ui/clock.mjs";
import { element } from "../../ui/dom.mjs";

const CHANNEL = "bar-skirmish-games";
const ASK_MS = 400; // how long another tab has to answer

const ENDS = {
  won: (time) => `Victory at ${time} game time.`,
  lost: (time) => `Defeat at ${time} game time.`,
  ended: (time) => `Quit at ${time} game time.`,
};

// `record` is null for a game not kept on this device.
export function pastGameText(record, { running, date }) {
  if (!record)
    return {
      title: "This game is not on this device",
      lines: ["Games are remembered in the browser they were played in."],
      again: false,
    };
  const { title, subtitle } = record.heading;
  const about = [subtitle, `Started ${date(record.started)}`].filter(Boolean);
  if (running)
    return { title: "This game is running in another tab", lines: [title, ...about], again: false };
  return { title, lines: [...about, endLine(record)], again: true };
}

function endLine({ result, frame }) {
  if (result) return ENDS[result](clock(frame));
  return frame > 0 ? `Left at ${clock(frame)} game time.` : "Left before it began.";
}

function button(text, onClick, primary) {
  const b = element("button", {
    type: "button",
    className: primary ? "button primary" : "button",
    textContent: text,
  });
  b.addEventListener("click", onClick);
  return b;
}

export function showPastGame(root, { title, lines, again: offered }, { again, fresh }) {
  const actions = [
    ...(offered ? [button("Play again", again, true)] : []),
    button("New game", fresh, !offered),
  ];
  const card = element("section", { className: "problem-card over past-game" }, [
    element("h2", { textContent: title }),
    ...lines.map((line) => element("p", { textContent: line })),
    element("div", { className: "actions" }, actions),
  ]);
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-label", title);
  root.append(card);
  actions[0].focus();
  return card;
}

export function answerRunning(id, Channel = globalThis.BroadcastChannel) {
  if (!Channel) return () => {};
  const channel = new Channel(CHANNEL);
  channel.onmessage = ({ data }) => {
    if (data?.ask === id) channel.postMessage({ running: id });
  };
  return () => channel.close();
}

export function runsElsewhere(id, Channel = globalThis.BroadcastChannel, waitMs = ASK_MS) {
  if (!Channel) return Promise.resolve(false);
  const channel = new Channel(CHANNEL);
  return new Promise((resolve) => {
    const done = (running) => {
      clearTimeout(timer);
      channel.close();
      resolve(running);
    };
    const timer = setTimeout(() => done(false), waitMs);
    channel.onmessage = ({ data }) => {
      if (data?.running === id) done(true);
    };
    channel.postMessage({ ask: id });
  });
}
