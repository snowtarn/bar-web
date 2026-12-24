// The phone's resource bar, in place of BAR's top bar whose figures are about 8 px high. A tap
// opens touch-sized sliders for share levels and converters, and the wind and tides.

import { element } from "../../ui/dom.mjs";
import { barOf, CONV_MAX, CONV_MIN, sliderLine, weatherLine } from "./phone-resources-model.mjs";

const POLL_MS = 500;
const SEND_MS = 100;
const GAP = 8;

const cell = (kind, label) => {
  const name = element("span", { className: "phone-res-name", textContent: label });
  const fill = element("div", { className: "phone-res-fill" });
  const now = element("span", { className: "phone-res-now" });
  const max = element("small", { className: "phone-res-max" });
  const text = element("span", { className: "phone-res-text" }, [now, " ", max]);
  const delta = element("span", { className: "phone-res-net" });
  const root = element("div", { className: `phone-res-cell ${kind}` }, [fill, name, text, delta]);
  return { root, fill, now, max, delta };
};

function paint(c, model) {
  c.fill.style.width = `${Math.round(model.fill * 100)}%`;
  c.now.textContent = model.text;
  c.max.textContent = model.max;
  c.delta.textContent = model.net;
  c.root.classList.toggle("low", model.low);
  c.delta.classList.toggle("losing", model.losing);
}

function sliderRow(label, { min = 0, max = 100, send }) {
  const value = element("span", { className: "phone-slider-value" });
  const input = element("input", { type: "range", min, max, step: 1 });
  let lastSent = 0;
  input.addEventListener("input", () => {
    value.textContent = `${input.value}%`;
    const now = performance.now();
    if (now - lastSent < SEND_MS) return;
    lastSent = now;
    send(Number(input.value));
  });
  input.addEventListener("change", () => send(Number(input.value)));
  const root = element("label", { className: "phone-slider" }, [
    element("span", { className: "phone-slider-label", textContent: label }),
    value,
    input,
  ]);
  const show = (percent) => {
    if (document.activeElement === input || input.dataset.held) return; // not while dragged
    input.value = percent;
    value.textContent = `${Math.round(percent)}%`;
  };
  input.addEventListener("pointerdown", () => (input.dataset.held = "1"));
  for (const type of ["pointerup", "pointercancel"])
    input.addEventListener(type, () => delete input.dataset.held);
  return { root, show };
}

// The bar starts right of the minimap.
export function mountPhoneResources(root, { source, minimap }) {
  const metal = cell("metal", "Metal");
  const energy = cell("energy", "Energy");
  const bar = element(
    "button",
    { type: "button", className: "phone-res", ariaLabel: "Resources" },
    [metal.root, energy.root],
  );
  const sliders = {
    metal: sliderRow("Metal: share above", { send: (p) => ask(sliderLine("metal", p)) }),
    energy: sliderRow("Energy: share above", { send: (p) => ask(sliderLine("energy", p)) }),
    conv: sliderRow("Energy converters on above", {
      min: CONV_MIN,
      max: CONV_MAX,
      send: (p) => ask(sliderLine("conv", p)),
    }),
  };
  const weather = element("p", { className: "phone-res-weather" });
  const list = element("div", { className: "phone-list" }, [
    element("p", { className: "phone-ask", textContent: "Resources" }),
    weather,
    ...Object.values(sliders).map((s) => s.root),
  ]);
  const sheet = element("div", { className: "phone-sheet", hidden: true }, [list]);
  sheet.addEventListener("click", (e) => {
    if (e.target === sheet) sheet.hidden = true;
  });
  bar.addEventListener("click", () => {
    sheet.hidden = false;
  });
  root.append(bar, sheet);
  const ask = (line) => source.request(line).catch(() => null);
  const place = () => {
    const right = minimap?.visible ? minimap.rect.x + minimap.rect.width + GAP : GAP;
    bar.style.left = `${right}px`;
  };
  const poll = async () => {
    const text = await source.request("resources").catch(() => null);
    if (text === null) return;
    const resources = JSON.parse(text);
    const model = barOf(resources);
    paint(metal, model.metal);
    paint(energy, model.energy);
    sliders.metal.show(model.metal.share * 100);
    sliders.energy.show(model.energy.share * 100);
    if (model.conv !== null) sliders.conv.show(model.conv * 100);
    weather.textContent = weatherLine(resources);
    weather.hidden = weather.textContent === "";
    place();
  };
  const timer = setInterval(poll, POLL_MS);
  poll();
  return {
    stop() {
      clearInterval(timer);
      bar.remove();
      sheet.remove();
    },
  };
}
