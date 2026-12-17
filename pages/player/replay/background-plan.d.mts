// Types of background-plan.mjs, for TypeScript code that reuses it (the bucket's ops).
export function backgroundMode(requested: string | null | undefined, live: boolean): string | null;
export function backgroundPlan<T extends { name: string }>(
  mode: string | null,
  entries: T[],
  wanted?: Set<string>,
): T[];
