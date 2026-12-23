// A request that failed, and whether the browser did it on its own: a file the page has
// been answered for, whose copy is stale (max-age passed, stale-while-revalidate allowed:
// the map files' rule), is asked for again by the browser in the background (resource type
// "other", no script behind it) and dropped once the page is done with its copy. The visitor
// has the file already; the failed request is not the page's.

export interface FailedRequest {
  url: string;
  errorText: string | undefined;
  resourceType: string;
}

// The URLs the page has been answered for so far are `answered`.
export function isBackgroundRevalidation(failed: FailedRequest, answered: Set<string>): boolean {
  return (
    failed.errorText === "net::ERR_ABORTED" &&
    failed.resourceType === "other" &&
    answered.has(failed.url)
  );
}

// An abort of a request for the page's own object URL (blob:): the bytes are in the page
// already, and a media element drops its read of them when it moves on (the music player's
// tracks). Nothing is lost.
export function isObjectUrlAbort(failed: FailedRequest): boolean {
  return failed.errorText === "net::ERR_ABORTED" && failed.url.startsWith("blob:");
}

// An abort of the landing page's own fetch: it loads the likely next replay's files ahead and
// drops them for another choice, or when it is left (landing/ahead.mjs).
export function isFetchAheadDropped(failed: FailedRequest): boolean {
  return failed.errorText === "net::ERR_ABORTED" && failed.resourceType === "fetch";
}
