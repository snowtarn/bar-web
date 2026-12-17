// Sharing a link: the share sheet on a touch screen, else the link is copied. A computer always
// copies: the desktop sheet (Chrome's on macOS) is unreliable and not what a click expects.

// Returns "shared", "cancelled", "copied" or "failed".
export async function shareLink(data, nav = globalThis.navigator, touch = touchScreen()) {
  if (touch && canShare(nav, data)) {
    try {
      await nav.share(data);
      return "shared";
    } catch (error) {
      if (error?.name === "AbortError") return "cancelled";
      // refused (no gesture, not allowed here): copy instead
    }
  }
  try {
    await nav.clipboard.writeText(data.url);
    return "copied";
  } catch {
    return "failed";
  }
}

const touchScreen = () => globalThis.matchMedia?.("(pointer: coarse)").matches === true;

function canShare(nav, data) {
  return typeof nav?.share === "function" && (nav.canShare?.(data) ?? true);
}
