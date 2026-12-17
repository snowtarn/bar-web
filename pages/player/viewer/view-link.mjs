// BAR's team switch (a click on a name in its players list: the engine's `specteam`) and the
// page's fog view are one choice on the engine replayer, linked both ways:
//   the engine's viewed team changes (BAR's list)  ->  the page shows that team's ally team's fog
//   the page's fog view changes (its own panel)    ->  the engine views as that ally team's first team
// The engine's own team at the start is no choice and changes nothing. A change the page asked
// for comes back as the engine's viewed team (a frame or more later) and is not taken for BAR's.

// Frames to wait for the engine's answer to a `specteam`.
export const ANSWER_FRAMES = 120;

// `page`: {fog() (-1: everything), setFog(allyTeam), allyTeamOf(team), firstTeamOf(allyTeam)}; `send(team)`: `specteam team`.
export function createViewLink({ page, send }) {
  let engine = null; // the engine's viewed team as last published
  let seenFog = page.fog();
  let asked = null; // { team, left }: a specteam sent, not yet answered

  function engineTeam(team) {
    if (team === engine) return;
    const first = engine === null;
    engine = team;
    if (asked) {
      if (team === asked.team) asked = null;
      return;
    }
    const allyTeam = page.allyTeamOf(team);
    if (!first && allyTeam !== undefined && allyTeam !== page.fog()) page.setFog(allyTeam);
    seenFog = page.fog();
  }

  function pageChoice(fog) {
    if (fog < 0 || engine === null || page.allyTeamOf(engine) === fog) return;
    const team = page.firstTeamOf(fog);
    if (team === undefined) return;
    asked = { team, left: ANSWER_FRAMES };
    send(team);
  }

  function tick() {
    if (asked && --asked.left <= 0) asked = null;
    const fog = page.fog();
    if (fog === seenFog) return;
    seenFog = fog;
    pageChoice(fog);
  }

  return { engineTeam, tick };
}
