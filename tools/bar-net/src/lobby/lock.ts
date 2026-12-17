// An exclusive flock(1) lock on a file, held by a child `flock` process until released: Node
// has no flock of its own. The child prints a line once it holds the lock and keeps it until
// its stdin closes (release, or our exit).

import { spawn } from "node:child_process";

export interface HeldLock {
  release(): Promise<void>;
}

// Resolves once the lock is held; `wait` is called while waiting (to keep a session answered).
export async function holdLock(
  file: string,
  wait: () => Promise<void> = () => new Promise((resolve) => setTimeout(resolve, 200)),
): Promise<HeldLock> {
  const child = spawn("flock", [file, "sh", "-c", "echo held; exec cat >/dev/null"], {
    stdio: ["pipe", "pipe", "inherit"],
  });
  let held = false;
  let failed: Error | undefined;
  child.stdout.on("data", () => {
    held = true;
  });
  const exited = new Promise<void>((resolve) => child.on("exit", () => resolve()));
  child.on("exit", (code) => {
    if (!held) failed = new Error(`flock ${file} ended with ${code}`);
  });
  while (!held) {
    if (failed) throw failed;
    await wait();
  }
  return {
    async release() {
      child.stdin.end();
      await exited;
    },
  };
}
