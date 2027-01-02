// The raw recordings in the page's private file system: one name for each run, as the file of a run
// that was ended may be in use for a moment longer.

const PREFIX = "contribute-";

export const newRecordingName = () => `${PREFIX}${crypto.randomUUID()}.gz`;

// Deletes those of earlier runs. Only one tab records at a time (one-tab.mjs), so none is needed.
export async function clearRecordings(storage = navigator.storage) {
  const root = await storage.getDirectory();
  const names = [];
  for await (const name of root.keys()) if (name.startsWith(PREFIX)) names.push(name);
  await Promise.allSettled(names.map((name) => root.removeEntry(name)));
}
