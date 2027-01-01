// Losses near each other in time and place, summed as fights.

const GAP_FRAMES = 10 * 30; // a fight is over when nobody lost anything for this long
const LONGEST_FRAMES = 60 * 30; // a front that never rests is a fight a minute
const RADIUS = 1500; // elmos from a fight's middle
const MIN_UNITS = 5;
const MIN_METAL = 1000;

const middle = (fight) => ({ x: fight.sumX / fight.units, z: fight.sumZ / fight.units });

function distance(fight, loss) {
  const { x, z } = middle(fight);
  return Math.hypot(loss.x - x, loss.z - z);
}

const isOpen = (fight, frame) =>
  frame - fight.last <= GAP_FRAMES && frame - fight.first <= LONGEST_FRAMES;

function nearest(fights, loss) {
  const near = fights
    .map((fight) => ({ fight, away: distance(fight, loss) }))
    .filter(({ away }) => away <= RADIUS)
    .sort((a, b) => a.away - b.away);
  return near[0]?.fight ?? null;
}

function newFight(frame) {
  return { first: frame, last: frame, units: 0, metal: 0, sumX: 0, sumZ: 0, teams: new Map() };
}

function addLoss(fight, { frame, team, metal, x, z }) {
  fight.last = frame;
  fight.units++;
  fight.metal += metal;
  fight.sumX += x;
  fight.sumZ += z;
  const share = fight.teams.get(team) ?? { units: 0, metal: 0 };
  fight.teams.set(team, { units: share.units + 1, metal: share.metal + metal });
}

/**
 * The fights of `losses` ([{frame, team, metal, x, z}] by frame):
 * [{first, last, units, metal, x, z, teams: Map(team -> {units, metal})}].
 */
export function fightsOf(losses) {
  const all = [];
  let open = [];
  for (const loss of losses) {
    open = open.filter((fight) => isOpen(fight, loss.frame));
    let fight = nearest(open, loss);
    if (!fight) {
      fight = newFight(loss.frame);
      open.push(fight);
      all.push(fight);
    }
    addLoss(fight, loss);
  }
  return all
    .filter((fight) => fight.units >= MIN_UNITS && fight.metal >= MIN_METAL)
    .map((fight) => ({ ...fight, ...middle(fight) }));
}
