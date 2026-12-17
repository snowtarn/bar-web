// Parses the UI bridge's statistics and reports the guard's problems.
// Format: docs/snapshot.md, "UI channel".

const PANEL_FIELDS = ["draws", "msTotal", "msMax", "bytesMax", "budgetMs", "budgetBytes", "over"];

function panelOf(w) {
  const panel = { panel: w[1] };
  for (const [i, field] of PANEL_FIELDS.entries()) panel[field] = Number(w[i + 2]);
  panel.msMean = panel.draws > 0 ? panel.msTotal / panel.draws : 0;
  return panel;
}

// The file name is last because it may hold spaces.
function musicOf(w) {
  return {
    serial: Number(w[1]),
    volume: Number(w[2]),
    paused: w[3] === "1",
    file: w.slice(4).join(" "),
  };
}

// Fields stay null until their first line arrives.
export function parseStats(text) {
  const stats = {
    panels: [],
    refused: [],
    typing: false,
    viewedTeam: null,
    pause: null,
    serverFrame: null,
    gameOver: false,
    music: null,
    profile: { engine: {}, calls: {} },
  };
  for (const line of text.split("\n")) {
    const w = line.split(" ");
    if (w[0] === "T" && w.length >= 9) stats.panels.push(panelOf(w));
    else if (w[0] === "W" && w.length >= 4)
      stats.refused.push({ panel: w[1], call: w.slice(2, -1).join(" "), count: Number(w.at(-1)) });
    else if (w[0] === "K") stats.typing = w[1] === "1";
    else if (w[0] === "V" && w.length === 2) stats.viewedTeam = Number(w[1]);
    else if (w[0] === "Z" && w.length >= 2)
      stats.pause = { paused: w[1] === "1", by: w.slice(2).join(" ") };
    else if (w[0] === "G" && w.length === 2) stats.serverFrame = Number(w[1]);
    else if (w[0] === "O") stats.gameOver = true;
    else if (w[0] === "M" && w.length >= 5) stats.music = musicOf(w);
    else if (w[0] === "E" && w.length === 3) stats.profile.engine[w[1]] = Number(w[2]);
    else if (w[0] === "C" && w.length === 5)
      stats.profile.calls[w[1]] = { calls: Number(w[2]), ms: Number(w[3]), kb: Number(w[4]) };
  }
  return stats;
}

function panelProblems(p) {
  const problems = [];
  if (p.msMean > p.budgetMs)
    problems.push(`${p.panel}: mean draw ${p.msMean.toFixed(2)} ms, over its ${p.budgetMs} ms`);
  if (p.over > 0) problems.push(`${p.panel}: ${p.over} of ${p.draws} draws over its size`);
  return problems;
}

export function guardProblems({ panels, refused }) {
  const problems = refused.map(({ panel, call, count }) => `${panel}: ${call} refused ${count}×`);
  return [...problems, ...panels.flatMap(panelProblems)];
}

export function statsLines({ panels, refused }) {
  const lines = panels.map(
    (p) =>
      `${p.panel} ${p.draws} draws · ${p.msMean.toFixed(2)} ms (max ${p.msMax.toFixed(2)}, budget ${p.budgetMs}) · ${Math.round(p.bytesMax / 1000)} kB (budget ${Math.round(p.budgetBytes / 1000)}) · over ${p.over}`,
  );
  return [...lines, ...guardProblems({ panels: [], refused })];
}
