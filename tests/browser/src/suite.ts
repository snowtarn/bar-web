// The named browser tests. Each one is a page under pages/ that sets `window.result`.
import { fileURLToPath } from "node:url";

export interface BrowserTest {
  name: string;
  // Directory to serve, and the page's path (with query) inside it.
  dir: string;
  path: string;
  timeoutMs: number;
  screenshot: boolean;
}

export const PAGES_DIR = fileURLToPath(new URL("../pages", import.meta.url));

const RENDER_LOOP_SECONDS = 20;

export const SUITE: BrowserTest[] = [
  {
    name: "adapter-smoke",
    dir: PAGES_DIR,
    path: "adapter-smoke/index.html",
    timeoutMs: 15_000,
    screenshot: false,
  },
  {
    name: "render-loop",
    dir: PAGES_DIR,
    path: `render-loop/index.html?seconds=${RENDER_LOOP_SECONDS}`,
    timeoutMs: (RENDER_LOOP_SECONDS + 15) * 1000,
    screenshot: true,
  },
];

export function selectTests(names: string[]): BrowserTest[] {
  if (names.length === 0) return SUITE;
  return names.map((name) => {
    const test = SUITE.find((t) => t.name === name);
    if (!test)
      throw new Error(`unknown test "${name}"; known: ${SUITE.map((t) => t.name).join(", ")}`);
    return test;
  });
}
