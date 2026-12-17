// A feature's manifest: what a feature is and where it runs.
//   modes     replay (the engine viewer), recorded (the watch page), skirmish, scenario
//   needs     orders (command channel), selection (engine-held), losView, luaData, uiPanels
//   actions   BAR keymap action names it carries out ("attack", "stop")
//   priority  its place in the input order, higher first
//   create(context)  the running feature (host.mjs says what context has)

const MODES = ["replay", "recorded", "skirmish", "scenario"];
const DEVICES = ["desktop", "phone"];
const NEEDS = ["orders", "selection", "losView", "luaData", "uiPanels"];
const PARTS = ["input", "panel", "overlay", "settings"];

function unknown(values, known) {
  return (values ?? []).filter((v) => !known.includes(v));
}

function problemsOf(m) {
  const problems = [];
  if (typeof m.id !== "string" || m.id === "") problems.push("no id");
  if (!m.modes?.length) problems.push("no modes");
  if (!m.devices?.length) problems.push("no devices");
  if (typeof m.create !== "function") problems.push("no create()");
  for (const [field, known] of [
    ["modes", MODES],
    ["devices", DEVICES],
    ["needs", NEEDS],
    ["parts", PARTS],
  ])
    for (const value of unknown(m[field], known)) problems.push(`unknown ${field}: ${value}`);
  return problems;
}

export function feature(manifest) {
  const problems = problemsOf(manifest);
  if (problems.length > 0) throw new Error(`feature ${manifest.id ?? "?"}: ${problems.join(", ")}`);
  return Object.freeze({
    needs: [],
    defaultOn: true,
    actions: [],
    parts: [],
    priority: 0,
    ...manifest,
  });
}
