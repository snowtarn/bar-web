// Where a site has the Ultra quality's unit models (player/viewer/finer-models.mjs): a folder like a
// content store's, at the address site.json names or on the page's own site.

const ON_THE_SITE = "/finer-models/";

/** The folder's address, ending in a slash. */
export const finerModelsAt = (site) => site?.finerModels ?? ON_THE_SITE;

/** The list of who made the original models, by unit (tools/model-levels/src/credits.ts). */
export const modelCreditsAt = (site) => `${finerModelsAt(site)}model-sets/credits.txt`;
