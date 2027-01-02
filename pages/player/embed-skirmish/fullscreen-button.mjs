// The button in the strip under the game that gives it the whole screen. None where the page around
// does not allow it or the browser has no full screen for a page. Escape leaves it, as everywhere.

import { element } from "../../ui/dom.mjs";
import {
  fullscreenLook,
  fullscreenSupported,
  isFullscreen,
  onFullscreenChange,
  toggleFullscreen,
} from "../ui/screen.mjs";

export function mountFullscreenButton(root) {
  if (!fullscreenSupported()) return null;
  const button = element("button", { type: "button", className: "frame-fullscreen" });
  const show = () => {
    button.textContent = fullscreenLook(isFullscreen()).says;
  };
  button.addEventListener("mousedown", (event) => event.preventDefault()); // the game keeps the keys
  button.addEventListener("click", () => toggleFullscreen());
  onFullscreenChange(show);
  show();
  root.append(button);
  return button;
}
