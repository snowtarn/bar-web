// Entry point: node src/host-profile-cli.ts --profile-usage | --profile-clean [--cdp URL]
// Reports or clears the site data our runs left in the host Chrome, under the host-browser lock.
import { parseArgs } from "node:util";
import { connectHost } from "./browser.ts";
import { probeCdp } from "./cdp-probe.ts";
import { EXIT, hostBrowserLockPath, hostBrowserOriginsPath, hostCdpUrl } from "./config.ts";
import { clearOurData, formatUsage, knownOrigins, measure } from "./host-profile.ts";
import { acquireHostLock } from "./lock.ts";

const { values } = parseArgs({
  options: {
    host: { type: "boolean", default: false },
    "profile-usage": { type: "boolean", default: false },
    "profile-clean": { type: "boolean", default: false },
    cdp: { type: "string" },
  },
});

async function main(): Promise<number> {
  if (values["profile-usage"] === values["profile-clean"] || !values.host) {
    console.error("usage: browser-test --host (--profile-usage | --profile-clean)");
    return EXIT.usage;
  }
  const cdp = hostCdpUrl(values.cdp);
  if ((await probeCdp(cdp)) === "refused") {
    console.log("pending: host Chrome not running");
    return EXIT.pending;
  }
  const lock = await acquireHostLock(hostBrowserLockPath());
  try {
    return await report(cdp, values["profile-clean"]);
  } finally {
    lock.release();
  }
}

async function report(cdp: string, clean: boolean): Promise<number> {
  const session = await connectHost(cdp, { autoClean: false });
  try {
    const origins = knownOrigins(hostBrowserOriginsPath());
    const cdp = session.cdp;
    if (!cdp) throw new Error("no browser session");
    console.log(`before:\n${formatUsage(await measure(cdp, origins))}`);
    if (clean) {
      await clearOurData(cdp, origins);
      console.log(`after:\n${formatUsage(await measure(cdp, origins))}`);
    }
    return EXIT.pass;
  } finally {
    await session.close();
  }
}

process.exitCode = await main();
