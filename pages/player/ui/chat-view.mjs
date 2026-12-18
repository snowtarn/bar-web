// The chat view: a scrolling list that follows playback until the user scrolls it, then a "now"
// handle brings it back. A tap on a line asks the page to seek there. A live game's view also
// has a typing line.

import { clock } from "../../ui/clock.mjs";
import { element, tagEvent } from "../../ui/dom.mjs";
import { icon } from "../../ui/icons.mjs";
import { atEnd, audienceLabel, chatList, chatSenders, nowIndex, typedText } from "./chat-model.mjs";

const AUDIENCE_CHOICES = [
  ["", "everyone"],
  ["all", "to all"],
  ["allies", "to their team"],
  ["spectators", "to spectators"],
];

function option(value, text) {
  return element("option", { value, textContent: text });
}

function lineItem(line, colour, allyTeam) {
  return element("li", { dataset: { index: String(line.index) }, tabIndex: -1 }, [
    element("time", { textContent: clock(line.frame) }),
    element("span", { className: "who", textContent: line.from, style: `color: ${colour}` }),
    element("span", { className: "to", textContent: audienceLabel(line, allyTeam) }),
    element("span", { className: "text", textContent: line.text }),
  ]);
}

// Keys typed into the search must not pan the camera.
function keepInputInside(view) {
  view.addEventListener("wheel", (e) => e.stopPropagation(), { passive: true });
  view.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") e.stopPropagation();
  });
}

function typingLine(send, hint) {
  const input = element("input", {
    type: "text",
    maxLength: 200,
    placeholder: hint,
    ariaLabel: hint,
    enterKeyHint: "send",
  });
  const button = element("button", { type: "submit", textContent: "Send" });
  const form = element("form", { className: "say" }, [input, button]);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const text = typedText(input.value);
    if (text === null) return;
    send(text);
    input.value = "";
  });
  return form;
}

function nowHandle() {
  return tagEvent(
    element("button", { type: "button", className: "jump-now", hidden: true }, [
      "Now ",
      icon("down", 12),
    ]),
    "chat",
    { action: "now" },
  );
}

function buildView(root, onClose, say) {
  const sender = tagEvent(
    element("select", { title: "Only this player's lines" }, [option("", "all")]),
    "chat",
    { action: "sender" },
  );
  const audience = tagEvent(
    element(
      "select",
      { title: "Only lines to this audience" },
      AUDIENCE_CHOICES.map(([v, t]) => option(v, t)),
    ),
    "chat",
    { action: "audience" },
  );
  const search = tagEvent(
    element("input", { type: "search", placeholder: "Search", title: "Search" }),
    "chat",
    { action: "search", read: "length", as: "length" },
  );
  const close = tagEvent(
    element("button", { type: "button", className: "handle", title: "Close chat" }, [
      icon("close", 14),
    ]),
    "panel",
    { item: "chat", open: false },
  );
  close.addEventListener("click", onClose);
  const list = element("ol", { className: "lines", tabIndex: 0, ariaLabel: "Chat" });
  const now = say.send ? null : nowHandle();
  const empty = element("div", { className: "empty", textContent: "No chat yet" });
  const head = element("div", { className: "head" }, [
    element("span", { className: "title", textContent: "Chat" }),
    sender,
    audience,
    search,
    close,
  ]);
  const typing = say.send ? typingLine(say.send, say.hint) : null;
  const view = element(
    "div",
    { id: "chat", className: "ui view", dataset: { panelBody: "chat" } },
    [head, list, empty, ...(now ? [now] : []), ...(typing ? [typing] : [])],
  );
  keepInputInside(view);
  root.append(view);
  return { view, sender, audience, search, list, now, empty, typing };
}

export function mountChatView(root, source) {
  const ui = buildView(root, source.onClose, { send: source.send, hint: source.sendHint });
  const state = { key: "", follow: true, sendersFor: null, shown: [] };
  const filters = () => ({
    spoilers: source.spoilers(),
    from: ui.sender.value || null,
    to: ui.audience.value || null,
    query: ui.search.value,
  });
  const scrollToNow = () => {
    const at = nowIndex(state.shown, source.frame());
    const li = ui.list.children[at];
    if (li) li.scrollIntoView({ block: "nearest" });
    else ui.list.scrollTop = 0;
  };
  // In a live game scrolling to the end follows again: the typing line takes the handle's corner.
  // A live game's view has no handle.
  const following = (on) => {
    state.follow = on;
    if (ui.now) ui.now.hidden = on;
  };
  const stopFollowing = () => following(false);
  for (const kind of ["wheel", "touchmove", "keydown"])
    ui.list.addEventListener(kind, stopFollowing, { passive: true });
  if (ui.now)
    ui.now.addEventListener("click", () => {
      following(true);
      scrollToNow();
    });
  else
    ui.list.addEventListener("scroll", () => {
      if (atEnd(ui.list)) following(true);
    });
  ui.list.addEventListener("click", (e) => {
    const li = e.target.closest?.("li[data-index]");
    if (li) source.onLine(source.lines()[Number(li.dataset.index)]);
  });
  for (const input of [ui.sender, ui.audience, ui.search])
    input.addEventListener("input", () => update(true));

  const fillSenders = (lines) => {
    if (state.sendersFor === lines) return;
    state.sendersFor = lines;
    const chosen = ui.sender.value;
    ui.sender.replaceChildren(option("", "all"), ...chatSenders(lines).map((n) => option(n, n)));
    ui.sender.value = chosen;
  };

  // A sender's team can become known late: the players' table is read after the chat.
  const rebuild = (lines, frame) => {
    state.shown = chatList(lines, frame, filters());
    const key = state.shown.map((l) => `${l.index}:${source.allyTeamOf(l.from)}`).join(",");
    if (key === state.key) return;
    state.key = key;
    ui.list.replaceChildren(
      ...state.shown.map((l) => lineItem(l, source.colourOf(l.from), source.allyTeamOf(l.from))),
    );
    ui.empty.hidden = state.shown.length > 0;
  };

  const mark = (frame) => {
    const at = nowIndex(state.shown, frame);
    state.shown.forEach((l, i) => {
      const li = ui.list.children[i];
      li.classList.toggle("now", i === at);
      li.classList.toggle("future", l.frame > frame);
      li.classList.toggle("chosen", source.chosen(l.index));
    });
  };

  const update = (force = false) => {
    if (ui.view.hidden && !force) return;
    const lines = source.lines();
    const frame = source.frame();
    fillSenders(lines);
    rebuild(lines, frame);
    mark(frame);
    if (state.follow) scrollToNow();
  };

  return {
    view: ui.view,
    update,
    showLine(index) {
      update(true);
      const at = state.shown.findIndex((l) => l.index === index);
      const li = ui.list.children[at];
      if (!li) return;
      stopFollowing();
      li.scrollIntoView({ block: "center" });
      li.classList.add("flash");
      setTimeout(() => li.classList.remove("flash"), 1200);
    },
    startTyping() {
      ui.typing?.querySelector("input").focus();
      return ui.typing !== null;
    },
    follow() {
      following(true);
    },
  };
}
