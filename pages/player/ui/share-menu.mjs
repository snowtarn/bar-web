// Sharing from the playback bar: the share button shares the moment shown at once. The small
// button beside it opens a menu: where the link starts (share-starts.mjs) and, where the playback
// can go back, buttons that step to the exact moment. Its times follow the playback. A link the
// browser would not copy is shown there, selected.
//   buttons:   {share, more}
//   transport: {first, perSecond, frame()}
//   steps:     the shortcuts with `seconds` (shortcuts.mjs); none on a page that cannot go back
//   onStep(seconds), onShare(frame), onOpen(open)

import { clock } from "../../ui/clock.mjs";
import { element, tagEvent, tagTracked } from "../../ui/dom.mjs";
import { leadText, shareStarts } from "./share-starts.mjs";

const stepText = (seconds) => `${seconds < 0 ? "−" : "+"}${Math.abs(seconds)} s`;

function stepButton({ seconds, does }, onStep) {
  const props = { type: "button", title: does, "aria-label": does, onclick: () => onStep(seconds) };
  return tagTracked(element("button", props, [stepText(seconds)]), "seek");
}

function stepRow(steps, onStep) {
  const inOrder = [...steps].sort((a, b) => a.seconds - b.seconds);
  const buttons = inOrder.map((step) => stepButton(step, onStep));
  return buttons.length > 0 ? [element("div", { className: "steps" }, buttons)] : [];
}

function startButton({ lead, frame }, via, onclick) {
  const button = element("button", { type: "button", className: "start", onclick }, [
    element("span", { className: "at" }, [clock(frame)]),
    element("span", { className: "lead" }, [leadText(lead)]),
  ]);
  button.dataset.lead = String(lead);
  return tagEvent(button, "share", { via });
}

function linkField() {
  const input = element("input", { type: "text", readOnly: true, "aria-label": "Link" });
  const view = element("div", { className: "blocked", hidden: true }, [
    element("p", { textContent: "Your browser blocked copying. Copy the link here." }),
    input,
  ]);
  const show = (url) => {
    input.value = url;
    view.hidden = false;
    input.focus({ preventScroll: true });
    input.select();
  };
  return { view, show };
}

export function mountShareMenu(root, buttons, { transport, steps, onStep, onShare, onOpen }) {
  const { share, more: opener } = buttons;
  const link = linkField();
  const starts = element("div", { className: "starts" });
  const title = element("h3", { id: "bar-share-title", textContent: "Link starts at" });
  const view = element(
    "div",
    { id: "bar-share", className: "ui", role: "dialog", "aria-labelledby": title.id, hidden: true },
    [link.view, title, starts, ...stepRow(steps, onStep)],
  );
  root.append(view);
  let via = "bar"; // the control that opened it
  let shown = ""; // what `starts` was made for

  const shareFrom = (lead) => {
    const start = shareStarts(transport, transport.frame()).find((s) => s.lead === lead);
    set(false);
    onShare((start ?? { frame: transport.first }).frame);
  };

  // The buttons stay while only their times change, so that a press or the focus is kept.
  const update = () => {
    if (view.hidden) return;
    const now = shareStarts(transport, transport.frame());
    const made = `${via}:${now.map((s) => s.lead)}`;
    if (made !== shown) {
      shown = made;
      starts.replaceChildren(...now.map((s) => startButton(s, via, () => shareFrom(s.lead))));
    }
    for (const [i, { frame }] of now.entries()) {
      const at = starts.children[i].firstChild;
      if (at.textContent !== clock(frame)) at.textContent = clock(frame);
    }
  };

  const set = (open, from = "bar") => {
    if (open === !view.hidden) return;
    const focused = view.contains(document.activeElement);
    via = from;
    view.hidden = !open;
    opener.classList.toggle("on", open);
    opener.setAttribute("aria-expanded", String(open));
    onOpen(open);
    link.view.hidden = true;
    update();
    if (open) starts.firstChild.focus({ preventScroll: true });
    else if (focused) opener.focus({ preventScroll: true });
  };

  const showLink = (url) => {
    set(true);
    link.show(url);
  };

  share.addEventListener("click", () => {
    set(false);
    onShare(transport.frame());
  });
  opener.setAttribute("aria-haspopup", "dialog");
  opener.setAttribute("aria-expanded", "false");
  opener.addEventListener("click", () => set(view.hidden));
  document.addEventListener("pointerdown", (e) => {
    if (!view.contains(e.target) && !opener.contains(e.target)) set(false);
  });

  return {
    view,
    set,
    showLink,
    update,
    get open() {
      return !view.hidden;
    },
  };
}
