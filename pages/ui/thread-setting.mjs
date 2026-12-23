// The settings button of the pages that lead to an engine: a panel with the engine's thread
// count, the stored game files and the usage statistics' switch. The thread choice applies from the next engine page.

import { rememberWorkerChoice, workerChoice, workerChoices } from "../shared/thread-setting.mjs";
import { usageHandle } from "../usage/index.mjs";
import { element } from "./dom.mjs";
import { mountStoredFiles } from "./stored-files.mjs";
import { mountUsageSwitch } from "./usage-switch.mjs";

const labelOf = (choice) => (choice === "auto" ? "Automatic" : `${choice} threads`);

export function threadNote(choice) {
  return choice === "auto"
    ? "The engine picks from this computer's cores. Applies from the next game or replay you open."
    : `The engine uses ${choice} thread${choice === "1" ? "" : "s"}. Applies from the next game or replay you open.`;
}

function choiceSelect(cores, current) {
  const select = element(
    "select",
    { id: "thread-choice" },
    workerChoices(cores).map((c) => element("option", { value: c, textContent: labelOf(c) })),
  );
  select.value = current;
  return select;
}

export function closesPanel(event, wrapper) {
  if (event.type === "keydown") return event.key === "Escape";
  return event.type === "pointerdown" && !wrapper.contains(event.target);
}

// Which edge of the button the panel lines up with, so that it stays on the screen. "both":
// neither fits and the CSS spans the screen.
export function panelSide(button, panelWidth, viewportWidth, margin = 8) {
  if (button.right - panelWidth >= margin) return "right";
  if (button.left + panelWidth <= viewportWidth - margin) return "left";
  return "both";
}

function feedbackButton(close, feedback) {
  const button = element("button", {
    type: "button",
    className: "feedback-button",
    textContent: "Send feedback",
  });
  button.addEventListener("click", () => {
    close();
    feedback();
  });
  return button;
}

function placePanel(panel, button) {
  const side = panelSide(button.getBoundingClientRect(), panel.offsetWidth, innerWidth);
  panel.dataset.side = side;
  const top = button.getBoundingClientRect().bottom + 4;
  panel.style.maxHeight = `${Math.max(120, innerHeight - top - 8)}px`;
}

// `feedback` opens the page's feedback form, where the page has one.
export function mountThreadSetting(
  parent,
  {
    storage,
    cores = globalThis.navigator?.hardwareConcurrency ?? 1,
    usage = usageHandle(),
    feedback = null,
  } = {},
) {
  const current = workerChoice(storage);
  const select = choiceSelect(cores, workerChoices(cores).includes(current) ? current : "auto");
  const note = element("p", { className: "thread-note", textContent: threadNote(select.value) });
  const panel = element("div", { className: "thread-panel", hidden: true }, [
    element("label", { htmlFor: "thread-choice", textContent: "Engine threads" }),
    select,
    note,
  ]);
  const storedFiles = mountStoredFiles(panel);
  mountUsageSwitch(panel, usage); // not waited for: the page does not depend on it
  // the label apart from the gear, so that a narrow header can show the gear alone
  const button = element(
    "button",
    { type: "button", className: "thread-button", title: "Settings", ariaExpanded: "false" },
    [
      element("span", { textContent: "⚙" }),
      element("span", { className: "label", textContent: " Settings" }),
    ],
  );
  const show = (open) => {
    panel.hidden = !open;
    if (open) {
      placePanel(panel, button);
      storedFiles.refresh();
    }
    button.setAttribute("aria-expanded", String(open));
  };
  button.addEventListener("click", () => show(panel.hidden));
  select.addEventListener("change", () => {
    rememberWorkerChoice(select.value, storage);
    note.textContent = threadNote(select.value);
  });
  if (feedback) panel.append(feedbackButton(() => show(false), feedback));
  const wrapper = element("span", { className: "thread-setting" }, [button, panel]);
  const closeOn = (event) => {
    if (panel.hidden || !closesPanel(event, wrapper)) return;
    show(false);
    if (event.type === "keydown") button.focus();
  };
  document.addEventListener("pointerdown", closeOn);
  document.addEventListener("keydown", closeOn);
  return parent.appendChild(wrapper);
}
