// How the ally teams share all income, for the comparison at the top (resource-view.mjs): per
// resource one segment per ally team. Plain values. Income rather than what is stored, as a full
// store says little about who is ahead.

// Reclaim comes in bursts, several times a whole team's income within a second, so an income is
// a running mean over about this many frames of game time.
const SMOOTH_FRAMES = 300;

// Going back or far ahead starts the mean anew: what was before says nothing about that moment.
function weightOf(passed) {
  if (passed < 0 || passed >= SMOOTH_FRAMES) return 1;
  return 1 - Math.exp(-passed / SMOOTH_FRAMES);
}

const mix = (before, now, weight) => before + weight * (now - before);

// What a player who is out still had coming in helps nobody.
const earned = (rows, resource) =>
  rows.reduce((sum, row) => sum + (row.dead ? 0 : row[resource].income), 0);

// Returns smooth(overview, frame): [{label, colour, metal, energy}] per ally team, incomes per
// second. `frame` is the one the overview's numbers are of.
export function incomeSmoother() {
  let last = 0;
  let kept = new Map();
  return (overview, frame) => {
    const weight = weightOf(frame - last);
    const incomes = overview.allyTeams.map(({ allyTeam, label, rows }) => {
      const now = { metal: earned(rows, "metal"), energy: earned(rows, "energy") };
      const before = kept.get(allyTeam) ?? now;
      return {
        allyTeam,
        label,
        colour: rows[0].colour,
        metal: mix(before.metal, now.metal, weight),
        energy: mix(before.energy, now.energy, weight),
      };
    });
    last = frame;
    kept = new Map(incomes.map((income) => [income.allyTeam, income]));
    return incomes;
  };
}

// Whole percentages of two that add up to 100.
const percentages = ([first]) => {
  const percent = Math.round(first.share * 100);
  return [percent, 100 - percent];
};

function leadingFigure(segments) {
  const { share, colour } = segments.reduce((a, b) => (b.share > a.share ? b : a));
  return { text: `${Math.round(share * 100)}%`, leads: true, colour };
}

// Two teams each have their percentage, at their own end of the line. Of more only the leading
// one's is shown, as a thin line has no room for all: `colour` says whose it is.
function figuresOf(segments) {
  if (segments.length > 2) return [leadingFigure(segments)];
  return percentages(segments).map((percent, i) => ({
    text: `${percent}%`,
    leads: percent >= 50, // both when level
    colour: segments[i].colour,
  }));
}

// {segments: [{label, colour, share}], figures: [{text, leads, colour}]}; null before anyone earns.
export function splitOf(incomes, resource) {
  const total = incomes.reduce((sum, income) => sum + income[resource], 0);
  if (!(total > 0)) return null;
  const segments = incomes.map((income) => ({
    label: income.label,
    colour: income.colour,
    share: income[resource] / total,
  }));
  return { segments, figures: figuresOf(segments) };
}

// Who is ahead is a spoiler, and a team's fog hides the other side's numbers.
export function comparesTeams(overview, { shown, spoilers }) {
  return shown && spoilers && overview.viewingAll && overview.allyTeams.length > 1;
}
