// A page left open across a deploy would frame the game page of a newer release. The lobby page
// therefore asks which release is out before each step into a game, reloads first when it is
// another one, and takes the step after the reload.

import { browserTabStorage } from "../../shared/storage.mjs";
import { deployedRelease, isNewer } from "../../ui/release-watch.mjs";

const RELOADED_KEY = "bar-online.reloaded-for"; // the release of the last reload: never two for one
const STEP_KEY = "bar-online.step-after-reload";
const STEP_MS = 60_000; // an older step is no longer what the user is waiting for

function tabStore(storage) {
  return {
    get(key) {
      try {
        return storage.getItem(key);
      } catch {
        return null;
      }
    },
    set(key, value) {
      try {
        storage.setItem(key, value);
        return true;
      } catch {
        return false;
      }
    },
    remove(key) {
      try {
        storage.removeItem(key);
      } catch {
        // storage refused: nothing was kept
      }
    },
  };
}

// `own`: this page's release, none outside a built site. `playing()`: a game runs in the frame.
export function freshBuild({
  own,
  here = globalThis.location?.href,
  playing = () => false,
  storage = browserTabStorage(),
  reload = () => globalThis.location.reload(),
  fetchFn = globalThis.fetch,
  now = Date.now,
}) {
  const kept = tabStore(storage);
  if (kept.get(RELOADED_KEY) === own) kept.remove(RELOADED_KEY); // that reload worked
  return {
    // True when the page reloads, with `step` kept for the page that comes.
    async reloadsFor(step) {
      if (!own || playing()) return false;
      const deployed = await deployedRelease(here, fetchFn);
      if (!isNewer(own, deployed) || playing()) return false;
      if (kept.get(RELOADED_KEY) === deployed || !kept.set(RELOADED_KEY, deployed)) return false;
      kept.set(STEP_KEY, JSON.stringify({ step, at: now() }));
      reload();
      return true;
    },
    // The step the last reload interrupted, once, or null.
    interrupted() {
      const { step, at } = JSON.parse(kept.get(STEP_KEY) ?? "{}");
      kept.remove(STEP_KEY);
      return step && now() - at < STEP_MS ? step : null;
    },
  };
}

// Why a room cannot start its game from this page, or null. A room does not reload by itself,
// since that would close it for the friends in it.
export async function startRefusal({ own, here = globalThis.location?.href, fetchFn }) {
  const deployed = own ? await deployedRelease(here, fetchFn) : null;
  return isNewer(own, deployed) ? "This site was updated. Reload to start a game." : null;
}
