// The site's calls for recording games (the address is site.json's `contribute`). Every call but
// status and join carries the token this browser got when it joined. A refusal is a Refused.

const ANSWER_MS = 30_000;
const FILE_MS = 300_000;

export class Refused extends Error {
  // status: HTTP's; code: the site's word for it; problem: a sentence to show, if any
  constructor(status, { error, problem } = {}) {
    super(`${status} ${error ?? ""}`.trim());
    this.name = "Refused";
    this.status = status;
    this.code = error;
    this.problem = problem;
  }
}

async function answerOf(response) {
  const answer = await response.json().catch(() => ({}));
  if (!response.ok) throw new Refused(response.status, answer);
  return answer;
}

// token(): the browser's, as it is at the time of the call.
export function contributeApi(base, { token, fetchFn = fetch }) {
  const authorization = () => ({ authorization: `Bearer ${token()}` });
  const post = async (call, body, { headers = authorization(), ...init } = {}) =>
    answerOf(
      await fetchFn(`${base}/${call}`, {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(ANSWER_MS),
        ...init,
      }),
    );
  return {
    status: async () =>
      answerOf(await fetchFn(`${base}/status`, { signal: AbortSignal.timeout(ANSWER_MS) })),
    join: (name) => post("join", name ? { name } : {}, { headers: {} }),
    claim: (wanted) => post("claim", wanted),
    renew: (claim) => post("renew", { claim }),
    link: (claim, size, sha256) => post("link", { claim, size, sha256 }),
    finish: (claim, result) => post("finish", { claim, ...result }),
    // also while the page goes away
    giveBack: (claim) => post("return", { claim }, { keepalive: true }),
    // the replay file of the game in work
    async replayFile({ id }, signal) {
      const response = await fetchFn(`${base}/games/${id}/replay`, {
        headers: authorization(),
        signal: AbortSignal.any([signal, AbortSignal.timeout(FILE_MS)]),
      });
      if (!response.ok) await answerOf(response);
      return response.blob();
    },
  };
}
