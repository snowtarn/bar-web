// A lock file held by this process: it names the process and its start time (from /proc), so a
// lock left by a process that is gone, or whose id a new process got, is taken over.
import { closeSync, openSync, readFileSync, rmSync, writeSync } from "node:fs";

/** The process's start time in clock ticks since boot (/proc/<pid>/stat, field 22); null if gone. */
export function startTime(pid: number): string | null {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
    return stat.slice(stat.lastIndexOf(")") + 2).split(" ")[19] ?? null;
  } catch {
    return null;
  }
}

function holder(path: string): string | null {
  try {
    return readFileSync(path, "utf8").trim();
  } catch {
    return null;
  }
}

function alive(owner: string): boolean {
  const [pid, started] = owner.split(" ");
  return startTime(Number(pid)) === started;
}

const me = () => `${process.pid} ${startTime(process.pid)}`;

function create(path: string): boolean {
  try {
    const fd = openSync(path, "wx");
    writeSync(fd, `${me()}\n`);
    closeSync(fd);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return false;
    throw error;
  }
}

/** Takes the lock at `path`; false if a live process holds it. Released by `release`. */
export function takeLock(path: string): boolean {
  if (create(path)) return true;
  const owner = holder(path);
  if (owner && alive(owner)) return false;
  rmSync(path, { force: true });
  return create(path);
}

export function releaseLock(path: string): void {
  if (holder(path) === me()) rmSync(path, { force: true });
}
