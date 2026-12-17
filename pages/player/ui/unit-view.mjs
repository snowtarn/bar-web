// The unit view, bottom left: one unit's picture (BAR's unitpics), health, work, queue and facts
// (viewer/hud-model.mjs unitFacts), or for several units one row per team and kind; a tap on a
// row narrows the selection to that kind. Pictures take their place once read, as a box over an
// army asks for a hundred of them.
//   mountUnitView(root, read, {onNarrow(row)}) -> show({unit} | {group} | null)

import { bcDecoder, readDds } from "../../../renderer/ts/assets/dist/index.js";
import { element } from "../../ui/dom.mjs";
import { unitFacts } from "../viewer/hud-model.mjs";
import { KeyedRows } from "./keyed-rows.mjs";
import { levelRgba, pictureLevel } from "./unit-picture.mjs";

const PICTURE_PX = 96; // the mip level drawn is at least this wide

async function pictureCanvas(read, path) {
  const bytes = await read(path).catch(() => null);
  if (!bytes) return null;
  const dds = readDds(bytes);
  const rgba = levelRgba(dds.format, pictureLevel(dds, PICTURE_PX), bcDecoder);
  if (!rgba) return null;
  const canvas = element("canvas", { width: rgba.width, height: rgba.height });
  canvas.getContext("2d").putImageData(new ImageData(rgba.data, rgba.width, rgba.height), 0, 0);
  return canvas;
}

function copyOf(picture, className) {
  const copy = element("canvas", { width: picture.width, height: picture.height, className });
  copy.getContext("2d").drawImage(picture, 0, 0);
  return copy;
}

// The box stays when the picture resolves to null.
function pictureSlot(picture, className) {
  const slot = element("div", { className: `${className} none` });
  picture.then((p) => {
    if (p) slot.replaceWith(copyOf(p, className));
  });
  return slot;
}

function healthBar(fraction) {
  const fill = element("div", { className: "fill" });
  setHealth(fill, fraction);
  return element("div", { className: "health" }, [fill]);
}

function setHealth(fill, fraction) {
  const f = Math.max(0, Math.min(1, fraction));
  fill.style.width = `${Math.round(f * 100)}%`;
  fill.style.background = `hsl(${Math.round(f * 120)}, 80%, 45%)`;
}

function healthText(p) {
  return p.health !== null
    ? `${p.health} / ${p.maxHealth}`
    : `${Math.round(p.healthFraction * 100)}%`;
}

function line(className, text) {
  return element("div", { className: `line ${className}`, textContent: text });
}

function percent(x) {
  return `${Math.round(x * 100)}%`;
}

function singleUnit(p, pictureOf) {
  const owner = p.owner
    ? element("span", { className: "owner", style: `--team: ${p.owner.colour}` }, [
        p.owner.name,
        element("span", { className: "team", textContent: ` · ${p.owner.team}` }),
      ])
    : "";
  const title = element("div", { className: "title" }, [
    element("span", { className: "name", textContent: p.name }),
    owner,
  ]);
  const lines = [];
  if (p.description) lines.push(line("description", p.description));
  lines.push(
    element("div", { className: "health-row" }, [
      healthBar(p.healthFraction),
      element("span", { textContent: healthText(p) }),
    ]),
  );
  if (p.buildProgress !== null)
    lines.push(line("", `Under construction: ${percent(p.buildProgress)}`));
  if (p.doing) lines.push(line("doing", p.doing));
  if (p.building)
    lines.push(line("", `Building ${p.building.name}: ${percent(p.building.progress)}`));
  if (p.queue.length > 0)
    lines.push(
      element(
        "div",
        { className: "queue" },
        p.queue.map((q) =>
          element("span", { className: "item", title: q.name }, [
            pictureSlot(pictureOf(q.picture), "thumb"),
            `×${q.count}`,
          ]),
        ),
      ),
    );
  const facts = unitFacts(p).flatMap(([k, v]) => [
    element("dt", { textContent: k }),
    element("dd", { textContent: v }),
  ]);
  return [
    title,
    element("div", { className: "unit" }, [
      pictureSlot(pictureOf(p.picture), "picture"),
      element("div", { className: "text" }, lines),
    ]),
    facts.length > 0 ? element("dl", { className: "facts" }, facts) : "",
  ];
}

function teamHeader() {
  const name = element("span", { className: "name" });
  const count = element("span", { className: "count" });
  const head = element("div", { className: "team-head" }, [name, count]);
  return { element: head, name, count };
}

function writeHeader(handle, h) {
  handle.name.textContent = h.name;
  handle.count.textContent = `${h.count}×`;
}

function groupRow(r, pictureOf, onNarrow) {
  const count = element("span", { className: "count" });
  const name = element("span", { className: "name" });
  const fill = element("div", { className: "fill" });
  const row = element(
    "button",
    { type: "button", className: "group-row", dataset: { tracked: "select" } },
    [
      pictureSlot(pictureOf(r.picture), "thumb"),
      count,
      name,
      element("div", { className: "health" }, [fill]),
    ],
  );
  const handle = { element: row, count, name, fill, row: r };
  row.addEventListener("click", () => onNarrow(handle.row));
  return handle;
}

function writeRow(handle, r) {
  handle.row = r;
  handle.element.title = `Only the ${r.name} (again: all)`;
  handle.count.textContent = `${r.count}×`;
  handle.name.textContent = r.name;
  setHealth(handle.fill, r.health);
}

// Rows kept by kind, so that the row under the pointer keeps its element and its hover.
function groupView(pictureOf, onNarrow) {
  const count = element("span", { className: "name" });
  const teams = element("span", { className: "owner team" });
  const title = element("div", { className: "title" }, [count, teams]);
  const list = element("div", { className: "group" });
  const rows = new KeyedRows(
    {
      make: (r) => (r.header ? teamHeader() : groupRow(r, pictureOf, onNarrow)),
      update: (handle, r) => (r.header ? writeHeader(handle, r) : writeRow(handle, r)),
    },
    (r) => r.key,
  );
  return {
    children: [title, list],
    show(group) {
      count.textContent = `${group.count} units selected`;
      const headed = group.items.some((r) => r.header);
      teams.textContent = headed ? "" : group.teams;
      const { handles, changed } = rows.update(group.items);
      if (changed) list.replaceChildren(...handles.map((h) => h.element));
    },
  };
}

export function mountUnitView(root, read, { onNarrow }) {
  const view = element("div", { id: "info", className: "hud view", hidden: true });
  root.append(view);
  const pictures = new Map(); // path -> Promise<canvas | null>
  const pictureOf = (path) => {
    if (!path || !read) return Promise.resolve(null);
    if (!pictures.has(path))
      pictures.set(
        path,
        pictureCanvas(read, path).catch(() => null),
      );
    return pictures.get(path);
  };
  let drawn = "";
  let group = null; // the group's view while a group is shown
  return (content) => {
    // Made again only on a change: a tap must not land on a row being replaced.
    const key = JSON.stringify(content);
    if (key === drawn) return;
    drawn = key;
    view.hidden = content === null;
    if (!content) return;
    if (content.group) {
      if (!group) {
        group = groupView(pictureOf, onNarrow);
        view.replaceChildren(...group.children);
      }
      group.show(content.group);
      return;
    }
    group = null;
    view.replaceChildren(...singleUnit(content.unit, pictureOf));
  };
}
