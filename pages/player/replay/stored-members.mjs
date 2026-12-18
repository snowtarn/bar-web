// The files a stored bundle makes readable for the engine: those of its members the engine may
// open (`known`: md5 -> pool entry). fallback-worker.mjs posts their files once it is stored.
export const storedMembers = (bundleEntry, known) =>
  bundleEntry.bundle.members.map(([md5]) => known.get(md5)).filter(Boolean);
