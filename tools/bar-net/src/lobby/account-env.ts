// The lobby account reaches the commands bar-lobby runs only where they need it.

/** `env` without the lobby account's variables (BAR_LOBBY_*), for a command that does not need them. */
export function withoutAccount(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(env).filter(([key]) => !key.startsWith("BAR_LOBBY_")));
}
