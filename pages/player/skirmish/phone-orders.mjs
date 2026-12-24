// The phone's right bar body: the selection's commands, else quick selections and groups. Queue
// holds Shift for the orders that follow, Deselect stands in for Escape.

import { element } from "../../ui/dom.mjs";
import { icon } from "../../ui/icons.mjs";
import { barModel, modelKey, moreBelow } from "./phone-commands.mjs";

const POLL_MS = 400;

const asJson = (text) => JSON.parse(text);
const IDLE_BUILDER = "idlebuilder";
const FLASH_MS = 1500;

function flash(button, text) {
  const label = button.textContent;
  button.textContent = text;
  button.disabled = true;
  setTimeout(() => {
    button.textContent = label;
    button.disabled = false;
  }, FLASH_MS);
}

// A mode steps to its next state, other commands go to the order pad.
export function createCommandPresses({ pad, channel, optionsOf }) {
  const step = (button) =>
    channel.order(button.id, [(button.state + 1) % button.states], optionsOf(pad.keys()));
  return (button) => {
    if (button.kind === "mode") return step(button);
    return pad.press({ command: button.id, immediate: button.kind === "now" });
  };
}

function groupPicker(root, choose) {
  const grid = element("div", { className: "phone-groups" });
  const sheet = element("div", { className: "phone-sheet", hidden: true }, [grid]);
  const close = () => {
    sheet.hidden = true;
  };
  for (let n = 1; n <= 9; n++)
    grid.append(
      element("button", {
        type: "button",
        className: "phone-row",
        textContent: `${n}`,
        onclick: () => {
          choose(n);
          close();
        },
      }),
    );
  sheet.addEventListener("click", (e) => e.target === sheet && close());
  root.append(sheet);
  return { open: () => (sheet.hidden = false), stop: () => sheet.remove() };
}

const button = (label, onclick, className = "") =>
  element("button", {
    type: "button",
    className: `phone-cmd ${className}`.trim(),
    textContent: label,
    onclick,
  });

export function mountPhoneOrders(body, { root, source, selected, pad, press, chosen, lookAt }) {
  let shown = "";
  let commands = [];
  let groups = [];
  const ask = (text) => source.request(text).then(asJson, () => null);
  const quick = (line) => ask(line).then(poll);
  const picker = groupPicker(root, (n) => quick(`addgroup ${n}`));
  const draw = (model) => {
    body.replaceChildren(...(model.kind === "commands" ? commandsView(model) : quickView(model)));
    shown = modelKey(model);
    kind = model.kind;
  };
  const commandsView = ({ buttons }) => [
    element("div", { className: "phone-grid" }, [
      ...buttons.map((b) => cell(b)),
      button("Group +", () => picker.open()),
    ]),
    element("div", { className: "phone-more" }, [icon("down", 16)]),
    element("div", { className: "phone-foot" }, [
      queueButton(),
      button("De\u00adselect", () => quick("select none")), // soft hyphen: two lines fit 52 px
    ]),
  ];
  const cell = (b) => {
    const e = button(
      b.label,
      () => {
        press(b);
        refresh();
        if (b.kind !== "aim") poll();
      },
      b.kind === "mode" ? "mode" : "",
    );
    e.dataset.command = b.id;
    e.disabled = b.disabled;
    return e;
  };
  const queueButton = () => {
    const e = button("Queue", () => e.classList.toggle("on", pad.toggleQueue()));
    e.classList.toggle("on", pad.queue);
    return e;
  };
  const quickView = ({ quick: kinds, groups: held }) => [
    element("div", { className: "phone-grid" }, [
      ...kinds.map((q) =>
        q.id === IDLE_BUILDER
          ? button(q.label, (e) => idleBuilder(e.currentTarget))
          : button(q.label, () => quick(`select ${q.id}`)),
      ),
      ...held.map((g) =>
        button(`Group ${g.n} (${g.size})`, () => quick(`selgroup ${g.n}`), "group"),
      ),
    ]),
  ];
  const idleBuilder = async (pressed) => {
    const answer = await ask(`select ${IDLE_BUILDER}`);
    if (answer?.selected > 0) lookAt(...answer.at);
    else if (answer) flash(pressed, "None idle");
    poll();
  };
  const refresh = () => {
    for (const e of body.querySelectorAll("[data-command]"))
      e.classList.toggle("on", e.dataset.command === String(chosen()));
    const more = body.querySelector(".phone-more");
    more?.classList.toggle("on", moreBelow(body.querySelector(".phone-grid")));
  };
  let kind = "";
  let asking = false;
  const poll = async () => {
    if (asking) return;
    asking = true;
    const wanted = selected();
    const answer = await ask(wanted ? "commands" : "groups");
    asking = false;
    if (answer === null || wanted !== selected()) return;
    if (wanted) commands = answer;
    else groups = answer;
    const model = barModel({ selected: wanted, commands, groups });
    if (modelKey(model) !== shown) draw(model);
    refresh();
  };
  const timer = setInterval(poll, POLL_MS);
  const fast = setInterval(() => {
    if ((kind === "commands") !== selected()) poll(); // follow a selection change at once
    refresh();
  }, 200);
  poll();
  return {
    stop() {
      clearInterval(timer);
      clearInterval(fast);
      picker.stop();
      body.replaceChildren();
    },
  };
}
