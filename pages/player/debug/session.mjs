// Whether debug mode is on, and the session id.
//   &debug=1   on
//   &debug=2   on, with console.log too
//   &debug=0   off, whatever the server says
// otherwise on when the server's /debug/config.json says so.

export const CONFIG = "/debug/config.json";

// Start time in base 36 (ids sort by time) and 5 random bytes: 17 to 18 characters of
// [a-z0-9], as the server's pattern asks.
export function sessionId(crypto = globalThis.crypto, now = Date.now()) {
  const random = [...crypto.getRandomValues(new Uint8Array(5))]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `${now.toString(36)}${random}`;
}

export function requested(params) {
  const value = params.get("debug");
  if (value === "0") return "off";
  return value !== null && value !== "" ? "on" : "ask";
}

export function verbose(params) {
  return params.get("debug") === "2";
}

export async function serverConfig(origin, net = globalThis) {
  try {
    const response = await net.fetch(new URL(CONFIG, origin), { credentials: "same-origin" });
    if (!response.ok) return null;
    const config = await response.json();
    return config?.enabled === true ? config : null;
  } catch {
    return null;
  }
}

export function stamped(env, entry) {
  return { at: Math.round(env.performance.now()), time: Date.now(), ...entry };
}
