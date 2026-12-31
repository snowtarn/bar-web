// The viewer's settings in one table: the address's `name=`, else this device's choice, else the
// default; "auto" asks the page. Each also holds its gear-menu row or toggle.

import { remember, stored } from "../../shared/settings-store.mjs";

export const VOICES_STANDARD = 32;
const VOICES_LOW = 16;
export const NATIVE_RATE = 44100; // BAR's sounds' own rate: no resampling

const RENDERER_NAMES = { auto: "Auto", webgpu: "WebGPU", webgl2: "WebGL2" };

// By renderer-choice.ts WebGpuStatus.
const WHY_NOT_WEBGPU = {
  "insecure-context": "needs an HTTPS page",
  "no-webgpu": "not in this browser",
  "no-adapter": "no graphics adapter offered",
  "adapter-failed": "failed to start",
};

const GROUND_WORDS = { full: "Full", reduced: "Reduced", none: "None: the map's own picture only" };
const GROUND_LEVELS = ["none", "reduced", "full"]; // lowest first

export function autoLabel(value, shown, format = String) {
  if (value !== "auto") return format(value);
  return shown ? `Auto · ${shown}` : "Auto";
}

export const ratioText = (ratio) => `${Math.round(ratio * 100) / 100}×`;
const kHz = (rate) => `${Number(rate) / 1000} kHz`;
const rendererName = (value) => RENDERER_NAMES[value];

// values null: the page parses any value. once: choosing the value in force does nothing, as a
// change reloads or restarts. row: the advanced section's row; toggle: the Show section's button.
export const SETTINGS = {
  renderer: {
    values: ["auto", "webgpu", "webgl2"],
    fallback: "auto",
    once: true,
    row: {
      title: "Renderer",
      key: "renderer",
      item: "renderer",
      reloads: true,
      of: (ctx) => ctx.renderer,
      label: (value, r) =>
        autoLabel(value, rendererName(automaticRenderer(r.choice)), rendererName),
      hint: (value, r, label) =>
        unavailable(value, r.choice) ?? `Draw with ${label} (reloads at this moment)`,
      disabled: (value, r) => unavailable(value, r.choice) !== null,
      note: (r) => rendererWhy(r.choice, r.setting),
    },
  },
  quality: {
    fallback: "auto",
    row: {
      title: "Quality",
      key: "quality",
      item: "quality",
      of: (ctx) => ctx.quality,
      label: (value, q) => autoLabel(value, q.profileQuality()),
      hint: (value) =>
        value === "auto" ? "The device profile's preset" : `Draw with the ${value} preset`,
      small: (value) => (value === "ultra" ? "experimental" : null),
    },
  },
  scale: {
    values: null,
    fallback: null,
    row: {
      title: "Resolution",
      key: "scale",
      item: "resolution",
      of: (ctx) => ctx.resolution,
      label: (value, r, ctx) => {
        const ratio = r.setting === "auto" ? ctx.viewer?.pixelRatio : null;
        return autoLabel(value, ratio ? ratioText(ratio) : null, (v) => `${v}×`);
      },
      hint: (value) =>
        value === "auto"
          ? "Lowered while frames are slow, raised again when they are fast"
          : `The picture at ${value} pixels per screen point`,
    },
  },
  specular: {
    values: ["auto", "on", "off"],
    fallback: "auto",
    once: true,
    row: {
      title: "Ground specular",
      key: "specular",
      item: "specular",
      reloads: true,
      of: (ctx) => ctx.specular,
      label: (value, s) => autoLabel(value, s.automatic),
      hint: (value) =>
        value === "auto"
          ? "Off on a low device profile: the texture is not downloaded"
          : `The map's specular texture ${value} (reloads at this moment)`,
      note: (s) => `${s.on ? "On" : "Off"}, ${s.why}`,
    },
  },
  groundtextures: {
    values: ["auto", "full", "reduced"],
    fallback: "auto",
    once: true,
    row: {
      title: "Ground textures",
      key: "groundTextures",
      of: (ctx) => ctx.groundTextures,
      label: (value, g) => autoLabel(value, g.automaticLevel),
      hint: (value) => {
        if (value === "auto") return "From the device's memory, processor, graphics and link";
        return value === "full"
          ? "The map's own textures at full size, as the game draws them"
          : "Smaller ground textures: less to download, a quarter of the memory";
      },
      note: (g) => groundTexturesNote(g),
    },
  },
  voices: {
    values: ["auto", "32", "16", "8"],
    fallback: "auto",
    parse: Number,
    row: {
      title: "Sound voices",
      key: "voices",
      item: "voices",
      of: (ctx) => ctx.sound?.voices,
      label: (value, v) => autoLabel(value, v.automatic),
      hint: (value) =>
        value === "auto"
          ? "The device profile's cap: fewer on a low device"
          : `At most ${value} sounds at once`,
      note: (v) => `${v.effective} voices, ${v.why}`,
    },
  },
  soundrate: {
    values: ["auto", "24000"],
    fallback: "auto",
    once: true,
    parse: Number,
    row: {
      title: "Sound sample rate",
      key: "soundRate",
      item: "sound_rate",
      of: (ctx) => ctx.sound?.sampleRate,
      label: (value) => autoLabel(value, kHz(NATIVE_RATE), kHz),
      hint: (value) =>
        value === "auto"
          ? "BAR's sounds' own rate"
          : "A lower rate costs less processing (the sound restarts its decoded sounds)",
    },
  },
  orders: {
    values: ["0", "1"],
    fallback: "1",
    toggle: { label: "Orders", hint: "Where the selected units are headed", item: "orders" },
  },
  teamcolours: {
    values: ["0", "1"],
    fallback: "0",
    toggle: {
      label: "Team colours",
      hint: "Each team in one colour, rather than each player",
      item: "team_colours",
    },
  },
  keepbar: {
    values: ["0", "1"],
    fallback: "0",
    toggle: {
      label: "Keep the bar shown",
      hint: "The playback bar stays while the replay plays",
      item: "keep_bar",
    },
  },
  // no choice: shown, but not on a phone (resourcesOn)
  resources: {
    values: ["0", "1"],
    fallback: null,
    toggle: {
      label: "Chosen player's resources",
      hint: "Metal and energy of the followed or opened player, at the top",
      item: "resource_bars",
    },
  },
  cursors: { values: ["0", "1"], fallback: "1" },
  cursornames: { values: ["0", "1"], fallback: "1" },
};

// A value outside `values` counts as absent.
export function readSetting(name, params, storage, values = SETTINGS[name].values) {
  const ok = (value) => value !== null && (values === null || values.includes(value));
  const asked = params.get(name);
  if (ok(asked)) return asked;
  const kept = stored(name, storage);
  return ok(kept) ? kept : SETTINGS[name].fallback;
}

export const isOn = (name, params, storage) => readSetting(name, params, storage) === "1";

// automatic() -> {value, why} is what "auto" does now. `start` when the page parsed it itself.
export function choiceSetting(
  name,
  { params, storage, values = SETTINGS[name].values, start, automatic, apply = () => {} },
) {
  const { once, parse = (v) => v } = SETTINGS[name];
  let setting = start ?? readSetting(name, params, storage, values);
  const effective = () => (setting === "auto" && automatic ? automatic().value : parse(setting));
  return {
    choices: values,
    get setting() {
      return setting;
    },
    get effective() {
      return effective();
    },
    get automatic() {
      return automatic ? automatic().value : null;
    },
    get why() {
      return setting === "auto" ? `automatic, ${automatic().why}` : "chosen";
    },
    choose(next) {
      if (once && next === setting) return;
      setting = next;
      remember(name, next, storage);
      apply(effective());
    },
    reapply() {
      apply(effective());
    },
  };
}

// Without the changed setting's parameter, so the device's new choice applies.
export function reloadAddress(link, name = "renderer") {
  const url = new URL(link);
  url.searchParams.delete(name);
  return url.href;
}

export const rendererStart = (params, storage) => readSetting("renderer", params, storage);
export const rememberRenderer = (value, storage) => remember("renderer", value, storage);

// What "auto" draws with: WebGPU where it starts, else WebGL2 (renderer-choice.ts).
export function automaticRenderer(choice) {
  if (choice.webgpu === "ok") return "webgpu";
  return choice.webgl2 ? "webgl2" : null;
}

export function unavailable(renderer, choice) {
  if (renderer === "webgpu" && choice.webgpu !== "ok") return WHY_NOT_WEBGPU[choice.webgpu];
  if (renderer === "webgl2" && !choice.webgl2) return "not in this browser";
  return null;
}

export function rendererWhy(choice, setting) {
  const name = RENDERER_NAMES[choice.renderer] ?? "none";
  if (setting !== "auto") return `${name}, chosen`;
  return choice.webgpu === "ok"
    ? `${name}, automatic`
    : `${name}, fallen back (WebGPU ${WHY_NOT_WEBGPU[choice.webgpu]})`;
}

// A renderer the viewer chose is confirmed; no renderer at all is a warning. An automatic
// fall-back to WebGL2 is left to the gear menu's Advanced section and its "Device and replay" (rendererWhy).
export function rendererNotice(choice, setting) {
  if (!choice.message) return null;
  if (setting !== "auto") return { kind: "info", text: choice.message };
  return choice.renderer ? null : { kind: "warning", text: choice.message };
}

export function qualitySetting({ params, presets, profileQuality, apply, storage }) {
  const values = ["auto", ...presets];
  const automatic = () => ({ value: profileQuality() });
  const quality = choiceSetting("quality", { params, storage, values, automatic, apply });
  quality.profileQuality = profileQuality;
  quality.reapply();
  return quality;
}

export function scaleChoices(pixelRatio) {
  const ratios = [1, 1.5, 2, 3].filter((r) => r < pixelRatio - 0.01);
  return [...ratios, Math.round(pixelRatio * 100) / 100];
}

export const startScale = (params) => readSetting("scale", params);

export function resolutionSetting({ pixelRatio, start, apply }) {
  const values = ["auto", ...scaleChoices(pixelRatio)];
  const resolution = choiceSetting("scale", { values, start, apply });
  resolution.reapply();
  return resolution;
}

export function automaticSpecular(profile) {
  return profile === "low"
    ? { on: false, why: "low device profile" }
    : { on: true, why: "standard device profile" };
}

// The texture is fetched once with the ground, so a change reloads at the same moment and camera.
export function specularSetting({ params, storage, profile, reload }) {
  const auto = automaticSpecular(profile());
  const automatic = () => ({ value: auto.on ? "on" : "off", why: auto.why });
  const specular = choiceSetting("specular", { params, storage, automatic });
  return {
    choices: specular.choices,
    setting: specular.setting,
    on: specular.effective === "on",
    automatic: specular.automatic,
    why: specular.why,
    choose(next, link) {
      if (next === specular.setting) return;
      specular.choose(next);
      reload(reloadAddress(link, "specular"));
    },
  };
}

// `rule` is the renderer's {judge, stepDown} (renderer ground-level.ts), passed in so the menu
// needs nothing of the renderer. Judged after the first picture; a change judges again without a
// reload. Under automatic a slow device steps down and a faster link steps up.
export function groundTexturesSetting({ params, storage, rule }) {
  let choice = null;
  let judged = null; // what the last decision knew
  const listeners = [];
  const setting = choiceSetting("groundtextures", {
    params,
    storage,
    apply: () => {
      if (!judged) return;
      choice = rule.judge(setting.setting, judged.profile, judged.inputs);
      for (const listener of listeners) listener(choice);
    },
  });
  const automatic = () => setting.setting === "auto" && choice;
  return {
    choices: setting.choices,
    get setting() {
      return setting.setting;
    },
    get level() {
      return choice?.level ?? null;
    },
    // What "auto" draws: the level in force, or what the last decision's inputs give.
    get automaticLevel() {
      if (setting.setting === "auto") return choice?.level ?? null;
      return judged ? rule.judge("auto", judged.profile, judged.inputs).level : null;
    },
    get why() {
      if (!choice) return "";
      return `${setting.setting === "auto" ? "automatic, " : ""}${choice.why.join("; ")}`;
    },
    decide(profile, inputs) {
      judged = { profile, inputs };
      choice = rule.judge(setting.setting, profile, inputs);
      return choice;
    },
    stepDown(profile) {
      if (!automatic()) return false;
      const next = rule.stepDown(choice, profile);
      const changed = next !== choice;
      choice = next;
      return changed;
    },
    stepUp(profile, inputs) {
      if (!automatic()) return false;
      const next = rule.judge(setting.setting, profile, inputs);
      if (GROUND_LEVELS.indexOf(next.level) <= GROUND_LEVELS.indexOf(choice.level)) return false;
      judged = { profile, inputs };
      choice = next;
      return true;
    },
    choose: (next) => setting.choose(next),
    onChange: (listener) => listeners.push(listener),
  };
}

export function groundTexturesNote({ level, why }) {
  return `${GROUND_WORDS[level] ?? "Not chosen yet"}${why ? `, ${why}` : ""}`;
}

// Without a device profile a touch device counts as low.
export function automaticVoices(profile, phone) {
  if (profile === "low") return { value: VOICES_LOW, why: "low device profile" };
  if (profile === "standard") return { value: VOICES_STANDARD, why: "standard device profile" };
  return phone
    ? { value: VOICES_LOW, why: "touch device" }
    : { value: VOICES_STANDARD, why: "standard device" };
}

export function soundCostSetting({
  params,
  storage,
  profile = () => null,
  phone = false,
  onRate = () => {},
}) {
  const automatic = () => automaticVoices(profile(), phone);
  return {
    voices: choiceSetting("voices", { params, storage, automatic }),
    rate: choiceSetting("soundrate", {
      params,
      storage,
      automatic: () => ({ value: NATIVE_RATE }),
      apply: onRate,
    }),
  };
}

export const ordersStart = (params) => isOn("orders", params);

// on: null without a choice; asked: the address has resources=1, which shows the bars from the
// start, before a player is chosen.
export function resourcesStart(params, storage) {
  const setting = readSetting("resources", params, storage);
  return { on: setting === null ? null : setting === "1", asked: params.get("resources") === "1" };
}

export const resourcesOn = ({ resources, layout }) => resources.on ?? layout !== "phone";

export function applyTeamColours(viewer, params) {
  if (viewer?.setOneColourPerAllyTeam && isOn("teamcolours", params))
    viewer.setOneColourPerAllyTeam(true);
}
