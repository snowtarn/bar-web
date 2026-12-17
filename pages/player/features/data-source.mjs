// The page's side of LuaUI's data source (skirmish/widgets/luaui-data-source.mjs): requests go through the
// command ring, answers come back through the answer ring, polled only while a request waits.
// `options` are modifier key bits the engine holds while LuaUI answers.

import { AnswerStatus } from "../../../renderer/ts/scene/dist/index.js";

const POLL_MS = 20;

const REFUSALS = {
  [AnswerStatus.NoSource]: "LuaUI has no data source",
  [AnswerStatus.Failed]: "the data source failed (the engine's log says why)",
};

export function createDataSource({ channel, answers, timers = globalThis }) {
  const waiting = new Map(); // request number -> {resolve, reject, text}
  let timer = null;
  let next = 1;

  function settle(answer) {
    const request = waiting.get(answer.requestId);
    if (!request) return;
    waiting.delete(answer.requestId);
    if (answer.status === AnswerStatus.Ok) request.resolve(answer.text);
    else request.reject(new Error(`${request.text}: ${REFUSALS[answer.status] ?? "refused"}`));
  }

  function poll() {
    for (const answer of answers.take()) settle(answer);
    if (waiting.size > 0) return;
    timers.clearInterval(timer);
    timer = null;
  }

  function send(text, options, request) {
    const id = next++;
    if (!channel.luaRequest(id, text, options))
      return request.reject(new Error(`${text}: the ring is full`));
    waiting.set(id, { ...request, text });
    timer ??= timers.setInterval(poll, POLL_MS);
  }

  return {
    request: (text, options = 0) =>
      new Promise((resolve, reject) => send(text, options, { resolve, reject })),
    stop() {
      timers.clearInterval(timer);
      timer = null;
      for (const request of waiting.values()) request.reject(new Error("stopped"));
      waiting.clear();
    },
  };
}
