// The phone check's pass/fail: every boolean under the sections that assert something
// (touch, desktop) must be true, except the ones listed here, which only report.
const CHECKED_SECTIONS = ["touch", "desktop"];

// Paths of booleans that are informational: they are false on a healthy build.
const INFORMATIONAL = new Set([
  "touch.pinch.yawChanged", // a pinch need not rotate the camera
  "touch.select.emptyTapClears", // a tap on empty ground keeps the selection
  "touch.scroll.players.taller", // a 1v1's two players do not fill the list
]);

// The paths ("touch.minimap.opened") of the false booleans in the checked sections.
export function falseChecks(
  results: Record<string, unknown>,
  informational: ReadonlySet<string> = INFORMATIONAL,
): string[] {
  const failed: string[] = [];
  const walk = (value: unknown, path: string) => {
    if (value === false && !informational.has(path)) failed.push(path);
    else if (value && typeof value === "object")
      for (const [key, inner] of Object.entries(value)) walk(inner, `${path}.${key}`);
  };
  for (const section of CHECKED_SECTIONS) walk(results[section], section);
  return failed;
}
