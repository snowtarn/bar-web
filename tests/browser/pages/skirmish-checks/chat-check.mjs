// The skirmish's chat check (chatcheck=1): a line said the way the page's chat says it (the
// engine's "say": ui/engine-chat.mjs sayLine) comes back in the engine's log as the player's chat
// line, and the player sees it: in the phone's chat on a phone (BAR's chat panel is left out
// there), in BAR's chat panel (gui_chat.lua) elsewhere.
//   checkChat({channel, chat, shown}) -> {ok, said, heardMs, shownMs, problems}
//   (`chat`: the engine's chat lines, skirmish.mjs chatOf; `shown()`: the texts the player sees)
//   shownTexts({phoneLines, barui}) -> () => the texts shown, from the phone's chat or BAR's panel

import { chatLineOf, sayLine } from "../../../../pages/player/ui/engine-chat.mjs";

const WAIT_MS = 15000;
const CHAT_PANEL = "gui_chat.lua";

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));

async function until(condition, { timeoutMs = WAIT_MS, tick = nextFrame } = {}) {
  const started = performance.now();
  while (!condition()) {
    if (performance.now() - started > timeoutMs) return null;
    await tick();
  }
  return Math.round(performance.now() - started);
}

// The texts the player sees: the phone's chat lines when the page has them, else BAR's panel's.
export function shownTexts({ phoneLines, barui }) {
  if (phoneLines) return () => [...phoneLines.children].map((li) => li.textContent ?? "");
  return () => (barui?.labels() ?? []).filter((l) => l.panel === CHAT_PANEL).map((l) => l.text);
}

export async function checkChat({ channel, chat, shown, said = `chat check ${Date.now()}`, wait }) {
  let heard = null;
  const stop = chat.listen((lines) => {
    for (const line of lines) {
      const message = chatLineOf(line, chat.spectators);
      if (message?.role === "player" && message.text === said) heard = message;
    }
  });
  channel.action([sayLine(said)]);
  const heardMs = await until(() => heard !== null, wait);
  stop();
  const shownMs = await until(() => shown().some((text) => text.includes(said)), wait);
  const problems = [
    ...(heardMs === null ? ["the line said never came back in the engine's log"] : []),
    ...(shownMs === null ? ["the line said is not shown to the player"] : []),
  ];
  return { ok: problems.length === 0, said, from: heard?.from ?? null, heardMs, shownMs, problems };
}
