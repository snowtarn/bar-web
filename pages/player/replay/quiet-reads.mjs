// The page's reads of the game's files (game-files.mjs), and when they pause: what is left for
// later comes in between, so that it holds up no unit's model or texture.

const QUIET_MS = 2000;
const sleepFor = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// counted(get) -> get, its calls seen; quiet() resolves once none has run for QUIET_MS.
export function createQuietReads({ sleep = sleepFor } = {}) {
  let running = 0;
  let asked = 0;
  const counted = (get) => async (entry) => {
    running++;
    asked++;
    try {
      return await get(entry);
    } finally {
      running--;
    }
  };
  const quiet = async () => {
    for (let before = -1; running > 0 || asked !== before; ) {
      before = asked;
      await sleep(QUIET_MS);
    }
  };
  return { counted, quiet };
}
