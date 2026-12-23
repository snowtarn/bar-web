// What the page knows of the game from the engine, asked once through LuaUI's data source
// (skirmish/widgets/luaui-data-source.mjs): the unit definitions and the metal spots as BAR's resource spot
// finder has them. The page keeps no copy of BAR's data logic.

export function indexUnits(answer) {
  return new Map(answer.units.map((unit) => [unit.id, unit]));
}

// `ready`: a promise the definitions and the spots wait for, so that a load is not held up by them.
export function createGameData(source, { now = () => performance.now(), ready = null } = {}) {
  const data = { stats: {}, error: null };
  const ask = async (request) => {
    if (ready) await ready;
    const started = now();
    const text = await source.request(request);
    data.stats[request] = { chars: text.length, ms: Math.round(now() - started) };
    return JSON.parse(text);
  };
  const failed = (error) => {
    data.error = error;
    console.error(`game data: ${error.message}`);
    throw error;
  };
  // Asks the source at once and reads its answer; not counted in `stats`.
  data.query = async (request) => JSON.parse(await source.request(request));
  data.units = ask("units").then(indexUnits).catch(failed);
  data.spots = ask("spots").catch(failed);
  return data;
}
