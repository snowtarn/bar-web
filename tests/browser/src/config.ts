// Fixed addresses and paths shared by the browser test helper.
import { homedir } from "node:os";
import { join } from "node:path";

// Chrome on the host: its DevTools address comes from the environment, since where the host is
// depends on the setup (no address is kept in the repository). By IP: Chrome rejects DevTools
// requests whose Host header is a name.
export const HOST_CDP_ENV = "BAR_WEB_HOST_CDP";

/** The host Chrome's DevTools address: `override` (--cdp), else $BAR_WEB_HOST_CDP; else an error. */
export function hostCdpUrl(override?: string, env = process.env): string {
  const url = override ?? env[HOST_CDP_ENV];
  if (!url)
    throw new Error(
      `host Chrome's DevTools address is not set: export ${HOST_CDP_ENV}=http://<host IP>:9222 (or pass --cdp <url> where offered)`,
    );
  return url;
}

// Port the page server listens on. It is forwarded to the host, so Chrome on the
// host reaches it as http://localhost:<port>.
export const DEFAULT_HOST_PORT = 8123;

// Flags of the headless Chromium (docs/testing.md). Playwright adds
// --enable-unsafe-swiftshader itself; without it, or without WEBGPU_FLAG, there is no adapter.
export const WEBGPU_FLAG = "--enable-unsafe-webgpu";

// Drawing to a canvas needs a swap chain, which Chromium only supports on Vulkan-backed
// shared images: ANGLE on Vulkan, with SwiftShader as the Vulkan driver. Without these,
// submitting a frame that draws to a canvas fails (headless/canvas.test.ts).
export const CANVAS_FLAGS = [
  "--use-angle=vulkan",
  "--use-vulkan=swiftshader",
  "--enable-features=Vulkan",
];

export const HEADLESS_CHROMIUM_ARGS = [WEBGPU_FLAG, ...CANVAS_FLAGS];

export const EXIT = { pass: 0, fail: 1, usage: 2, pending: 3 } as const;

export function barWebRoot(): string {
  return process.env.BAR_WEB_ROOT ?? join(homedir(), "bar-web");
}

export function hostBrowserLockPath(): string {
  return join(barWebRoot(), "locks", "host-browser");
}

// Append-only list of the localhost origins our host runs opened (see host-profile.ts).
export function hostBrowserOriginsPath(): string {
  return join(barWebRoot(), "locks", "host-browser-origins");
}
