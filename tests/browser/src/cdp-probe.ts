// Tells apart "Chrome is not running" (connection refused) from a reachable DevTools endpoint.

type CdpState = "up" | "refused";

export async function probeCdp(cdpUrl: string, timeoutMs = 3000): Promise<CdpState> {
  try {
    await fetch(new URL("/json/version", cdpUrl), { signal: AbortSignal.timeout(timeoutMs) });
    return "up";
  } catch (error) {
    if (errorCode(error) === "ECONNREFUSED") return "refused";
    throw error;
  }
}

function errorCode(error: unknown): string | undefined {
  const cause = (error as { cause?: { code?: string } }).cause;
  return cause?.code;
}
