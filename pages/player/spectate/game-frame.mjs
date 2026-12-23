// Runs the game in a full-page frame so the lobby stays logged in while it plays, and closing the
// tab closes both. The frame's page reads `window.barOnline` from its parent (handover.mjs):
//   game              {socket, script, battle: {game, map}, content}, and shownName where the game
//                     shows us under another name than the script's
//   lobby             the lobby's state(), leaveGame() and leave()
//   engineConnected() the engine started to connect. The lobby starts a game against an AI only then.
//   back()            the frame is done: back to the list
//   backLabel         what back() is called, where it is not the room
//   release           the framing page's release, which the framed page must be of as well

import { element } from "../../ui/dom.mjs";

export function createGameFrame(onBack, { release, backLabel, host = globalThis } = {}) {
  let frame = null;
  let connected = false;
  // spectate.css hides the page behind the frame by it, as Firefox before 121 has no :has()
  const root = host.document.documentElement;
  const close = () => {
    frame?.remove();
    delete root.dataset.gameFrame;
    frame = null;
    connected = false;
    delete host.barOnline;
  };
  return {
    open(address, game, lobby) {
      close();
      host.barOnline = {
        game,
        lobby,
        release,
        backLabel,
        engineConnected: () => {
          connected = true;
        },
        back: () => {
          close();
          onBack();
        },
      };
      frame = element("iframe", {
        id: "game-frame",
        src: address,
        title: "BAR",
        allow: "fullscreen; cross-origin-isolated; gamepad; clipboard-write",
      });
      host.document.body.append(frame);
      root.dataset.gameFrame = "";
      frame.focus();
    },
    connected: () => frame !== null && connected,
    isOpen: () => frame !== null,
    close,
  };
}
