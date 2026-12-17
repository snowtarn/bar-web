// The intro above the replay list, closed for good once closed (this browser remembers it).
// intro-early.mjs closes it before first paint so the list does not jump.
// `storage` may be null or throw where the browser refuses site data.

const INTRO_KEY = "bar-landing.intro-closed";

export function introClosed(storage) {
  try {
    return (storage?.getItem(INTRO_KEY) ?? null) !== null;
  } catch {
    return false;
  }
}

export function rememberClosed(storage) {
  try {
    storage?.setItem(INTRO_KEY, "1");
  } catch {
    // site data refused: closed for this page load only
  }
}

export function closeIntro(doc) {
  doc.getElementById("intro")?.classList.add("closed");
  const close = doc.getElementById("intro-close");
  if (close) close.hidden = true;
}
