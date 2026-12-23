// A WebGL2 context for unit tests: GL calls are recorded (name and arguments),
// objects are plain tokens, constants are their names. Only what the tested
// modules call is answered.

export interface Call {
  name: string;
  args: unknown[];
}

/**
 * A recording stand-in for a WebGL2RenderingContext, and its calls. `answers`: what
 * calls return, by name, and other members of the context.
 */
export function fakeGl(
  parameters: Record<string, unknown> = {},
  answers: Record<string, unknown> = {},
): {
  gl: WebGL2RenderingContext;
  calls: Call[];
} {
  const calls: Call[] = [];
  let objects = 0;
  const handler: ProxyHandler<object> = {
    get(_target, key) {
      if (typeof key !== "string") return undefined;
      if (/^[A-Z0-9_]+$/.test(key)) return key; // a constant: its name
      if (key.startsWith("create")) return () => ({ object: ++objects, kind: key.slice(6) });
      if (key === "getParameter") return (p: string) => parameters[p] ?? 0;
      if (key in answers && typeof answers[key] !== "function") return answers[key];
      return (...args: unknown[]) => {
        calls.push({ name: key, args });
        const answer = answers[key];
        return typeof answer === "function" ? answer(...args) : undefined;
      };
    },
  };
  return { gl: new Proxy({}, handler) as WebGL2RenderingContext, calls };
}

/** The calls named `name`, their arguments. */
export function argsOf(calls: readonly Call[], name: string): unknown[][] {
  return calls.filter((c) => c.name === name).map((c) => c.args);
}
