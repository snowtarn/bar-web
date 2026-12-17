// The JavaScript memory of a page and of its workers, as Chromium's DevTools
// protocol gives it per target (Runtime.getHeapUsage: the heap, and the
// backing stores of ArrayBuffers outside it), taken when the page reported,
// and again after a forced garbage collection.
// measureUserAgentSpecificMemory is not available in the headless shell, and
// performance.memory knows neither workers nor ArrayBuffers.
import type { Page } from "playwright-core";
import { bytesByOwner, type HeapSnapshot, type OwnerBytes } from "./heap-owners.ts";

export interface TargetHeap {
  type: string; // page or worker
  url: string;
  usedBytes: number; // the JavaScript heap in use
  totalBytes: number;
  backingStoreBytes: number; // ArrayBuffers' bytes, outside the heap
  afterGc: { usedBytes: number; totalBytes: number; backingStoreBytes: number };
  owners?: OwnerBytes[]; // a heap snapshot after the collection, by owner (heap-owners.ts)
}

const OWNERS_LISTED = 40;

interface TargetInfo {
  targetId: string;
  type: string;
  url: string;
}

// The targets that belong to the page at `url`: the page itself and workers of its origin.
export function targetsOf(targets: TargetInfo[], url: string): TargetInfo[] {
  const origin = new URL(url).origin;
  return targets.filter(
    (t) =>
      (t.type === "page" || t.type === "worker") &&
      (t.url.startsWith(origin) || t.url.startsWith(`blob:${origin}`)),
  );
}

export interface Session {
  send(method: string, params?: object): Promise<unknown>;
  on(event: string, listener: (e: { sessionId: string; message: string }) => void): void;
}

// One protocol call inside an attached target; its result.
export function ask(
  session: Session,
  sessionId: string,
  id: number,
  method: string,
): Promise<Record<string, number>> {
  const reply = new Promise<Record<string, number>>((resolve) =>
    session.on("Target.receivedMessageFromTarget", (m) => {
      if (m.sessionId !== sessionId) return;
      const message = JSON.parse(m.message);
      if (message.id === id) resolve(message.result ?? {});
    }),
  );
  return session
    .send("Target.sendMessageToTarget", { sessionId, message: JSON.stringify({ id, method }) })
    .then(() => reply);
}

// A heap snapshot of the target, as its chunks arrive before the call's answer.
async function snapshotOf(session: Session, sessionId: string, id: number): Promise<HeapSnapshot> {
  const chunks: string[] = [];
  session.on("Target.receivedMessageFromTarget", (m) => {
    if (m.sessionId !== sessionId) return;
    const message = JSON.parse(m.message);
    if (message.method === "HeapProfiler.addHeapSnapshotChunk") chunks.push(message.params.chunk);
  });
  await ask(session, sessionId, id, "HeapProfiler.takeHeapSnapshot");
  return JSON.parse(chunks.join(""));
}

// The target's heap as it is, then again after a forced garbage collection
// (what is still live: ArrayBuffers wait for a collection to be freed), and
// optionally a snapshot of it by owner.
async function heapOf(session: Session, target: TargetInfo, owners: boolean): Promise<TargetHeap> {
  const { sessionId } = (await session.send("Target.attachToTarget", {
    targetId: target.targetId,
    flatten: false,
  })) as { sessionId: string };
  const heap = await ask(session, sessionId, 1, "Runtime.getHeapUsage");
  await ask(session, sessionId, 2, "HeapProfiler.collectGarbage");
  const live = await ask(session, sessionId, 3, "Runtime.getHeapUsage");
  const byOwner = owners
    ? bytesByOwner(await snapshotOf(session, sessionId, 4)).slice(0, OWNERS_LISTED)
    : undefined;
  await session.send("Target.detachFromTarget", { sessionId });
  return {
    type: target.type,
    url: target.url,
    usedBytes: heap.usedSize ?? 0,
    totalBytes: heap.totalSize ?? 0,
    backingStoreBytes: heap.backingStorageSize ?? 0,
    afterGc: {
      usedBytes: live.usedSize ?? 0,
      totalBytes: live.totalSize ?? 0,
      backingStoreBytes: live.backingStorageSize ?? 0,
    },
    ...(byOwner ? { owners: byOwner } : {}),
  };
}

// null where the browser is not Chromium (or the protocol refuses).
export async function heapUsage(
  page: Page,
  url: string,
  owners = false,
): Promise<TargetHeap[] | null> {
  try {
    const session = (await page.context().newCDPSession(page)) as unknown as Session & {
      detach(): Promise<void>;
    };
    const { targetInfos } = (await session.send("Target.getTargets")) as {
      targetInfos: TargetInfo[];
    };
    const out: TargetHeap[] = [];
    for (const t of targetsOf(targetInfos, url)) out.push(await heapOf(session, t, owners));
    await session.detach();
    return out;
  } catch {
    return null;
  }
}
