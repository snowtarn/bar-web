// An exclusive flock(2) lock held by this process until released or until it exits.
import { spawn } from "node:child_process";
import { closeSync, mkdirSync, openSync } from "node:fs";
import { dirname } from "node:path";

export interface Lock {
  release(): void;
}

// The lock belongs to the open file description, so taking it with flock(1) on a
// descriptor the child inherits leaves it held by our descriptor after the child exits.
export async function acquireLock(path: string, onWait: () => void = () => {}): Promise<Lock> {
  mkdirSync(dirname(path), { recursive: true });
  const fd = openSync(path, "a");
  if (!(await flockFd(fd, ["--nonblock"]))) {
    onWait();
    if (!(await flockFd(fd, []))) {
      closeSync(fd);
      throw new Error(`could not lock ${path}`);
    }
  }
  return { release: () => closeSync(fd) };
}

// Runs `flock [flags] 3` with fd as the child's descriptor 3; resolves to whether it got the lock.
function flockFd(fd: number, flags: string[]): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const child = spawn("flock", [...flags, "3"], { stdio: ["ignore", "inherit", "inherit", fd] });
    child.once("error", reject);
    child.once("exit", (code) => resolve(code === 0));
  });
}

// Set by a script that holds the host-browser lock itself (check-site.sh --host: its servers
// keep their ports from run to run, so it holds the lock from before they start).
export const HOST_LOCK_HELD_ENV = "BAR_WEB_HOST_LOCK_HELD";

// The host-browser lock, taken unless the caller already holds it.
export async function acquireHostLock(
  path: string,
  onWait: () => void = () => console.log("waiting for the host-browser lock"),
  env: Record<string, string | undefined> = process.env,
): Promise<Lock> {
  if (env[HOST_LOCK_HELD_ENV] === "1") return { release: () => {} };
  return acquireLock(path, onWait);
}
