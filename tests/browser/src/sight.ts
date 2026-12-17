// A player's sight in a game: its team, its ally team and the ally team whose view is drawn
// (-1: everything); null when it could not be read.
export type Sight = { team: number; allyTeam: number; view: number } | null;

// A player sees its own ally team's view (its fog), never everything.
export function sightProblem(name: string, sight: Sight): string | null {
  if (!sight) return `${name}: its team and view could not be read`;
  if (sight.view !== sight.allyTeam)
    return `${name}: sees ally team ${sight.view}'s view, plays on ally team ${sight.allyTeam}`;
  return null;
}
