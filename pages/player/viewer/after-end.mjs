// Checks run beside the replay and on a loaded machine it can end first: the engine plays 78 ms a
// frame when the machine is free and 180 ms when not, while the set-up takes about as long
// either way. A late check is waited for; one that never finishes fails after this many seconds.
const AFTER_END_GRACE_S = 120;

// Notes the set-up step the checks are in, so that checks that never finish say where they stopped.
export function setupStep(measured, step) {
  measured.setup = step;
}

export async function measuredAfterEnd(measured, run, graceSeconds = AFTER_END_GRACE_S) {
  let timer;
  const tooLate = new Promise((resolve) => {
    timer = setTimeout(
      () =>
        resolve({
          ...run.measured,
          error: `viewer checks did not finish within ${graceSeconds} s after the replay ended${waitingOn(run.measured)}`,
        }),
      graceSeconds * 1000,
    );
  });
  try {
    return await Promise.race([measured, tooLate]);
  } finally {
    clearTimeout(timer);
  }
}

const waitingOn = (measured) => (measured?.setup ? ` (set-up step: ${measured.setup})` : "");
