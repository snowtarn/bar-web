// Site data our runs leave in the host Chrome's profile, and clearing it. Only our own
// origins are ever measured or cleared: the same Chrome holds personal tabs.
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import type { CDPSession } from "playwright-core";

const FIXED_ORIGINS = [
  "https://bar.snowtarn.dev",
  "https://bar-dev.snowtarn.dev",
  "https://bar-data.snowtarn.dev",
  "https://bar-dev-data.snowtarn.dev",
  "http://localhost:8123",
];

const LOCAL_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1):\d{1,5}$/;
const GIB = 1024 ** 3;
const MIB = 1024 ** 2;
const DEFAULT_LIMIT_GB = 5;

export interface Usage {
  origin: string;
  bytes: number;
}

export function isOurOrigin(origin: string): boolean {
  return FIXED_ORIGINS.includes(origin) || LOCAL_ORIGIN.test(origin);
}

// The distinct origins of ours among the candidates, in first-seen order.
export function ourOrigins(candidates: string[]): string[] {
  return [...new Set(candidates.filter(isOurOrigin))];
}

// The cleanup threshold in bytes: BAR_WEB_PROFILE_LIMIT_GB (default 5).
export function limitBytes(env: Record<string, string | undefined> = process.env): number {
  const raw = env.BAR_WEB_PROFILE_LIMIT_GB;
  if (raw === undefined || raw === "") return DEFAULT_LIMIT_GB * GIB;
  const gb = Number(raw);
  if (!Number.isFinite(gb) || gb < 0)
    throw new Error(`BAR_WEB_PROFILE_LIMIT_GB: not a size: ${raw}`);
  return gb * GIB;
}

function total(usages: Usage[]): number {
  return usages.reduce((sum, u) => sum + u.bytes, 0);
}

export function overLimit(usages: Usage[], limit: number): boolean {
  return total(usages) > limit;
}

function mib(bytes: number): string {
  return `${(bytes / MIB).toFixed(1)} MiB`;
}

export function formatUsage(usages: Usage[]): string {
  const lines = usages.map((u) => `${mib(u.bytes).padStart(12)}  ${u.origin}`);
  const sum = `${mib(total(usages)).padStart(12)}  total (${usages.length} origins)`;
  return [...lines, sum].join("\n");
}

// Chrome offers no list of origins holding data, so runs append the origins they open.
export function readOrigins(path: string): string[] {
  try {
    return ourOrigins(readFileSync(path, "utf8").split("\n"));
  } catch {
    return [];
  }
}

export function recordOrigin(path: string, origin: string): void {
  if (!isOurOrigin(origin) || knownOrigins(path).includes(origin)) return;
  mkdirSync(dirname(path), { recursive: true });
  appendFileSync(path, `${origin}\n`);
}

// The fixed origins and every recorded one.
export function knownOrigins(path: string): string[] {
  return ourOrigins([...FIXED_ORIGINS, ...readOrigins(path)]);
}

export async function measure(cdp: CDPSession, origins: string[]): Promise<Usage[]> {
  const usages: Usage[] = [];
  for (const origin of ourOrigins(origins)) {
    const { usage } = await cdp.send("Storage.getUsageAndQuota", { origin });
    usages.push({ origin, bytes: usage });
  }
  return usages;
}

// Clears all storage of our origins, and the HTTP cache. Nothing else.
export async function clearOurData(cdp: CDPSession, origins: string[]): Promise<void> {
  for (const origin of ourOrigins(origins)) {
    await cdp.send("Storage.clearDataForOrigin", { origin, storageTypes: "all" });
  }
  await cdp.send("Network.clearBrowserCache");
}

// Before a run: clears our data when it exceeds the limit. Returns the log text, if it cleaned.
export async function cleanIfOver(
  cdp: CDPSession,
  originsPath: string,
  limit = limitBytes(),
): Promise<string | null> {
  const origins = knownOrigins(originsPath);
  const usages = await measure(cdp, origins);
  if (!overLimit(usages, limit)) return null;
  await clearOurData(cdp, origins);
  return `host profile over ${mib(limit)}: cleared our site data\n${formatUsage(usages)}`;
}
