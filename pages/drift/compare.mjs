// What differs between the pinned game and another one in the files the player relies on.
// `breaks` are things that stop working, `notes` are worth a look.

import {
  code,
  definesMember,
  drawCallIns,
  glNames,
  includes,
  mentions,
  offByDefault,
  wgDefined,
  wgKeys,
  wgMembers,
} from "./lua.mjs";

const WIDGET_PATH = /^(luaui\/widgets\/([^/]+\/)?|modules\/[^/]+\/widgets\/)[^/]+\.lua$/;

// The comment-free text of each of `files` (widget file names) and of what they include,
// by path; `missing` the files the game has not.
export async function loadedFiles(game, files) {
  const byName = new Map();
  for (const path of game.paths.filter((p) => WIDGET_PATH.test(p)))
    byName.set(path.slice(path.lastIndexOf("/") + 1), path);
  const missing = files.filter((file) => !byName.has(file));
  const texts = new Map();
  const read = async (path) => {
    if (texts.has(path) || !game.has(path)) return;
    texts.set(path, "");
    const lua = code(await game.text(path));
    texts.set(path, lua);
    await Promise.all([...includes(lua)].map((p) => read(p.toLowerCase())));
  };
  await Promise.all(files.map((file) => byName.has(file) && read(byName.get(file))));
  return { byName, missing, texts };
}

const union = (texts, facts) => new Set([...texts].flatMap((lua) => [...facts(lua)]));
const added = (now, before) => [...now].filter((x) => !before.has(x)).sort();

function missingFiles(now, pin) {
  return now.missing.map((file) => `${file}: ${pin.byName.has(file) ? "gone" : "not found"}`);
}

// The widget's text in both games, for the files both have.
function* both(files, pin, now) {
  for (const file of files)
    if (pin.byName.has(file) && now.byName.has(file))
      yield [file, pin.texts.get(pin.byName.get(file)), now.texts.get(now.byName.get(file))];
}

function switchedOff(files, pin, now) {
  return [...both(files, pin, now)]
    .filter(([, before, after]) => offByDefault(after) && !offByDefault(before))
    .map(([file]) => `${file}: now off by default, so it is not loaded`);
}

// A panel's gl calls include those of the files it includes.
function panelText(loaded, file) {
  const seen = new Set([loaded.byName.get(file)]);
  for (const path of seen)
    for (const included of includes(loaded.texts.get(path) ?? "")) seen.add(included.toLowerCase());
  return [...seen].map((path) => loaded.texts.get(path) ?? "").join("\n");
}

function newGl(panels, pin, now, supported) {
  return [...both(panels, pin, now)].flatMap(([file]) => {
    const calls = added(glNames(panelText(now, file)), glNames(panelText(pin, file))).filter(
      (name) => !supported.has(name),
    );
    return calls.length ? [`${file}: new gl calls outside the 2D subset: ${calls.join(" ")}`] : [];
  });
}

const provides = (loaded, key, member) =>
  [...loaded.texts.values()].some((lua) => wgDefined(lua).has(key) && definesMember(lua, member));

// `ours` are the texts of the page's own files with Lua: aliases of a WG key are a file's own.
function lostWg(ours, pin, now) {
  const defined = union(now.texts.values(), wgDefined);
  const read = union([...ours, ...now.texts.values()], wgKeys);
  const lost = added(union(pin.texts.values(), wgDefined), defined).filter((k) => read.has(k));
  const members = [...union(ours, wgMembers)].sort().filter((path) => {
    const [key, member] = path.split(".");
    return !lost.includes(key) && provides(pin, key, member) && !provides(now, key, member);
  });
  return [...lost, ...members].map((name) => `WG.${name}: read, and no longer provided`);
}

function newWgReads(pin, now) {
  const defined = union(now.texts.values(), wgDefined);
  const reads = added(union(now.texts.values(), wgKeys), union(pin.texts.values(), wgKeys));
  return reads
    .filter((key) => !defined.has(key))
    .map((key) => `WG.${key}: newly read, and no loaded widget provides it`);
}

// `hooks`: path -> names of BAR's handler and panels that our Lua reaches into.
async function lostHooks(hooks, pinGame, nowGame) {
  const found = await Promise.all(
    Object.entries(hooks).map(async ([path, names]) => {
      if (!nowGame.has(path)) return [`${path}: gone`];
      const [before, after] = await Promise.all([pinGame.text(path), nowGame.text(path)]);
      return names
        .filter((name) => mentions(code(before), name) && !mentions(code(after), name))
        .map((name) => `${path}: "${name}" is gone`);
    }),
  );
  return found.flat();
}

function newDrawing(widgets, pin, now) {
  return [...both(widgets, pin, now)].flatMap(([file, before, after]) => {
    const calls = added(drawCallIns(after), drawCallIns(before));
    return calls.length ? [`${file}: now draws (${calls.join(" ")}), unseen in the page`] : [];
  });
}

function changedCount(pin, now) {
  const files = [...now.texts.keys()];
  const changed = files.filter((path) => pin.texts.get(path) !== now.texts.get(path));
  return `${changed.length} of ${files.length} loaded files differ`;
}

// `lists`: {widgets, panels, support} file names, supported gl names, ours, hooks.
export async function compare(pinGame, nowGame, { widgets, panels, support, ...page }) {
  const files = [...widgets, ...panels, ...support];
  const [pin, now] = await Promise.all([loadedFiles(pinGame, files), loadedFiles(nowGame, files)]);
  return {
    breaks: [
      ...missingFiles(now, pin),
      ...switchedOff(files, pin, now),
      ...newGl([...panels, ...support], pin, now, page.supported),
      ...lostWg(page.ours, pin, now),
      ...(await lostHooks(page.hooks, pinGame, nowGame)),
    ],
    notes: [...newDrawing(widgets, pin, now), ...newWgReads(pin, now), changedCount(pin, now)],
  };
}
