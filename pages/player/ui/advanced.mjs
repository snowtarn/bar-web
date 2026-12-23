// The gear menu's collapsed "Advanced" section: render and sound settings (settings.mjs), debug
// tools and usage statistics. Debug mode has no button: debug=1 or debug=2 in the address.

import { element, tagEvent } from "../../ui/dom.mjs";
import { usageHandle } from "../../usage/index.mjs";
import { debugHandle, debugMark } from "../debug/active.mjs";
import { SETTINGS } from "./settings.mjs";

function note(text) {
  return element("div", { className: "note", textContent: text });
}

function settingRow(ctx, { choice, section }, { values, row }) {
  const setting = row.of(ctx);
  if (!setting) return [];
  const shown = setting.choices ?? values;
  const buttons = shown.map((value) => {
    const label = row.label(value, setting, ctx);
    const b = choice(label, row.hint(value, setting, label), () =>
      chooseIn(ctx, row, setting, value),
    );
    b.dataset[row.key] = String(value);
    b.append(...smallPrint(row, value));
    if (row.disabled) b.disabled = row.disabled(value, setting);
    return row.item ? tagEvent(b, "setting", { item: row.item, value }) : b;
  });
  const line = row.note ? note(row.note(setting)) : null;
  ctx.advancedRows.push({ row, setting, values: shown, buttons, line });
  return section(row.title, line ? [...buttons, line] : buttons);
}

function chooseIn(ctx, row, setting, value) {
  if (!row.reloads) {
    setting.choose(value);
    markAdvanced(ctx);
  } else if (value !== setting.setting) setting.choose(value, ctx.linkNow());
}

// What a choice says in very small type after its name.
function smallPrint(row, value) {
  const text = row.small?.(value);
  return text ? [element("small", { textContent: ` ${text}` })] : [];
}

function relabel(button, text) {
  if (button.firstChild.textContent !== text) button.firstChild.textContent = text;
}

function markRow(ctx, { row, setting, values, buttons, line }) {
  const chosen = String(setting.setting);
  buttons.forEach((b, i) => {
    b.classList.toggle("on", b.dataset[row.key] === chosen);
    relabel(b, row.label(values[i], setting, ctx));
  });
  if (line) line.textContent = row.note(setting);
}

// The debug mark says when the server refused the log.
function sessionLine() {
  const debug = debugHandle();
  if (!debug) return [];
  return [debugMark() ?? note(`session ${debug.session} · debug log off`)];
}

function overlayButton(ctx, choice) {
  const button = choice("On-screen info", "Frame rate and time, units drawn", () => {
    ctx.setOverlay(!ctx.overlay.shown);
    markAdvanced(ctx);
  });
  return tagEvent(button, "setting", { item: "overlay", read: "on" });
}

function aboutButton(ctx, choice) {
  const button = choice(
    "Device and replay…",
    "This device and replay, to copy for a bug report",
    () => {
      ctx.bar.closeMenu();
      ctx.about.set(true);
    },
  );
  return tagEvent(button, "panel", { item: "info", open: true });
}

function debugRow(ctx, { choice, section }) {
  ctx.overlayButton = ctx.overlay ? overlayButton(ctx, choice) : null;
  const about = ctx.about ? aboutButton(ctx, choice) : null;
  const buttons = [ctx.overlayButton, about].filter(Boolean);
  return section("Debug", [...buttons, ...sessionLine()]);
}

function usageRow(ctx, { choice, section }) {
  const usage = usageHandle();
  ctx.usageButton = null;
  if (!usage?.config) return [];
  ctx.usageButton = choice(
    "Usage statistics",
    "Send anonymous usage statistics to this site",
    async () => {
      await usage.setEnabled(!usage.enabled);
      markAdvanced(ctx);
    },
  );
  ctx.usageButton.dataset.usageSwitch = "";
  return section("Privacy", [ctx.usageButton]);
}

export function advancedSection(ctx, helpers) {
  ctx.advancedRows = [];
  const body = element("div", { className: "advanced", hidden: !ctx.advancedOpen }, [
    ...Object.values(SETTINGS)
      .filter((setting) => setting.row)
      .flatMap((setting) => settingRow(ctx, helpers, setting)),
    ...debugRow(ctx, helpers),
    ...usageRow(ctx, helpers),
  ]);
  const toggle = element("button", {
    type: "button",
    className: "disclosure",
    textContent: "Advanced",
    title:
      "Renderer, quality, resolution, ground specular, ground textures, sound cost, debug information, usage statistics",
  });
  const show = (open) => {
    ctx.advancedOpen = open;
    body.hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
    if (open) body.scrollIntoView?.({ block: "nearest" });
  };
  tagEvent(toggle, "panel", { item: "advanced", read: "expanded", as: "open" });
  toggle.addEventListener("click", () => show(!ctx.advancedOpen));
  toggle.setAttribute("aria-expanded", String(Boolean(ctx.advancedOpen)));
  return [toggle, body];
}

export function markAdvanced(ctx) {
  for (const row of ctx.advancedRows ?? []) markRow(ctx, row);
  ctx.overlayButton?.classList.toggle("on", ctx.overlay.shown);
  ctx.frameRateButton?.classList.toggle("on", ctx.overlay.shown);
  ctx.usageButton?.classList.toggle("on", usageHandle()?.enabled ?? false);
}
