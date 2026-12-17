// /site.json as a development server answers it for a folder without one (the definition is
// pages/shared/site-config.mjs). As a command, prints a site configuration that names only its
// feedback address (for scripts/export-watch-site.sh).
// Usage: node site/site-config.ts --feedback URL
import { existsSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import {
  checkedSiteConfig,
  SITE_CONFIG_PATH,
  type SiteConfig,
  siteConfigText,
} from "../shared/site-config.mjs";

// In the repository layout. A built site has its own addresses (site-layout.ts).
export const LANDING_PAGE = "/pages/landing/";

export function defaultSiteConfig(root: string): SiteConfig {
  const landing = existsSync(join(root, LANDING_PAGE, "index.html"));
  return checkedSiteConfig(landing ? { home: LANDING_PAGE } : {});
}

export function wantsDefaultConfig(
  root: string,
  method: string | undefined,
  path: string,
): boolean {
  return method === "GET" && path === SITE_CONFIG_PATH && !existsSync(join(root, SITE_CONFIG_PATH));
}

if (import.meta.main) {
  const { values } = parseArgs({ options: { feedback: { type: "string" } } });
  try {
    if (!values.feedback) throw new Error("usage: site-config.ts --feedback URL");
    process.stdout.write(siteConfigText({ feedback: values.feedback }));
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 2;
  }
}
