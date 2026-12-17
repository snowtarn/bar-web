// Runs the game in a full-page frame so the lobby stays logged in while it plays, and closing the
// tab closes both. The frame's page reads `window.barOnline` from its parent (handover.mjs):
//   game              {socket, script, battle: {game, map}, content}
//   lobby             the lobby's state() and leave()
//   engineConnected() the engine started to connect. The lobby starts a game against an AI only then.
//   back()            the frame is done: back to the list

import { element } from "../../ui/dom.mjs";

export function createGameFrame(onBack, host = globalThis) {
  let frame = null;
  let connected = false;
  const close = () => {
    frame?.remove();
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
      frame.focus();
    },
    connected: () => frame !== null && connected,
    isOpen: () => frame !== null,
    close,
  };
}
