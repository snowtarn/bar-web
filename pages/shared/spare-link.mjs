// Whether to leave a visitor's connection alone, so that nothing is fetched ahead: the browser
// is told to save data, or the link is very slow.

const SLOW_LINKS = new Set(["slow-2g", "2g"]);

export const sparesLink = (link = globalThis.navigator?.connection) =>
  Boolean(link?.saveData) || SLOW_LINKS.has(link?.effectiveType);
