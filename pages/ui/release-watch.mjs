// Tells an open page that a newer release of the site is out, so that a tab left open across a
// deploy is offered a reload instead of failing on missing files. site.json is asked again on
// focus, on coming into view, every CHECK_EVERY_MS and after a failed load. Nothing reloads by itself.

import { SITE_CONFIG_PATH } from "../shared/site-config.mjs";

const CHECK_EVERY_MS = 5 * 60 * 1000;
const ANSWER_MS = 3000; // a site slower than this counts as not answering

// Messages of a failed import of a module or chunk (Chrome, Firefox, Safari).
const FAILED_IMPORT =
  /dynamically imported module|Importing a module script failed|error loading dynamically imported module/i;

export async function deployedRelease(here, fetchFn = globalThis.fetch) {
  try {
    const response = await fetchFn(new URL(SITE_CONFIG_PATH, here), {
      cache: "no-store",
      signal: AbortSignal.timeout(ANSWER_MS),
    });
    if (!response.ok) return null;
    const release = (await response.json())?.release;
    return typeof release === "string" ? release : null;
  } catch {
    return null;
  }
}

export const isNewer = (own, deployed) => Boolean(own && deployed && own !== deployed);

// A script or stylesheet element's error, or a failed import.
export function failedLoad(event) {
  const target = event?.target;
  if (target && target !== event.currentTarget && /^(SCRIPT|LINK)$/.test(target.tagName ?? ""))
    return true;
  const message = event?.reason?.message ?? event?.message ?? "";
  return FAILED_IMPORT.test(message);
}

// No `own` release: a page outside a built site, nothing to watch.
export function watchRelease({
  own,
  here = globalThis.location?.href,
  onNewer,
  fetchFn = globalThis.fetch,
  win = globalThis,
  every = CHECK_EVERY_MS,
}) {
  if (!own) return { check: async () => false, stop() {} };
  let told = false;
  let checking = null;
  const check = () => {
    checking ??= deployedRelease(here, fetchFn).then((deployed) => {
      checking = null;
      if (told || !isNewer(own, deployed)) return false;
      told = true;
      stop();
      onNewer(deployed);
      return true;
    });
    return checking;
  };
  const visible = () => win.document?.visibilityState !== "hidden";
  const onVisible = () => {
    if (visible()) check();
  };
  const onFailed = (event) => {
    if (failedLoad(event)) check();
  };
  const timer = win.setInterval(onVisible, every); // a hidden tab asks when it is shown again
  win.addEventListener("focus", check);
  win.document?.addEventListener("visibilitychange", onVisible);
  win.addEventListener("error", onFailed, true);
  win.addEventListener("unhandledrejection", onFailed);
  function stop() {
    win.clearInterval(timer);
    win.removeEventListener("focus", check);
    win.document?.removeEventListener("visibilitychange", onVisible);
    win.removeEventListener("error", onFailed, true);
    win.removeEventListener("unhandledrejection", onFailed);
  }
  return { check, stop };
}
