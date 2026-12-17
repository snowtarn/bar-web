// What a worker can do: shared memory with Atomics.wait, OPFS sync access handles
// (what the page's file cache uses), and a worker started from a worker.
async function attempt(fn) {
  try {
    return await fn();
  } catch (error) {
    return { ok: false, error: `${error.name}: ${error.message}` };
  }
}

function probeAtomicsWait() {
  const array = new Int32Array(new SharedArrayBuffer(4));
  const outcome = Atomics.wait(array, 0, 0, 10);
  return { ok: outcome === "timed-out" };
}

async function probeOpfsSyncHandle() {
  const root = await navigator.storage.getDirectory();
  const file = await root.getFileHandle("features-probe.bin", { create: true });
  const handle = await file.createSyncAccessHandle();
  const written = handle.write(new Uint8Array([1, 2, 3, 4]));
  handle.flush();
  const back = new Uint8Array(4);
  handle.read(back, { at: 0 });
  handle.close();
  await root.removeEntry("features-probe.bin");
  return { ok: written === 4 && back.join() === "1,2,3,4" };
}

async function probeOpfsFile() {
  const root = await navigator.storage.getDirectory();
  const file = await root.getFileHandle("features-probe.txt", { create: true });
  const writable = await file.createWritable();
  await writable.write("hello");
  await writable.close();
  const text = await (await file.getFile()).text();
  await root.removeEntry("features-probe.txt");
  return { ok: text === "hello" };
}

function probeNestedWorker() {
  return new Promise((resolve) => {
    const inner = new Worker(URL.createObjectURL(new Blob(["postMessage(1)"])));
    inner.onmessage = () => resolve({ ok: true });
    inner.onerror = (event) => resolve({ ok: false, error: event.message });
  });
}

self.onmessage = async () => {
  const probes = {
    atomicsWait: probeAtomicsWait,
    opfsSyncAccessHandle: probeOpfsSyncHandle,
    opfsWritable: probeOpfsFile,
    nestedWorker: probeNestedWorker,
  };
  const result = {};
  for (const [name, probe] of Object.entries(probes)) result[name] = await attempt(probe);
  postMessage(result);
};
