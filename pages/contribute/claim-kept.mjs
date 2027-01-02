// Keeps a claimed game ours while it is in work: the site hears of it again and again. Lost calls
// are borne as long as the claim lasts without one. `lose(error)` is told once the game is
// gone, also after the computer slept.

const CLAIM_MS = 6 * 60_000;

const REAL = {
  now: () => Date.now(),
  set: (fn, ms) => setInterval(fn, ms),
  clear: (id) => clearInterval(id),
};

export function keepClaim(renew, { renewSeconds, lose, clock = REAL }) {
  let heard = clock.now();
  const tick = async () => {
    try {
      await renew();
      heard = clock.now();
    } catch (error) {
      if (error.code === "gone" || clock.now() - heard > CLAIM_MS) lose(error);
    }
  };
  const id = clock.set(tick, renewSeconds * 1000);
  return () => clock.clear(id);
}
