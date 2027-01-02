// How the sides share all income, for the comparison at the top (view.mjs): per
// resource one segment per side. Plain values. Income rather than what is stored, as a full
// store says little about who is ahead.

// Reclaim comes in bursts, several times a whole side's income within a second, so an income is
// a running mean over about this many seconds of the game.
const SMOOTH_SECONDS = 10;

// Going back or far ahead starts the mean anew: what was before says nothing about that moment.
function weightOf(passed) {
  if (passed < 0 || passed >= SMOOTH_SECONDS) return 1;
  return 1 - Math.exp(-passed / SMOOTH_SECONDS);
}

const mix = (before, now, weight) => before + weight * (now - before);

/**
 * The sides with what comes in for each a second, [{side, label, colour, metal, energy}], in the
 * colour of their first player. What a player who is out still had coming in is not told.
 */
export function sidesOf(players, economy) {
  const sides = new Map();
  for (const { side, colour } of players)
    if (!sides.has(side))
      sides.set(side, { side, label: `Team ${side + 1}`, colour, metal: 0, energy: 0 });
  for (const { side, metalIncome, energyIncome } of economy) {
    sides.get(side).metal += metalIncome;
    sides.get(side).energy += energyIncome;
  }
  return [...sides.values()];
}

/** Returns smooth(sides, seconds): the sides with their mean incomes, `seconds` being the numbers' time. */
export function incomeSmoother() {
  let last = 0;
  let kept = new Map();
  return (sides, seconds) => {
    const weight = weightOf(seconds - last);
    const incomes = sides.map((now) => {
      const before = kept.get(now.side) ?? now;
      const [metal, energy] = ["metal", "energy"].map((r) => mix(before[r], now[r], weight));
      return { ...now, metal, energy };
    });
    last = seconds;
    kept = new Map(incomes.map((income) => [income.side, income]));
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

/** A side's fog hides the other side's numbers. */
export const comparesSides = (sides, view) => view.side === null && sides.length > 1;
