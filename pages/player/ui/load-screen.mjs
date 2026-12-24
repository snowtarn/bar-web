// The engine pages' loading screen, drawn from the load's snapshots (replay/loading.mjs): heading,
// a bar of stages, the step and a copyable log. New log lines are appended so a selection
// survives the redraws.
//   `ways`: [{label, run}], the buttons shown once the load has failed or has gone quiet.
//   `note`: a line under the step.
//   `filesKept`: false where the browser keeps none of the files (viewer/engine-problems.mjs).

const NOT_KEPT = "This browser keeps no files, so they are downloaded again next time.";

function element(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

function headingParts(root) {
  const kicker = element("div", "load-kicker", "Beyond All Reason");
  const title = element("h1", "load-title");
  const subtitle = element("div", "load-subtitle");
  const lines = element("div", "load-lines");
  const box = element("header", "load-heading");
  box.append(kicker, title, subtitle, lines);
  root.append(box);
  return (heading) => {
    title.textContent = heading.title ?? "Loading";
    subtitle.textContent = heading.subtitle ?? "";
    lines.replaceChildren(...(heading.lines ?? []).map((text) => element("div", "", text)));
  };
}

function stageBar(root) {
  const bar = element("ol", "load-stages");
  root.append(bar);
  return (stages) => {
    if (bar.children.length !== stages.length)
      bar.replaceChildren(...stages.map(() => element("li")));
    stages.forEach((stage, i) => {
      const segment = bar.children[i];
      segment.dataset.state = stage.state;
      segment.style.setProperty("--fill", `${Math.round(stage.fill * 100)}%`);
      segment.title = stage.label;
      segment.textContent = stage.label;
    });
  };
}

function logPanel(root) {
  const details = element("details", "load-log");
  const summary = element("summary", "", "Log");
  const copy = element("button", "load-copy", "Copy");
  copy.type = "button";
  const text = element("pre", "load-log-text");
  details.append(summary, copy, text);
  root.append(details);
  copy.addEventListener("click", () => navigator.clipboard?.writeText(text.textContent));
  return { details, text };
}

// The log follows its end unless the reader has scrolled up.
function appendLines(text, shown, { lines, count }) {
  const fresh = Math.min(count - shown, lines.length);
  if (fresh <= 0) return count;
  const atEnd = text.scrollTop + text.clientHeight >= text.scrollHeight - 4;
  text.append(`${lines.slice(lines.length - fresh).join("\n")}\n`);
  if (atEnd) text.scrollTop = text.scrollHeight;
  return count;
}

// The stack stays in the log.
export const withoutStack = (lines) =>
  lines.flatMap((line) => line.split("\n")).filter((line) => !/^\s+at /.test(line));

function waysRow(ways) {
  const row = element("div", "load-ways");
  for (const [n, way] of ways.entries()) {
    const button = element("button", n === 0 ? "load-way primary" : "load-way", way.label);
    button.type = "button";
    button.addEventListener("click", way.run);
    row.append(button);
  }
  row.hidden = true;
  return row;
}

export function mountLoadScreen(
  parent,
  heading = {},
  { ways = [], filesKept = true, note: noteText = filesKept ? "" : NOT_KEPT } = {},
) {
  const root = element("section", "load-screen");
  root.setAttribute("aria-label", "Loading");
  const setHeading = headingParts(root);
  const footer = element("div", "load-footer");
  const showStages = stageBar(footer);
  const step = element("div", "load-step");
  const detail = element("div", "load-detail");
  const quiet = element("div", "load-quiet"); // load-quiet.mjs
  const note = element("div", "load-quiet", noteText);
  const failure = element("div", "load-error");
  const waysOn = waysRow(ways);
  footer.append(step, detail, note, quiet, failure, waysOn);
  const log = logPanel(footer);
  const slot = element("div", "load-slot"); // what the page adds: a room's people and chat
  root.append(slot, footer);
  setHeading(heading);
  parent.append(root);
  let shown = 0;
  return {
    heading: setHeading,
    slot,
    update(snap, history) {
      showStages(snap.stages);
      step.textContent = snap.error ? "Did not start" : `${snap.step}  ${snap.elapsed}`;
      detail.textContent = snap.detail.join("\n");
      failure.textContent = withoutStack(snap.error ?? []).join("\n");
      quiet.textContent = snap.quiet ?? "";
      waysOn.hidden = !(snap.error || snap.quiet);
      if (history) shown = appendLines(log.text, shown, history);
    },
    remove: () => root.remove(),
  };
}
