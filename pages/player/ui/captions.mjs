// Chat captions at the top of the picture; a tap opens the chat view at that line.
// They fade by CSS transitions on wall-clock time, not in polled game frames, which look like lag.

import { element } from "../../ui/dom.mjs";
import { CHAT_SECONDS, chatLabel, visibleChat } from "./chat-model.mjs";

const COLLAPSE_MS = 200; // interface.css: #captions .gone
const JUMP_FRAMES = 300; // time moved by more than this, or back: a seek

export function captionChanges(shown, visible) {
  const now = new Set(visible);
  const before = new Set(shown);
  return {
    enter: visible.filter((i) => !before.has(i)),
    leave: shown.filter((i) => !now.has(i)),
  };
}

// Ms of wall time: the line's last game second at the playback speed.
export function fadeMs(line, frame, { speed, seconds = CHAT_SECONDS, perSecond = 30 }) {
  const left = line.frame + seconds * perSecond - frame;
  return Math.max(100, Math.min(1000, ((left / perSecond) * 1000) / Math.max(0.01, speed)));
}

function captionOf(line, index, allyTeam) {
  return element("div", { className: "caption", dataset: { index: String(index) } }, [
    element("span", {
      role: "button",
      tabIndex: 0,
      className: "line",
      textContent: chatLabel(line, allyTeam),
      title: "Open the chat here",
      dataset: { index: String(index) },
    }),
  ]);
}

// The height closes first so the lines below slide up instead of jumping.
function leave(item) {
  item.classList.add("leaving", "gone");
  item.style.transitionDuration = "";
  setTimeout(() => item.remove(), COLLAPSE_MS);
}

export function mountCaptions(root, onTap, allyTeamOf) {
  const box = element("div", { id: "captions", className: "ui", ariaLive: "polite" });
  root.append(box);
  box.addEventListener("click", (e) => {
    const line = e.target.closest?.(".line[data-index]");
    if (line) onTap(Number(line.dataset.index));
  });
  const state = { frame: null };
  const items = () => [...box.querySelectorAll(".caption:not(.leaving)")];
  return (lines, frame, { max, speed = 1 }) => {
    const all = lines ?? [];
    const seeked = state.frame === null || frame < state.frame || frame - state.frame > JUMP_FRAMES;
    state.frame = frame;
    const visible = visibleChat(all, frame, { max }).map((l) => all.indexOf(l));
    if (seeked)
      box.replaceChildren(...visible.map((i) => captionOf(all[i], i, allyTeamOf(all[i].from))));
    const shown = items().map((e) => Number(e.dataset.index));
    const { enter, leave: gone } = captionChanges(shown, visible);
    for (const e of items()) if (gone.includes(Number(e.dataset.index))) leave(e);
    for (const i of enter) {
      const item = captionOf(all[i], i, allyTeamOf(all[i].from));
      item.classList.add("entering");
      box.append(item);
      requestAnimationFrame(() => item.classList.remove("entering"));
    }
    for (const e of items()) {
      const line = all[Number(e.dataset.index)];
      const fading = frame >= line.frame + (CHAT_SECONDS - 1) * 30;
      if (fading && !e.classList.contains("fading")) {
        e.style.transitionDuration = `${fadeMs(line, frame, { speed })}ms`;
        e.classList.add("fading");
      }
    }
  };
}
