// The examples of docs/embedding.md on a server of their own, another origin than the player's.
// Usage: node src/embed-example.ts --player URL (--recording FOLDER | --url RECORDING) [--port N]
//   --player     the host of the player, as http://localhost:8123 (a built site)
//   --recording  a folder with a recording's files
//   --url        a published recording's address: its files are fetched from there
import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join, normalize } from "node:path";
import { parseArgs } from "node:util";

const EXAMPLES = new URL("../../../docs/embedding/", import.meta.url);
const PAGES = ["bars", "events"];
const PLACEHOLDER = "https://PLAYER-HOST";

/** A recording's file by its name, null for one that it has not. */
export type Recording = (name: string) => Promise<Uint8Array | null>;

const pageOf = (name: string, player: string) =>
  readFileSync(new URL(`${name}.html`, EXAMPLES), "utf8").replaceAll(PLACEHOLDER, player);

export const fromFolder =
  (folder: string): Recording =>
  async (name) => {
    try {
      return readFileSync(join(folder, normalize(`/${name}`)));
    } catch {
      return null;
    }
  };

// The games' files of a published recording are in the store beside all recordings.
export const fromAddress =
  (recording: string): Recording =>
  async (name) => {
    const store = name.startsWith("content/") ? "../../../../" : "";
    const response = await fetch(new URL(`${store}${name}`, recording));
    return response.ok ? new Uint8Array(await response.arrayBuffer()) : null;
  };

export interface ExampleServer {
  origin: string;
  asked: string[]; // the files the player asked for
  close(): void;
}

function listen(server: Server, port: number): Promise<number> {
  return new Promise((resolve) =>
    server.listen(port, "127.0.0.1", () => resolve((server.address() as AddressInfo).port)),
  );
}

export async function serveExamples(
  player: string,
  recording: Recording,
  port = 0,
): Promise<ExampleServer> {
  const asked: string[] = [];
  const server = createServer(async (request, response) => {
    const path = decodeURIComponent(new URL(request.url ?? "/", "http://x").pathname);
    const page = PAGES.find((name) => path === `/${name}`);
    if (page) {
      response.setHeader("content-type", "text/html; charset=utf-8");
      return response.end(pageOf(page, player));
    }
    const name = path.startsWith("/recording/") ? path.slice("/recording/".length) : null;
    if (name) asked.push(name);
    const bytes = name ? await recording(name).catch(() => null) : null;
    response.statusCode = bytes ? 200 : 404;
    response.end(bytes ?? undefined);
  });
  const at = await listen(server, port);
  return { origin: `http://127.0.0.1:${at}`, asked, close: () => server.close() };
}

async function main() {
  const { values } = parseArgs({
    options: {
      player: { type: "string" },
      recording: { type: "string" },
      url: { type: "string" },
      port: { type: "string", default: "8130" },
    },
  });
  const { player, recording, url, port } = values;
  if (!player || (!recording && !url))
    throw new Error("--player URL and --recording FOLDER or --url RECORDING");
  const files = url ? fromAddress(url) : fromFolder(recording as string);
  const { origin } = await serveExamples(player, files, Number(port));
  console.log(PAGES.map((name) => `${origin}/${name}`).join("\n"));
}

if (import.meta.main) await main();
