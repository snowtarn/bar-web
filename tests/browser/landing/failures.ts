// The checks a result names as failed (`ok: false`), by their path in it, e.g. "filters.sizes".
export function failedChecks(results: unknown, path = ""): string[] {
  if (Array.isArray(results))
    return results.flatMap((item, i) => failedChecks(item, `${path}[${i}]`));
  if (results === null || typeof results !== "object") return [];
  const own = (results as { ok?: unknown }).ok === false ? [path || "(the result)"] : [];
  const nested = Object.entries(results).flatMap(([key, value]) =>
    failedChecks(value, path ? `${path}.${key}` : key),
  );
  return [...own, ...nested];
}
