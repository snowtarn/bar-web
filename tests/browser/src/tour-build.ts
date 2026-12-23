// The build a tour's site serves (site.json's build), read before the tour: a deploy can say it
// is done a while before the site serves it.
export interface BuildWait {
  expected?: string; // the build's start, such as its commit
  headers?: Record<string, string>; // the site's login
  tries?: number;
  pause?: () => Promise<unknown>;
  fetchFn?: typeof fetch;
}

const fiveSeconds = () => new Promise((resolve) => setTimeout(resolve, 5000));

// Null for a site that does not say.
async function servedBuild(page: string, { headers, fetchFn = fetch }: BuildWait) {
  const answer = await fetchFn(new URL("/site.json", page), { headers }).catch(() => null);
  const config = answer?.ok ? await answer.json().catch(() => null) : null;
  return typeof config?.build === "string" ? (config.build as string) : null;
}

// The site's build at once, or with `expected` once the site serves it (two minutes at most).
export async function tourBuild(page: string, wait: BuildWait = {}): Promise<string | null> {
  const { expected, tries = 24, pause = fiveSeconds } = wait;
  let build = await servedBuild(page, wait);
  for (let read = 1; expected && !build?.startsWith(expected); read++) {
    if (read >= tries) throw new Error(`the site serves build ${build}, not ${expected}`);
    await pause();
    build = await servedBuild(page, wait);
  }
  return build;
}
