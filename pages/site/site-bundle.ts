// A built site's code and styles, bundled, minified and named by content hash. Workers and files
// named by new URL("./x", import.meta.url) get their hashed names written into the source first,
// so the referring bundle's hash covers them. Any other use of import.meta.url fails the build.
import { existsSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import {
  dirname,
  extname,
  relative as relativePosix,
  resolve as resolvePosix,
} from "node:path/posix";
import {
  type BuildOptions,
  build,
  type Metafile,
  type OutputFile,
  type Plugin,
  transform,
} from "esbuild";
import { hashedPath } from "./site-hash.ts";

export const PAGES = "pages";
// Runs where the bundles cannot, so its syntax is lowered (minifying alone may add newer syntax).
const OLD_BROWSER = `${PAGES}/ui/old-browser.mjs`;
const targetOf = (source?: string) => (source === OLD_BROWSER ? "es2017" : "es2023");
const CHUNKS = `${PAGES}/chunks/[name]-[hash]`;
const WORKER_URL = /new URL\(\s*(["'])(\.{1,2}\/[^"']+\.m?js)\1\s*,\s*import\.meta\.url\s*\)/g;
const SCRIPT_SOURCE = /\.(m?js|ts)$/;
// A fetched file that is not a script: "./lua/bridge.lua".
const ASSET_URL =
  /new URL\(\s*(["'])(\.{1,2}\/[^"']+\.(?!m?js\1)[A-Za-z0-9]+)\1\s*,\s*import\.meta\.url\s*\)/g;

export interface ScriptEntry {
  out: string; // site path before hashing
  source?: string;
  code?: string; // an inline script's text, read as if it were at `out`
  define?: Record<string, string>;
  plain?: boolean; // an inline script that is no module
  salt?: string; // hashed into its name with its bytes (a worker's policy)
}

export function relativeUrl(from: string, to: string): string {
  const path = relativePosix(dirname(from), to);
  return path.startsWith(".") ? path : `./${path}`;
}

function inComment(source: string, index: number): boolean {
  const lineStart = source.lastIndexOf("\n", index) + 1;
  return /(^|\s)\/\/|^\s*\*/.test(source.slice(lineStart, index));
}

// Address -> site path, resolved from `base`, skipping comments.
function targetsOf(source: string, pattern: RegExp, base: string): Map<string, string> {
  const targets = new Map<string, string>();
  for (const m of source.matchAll(pattern)) {
    if (inComment(source, m.index)) continue;
    const url = m[2] as string;
    targets.set(url, resolvePosix("/", dirname(base), url).slice(1));
  }
  return targets;
}

export const workerTargets = (source: string, out: string) => targetsOf(source, WORKER_URL, out);

const assetTargets = (source: string, from: string) => targetsOf(source, ASSET_URL, from);

const MODULE_URL = /new URL\(\s*((?:[^()]|\([^()]*\))+?)\s*,\s*import\.meta\.url\s*\)/g;
const LITERAL_PATH = /^(["'])\.{1,2}\/[^"'`$]+\1$/;

// Lines with new URL(x, import.meta.url) where x is not a literal path: the bundler cannot see
// the file, so it would be missing from the site.
export function unfollowedUrls(source: string): string[] {
  return [...source.matchAll(MODULE_URL)]
    .filter((m) => !inComment(source, m.index) && !LITERAL_PATH.test(m[1] as string))
    .map((m) => lineAt(source, m.index));
}

function lineAt(source: string, index: number): string {
  const end = source.indexOf("\n", index);
  return source.slice(source.lastIndexOf("\n", index) + 1, end < 0 ? undefined : end).trim();
}

function withNames(source: string, pattern: RegExp, names: Map<string, string>): string {
  return source.replace(pattern, (whole, quote: string, url: string, index: number) =>
    names.has(url) && !inComment(source, index)
      ? whole.replace(`${quote}${url}${quote}`, `${quote}${names.get(url)}${quote}`)
      : whole,
  );
}

export const withWorkerNames = (source: string, names: Map<string, string>) =>
  withNames(source, WORKER_URL, names);

const withAssetNames = (source: string, names: Map<string, string>) =>
  withNames(source, ASSET_URL, names);

// The outputs `main` can load, with their maps. A chunk for code that was then removed (an unused
// dynamic import) is left out, so that no file of the site is reached by nothing.
function reachableOutputs(
  files: OutputFile[],
  meta: Metafile["outputs"],
  root: string,
  main: string,
): OutputFile[] {
  const reached = new Set<string>();
  const visit = (path: string) => {
    if (reached.has(path)) return;
    reached.add(path);
    for (const imported of meta[path]?.imports ?? []) visit(imported.path);
  };
  visit(relative(root, main).split("\\").join("/"));
  return files.filter((file) => {
    const path = relative(root, file.path).split("\\").join("/");
    return reached.has(path.replace(/\.map$/, ""));
  });
}

export function salted(bytes: Uint8Array, salt?: string): Uint8Array {
  return salt ? Buffer.concat([bytes, Buffer.from(`\n${salt}`)]) : bytes;
}

export class SiteBundler {
  readonly files = new Map<string, Uint8Array>(); // site path -> bytes
  readonly maps = new Map<string, Uint8Array>(); // site path of the map -> bytes
  private readonly workers = new Map<string, Promise<string>>(); // site path -> hashed
  readonly started = new Map<string, string[]>(); // script's site path -> its workers' hashed

  private readonly repo: string;
  // The worker's content security policy, hashed into its name: a browser keeps a hashed worker
  // with its headers for good, so a changed policy needs a new name.
  private readonly workerSalt: (path: string) => string;

  constructor(repo: string, workerSalt: (path: string) => string = () => "") {
    this.repo = repo;
    this.workerSalt = workerSalt;
  }

  async script(entry: ScriptEntry): Promise<string> {
    const result = await build(this.scriptOptions(entry));
    const extension = extname(entry.out);
    const main = (result.outputFiles ?? []).find((f) => this.sitePath(f.path) === entry.out);
    if (!main) throw new Error(`esbuild wrote no ${entry.out}`);
    const outputs = reachableOutputs(
      result.outputFiles ?? [],
      result.metafile?.outputs ?? {},
      this.repo,
      main.path,
    );
    const hashed = hashedPath(entry.out, salted(main.contents, entry.salt));
    for (const file of outputs) this.keep(file, main, hashed, extension);
    return hashed;
  }

  // The bundle's text, for a page that carries the script itself. It writes no file.
  async inlineScript(entry: ScriptEntry): Promise<string> {
    const options = { ...this.scriptOptions(entry), splitting: false, sourcemap: false } as const;
    const [main, ...others] = (await build(options)).outputFiles ?? [];
    if (!main || others.length > 0) throw new Error(`an inline script of one file: ${entry.out}`);
    if (/import\.meta/.test(main.text))
      throw new Error(`an inline script refers to import.meta: ${entry.out}`);
    return main.text.trim();
  }

  // A module of one file, kept at its own address for pages that are not ours.
  async standalone(source: string): Promise<Uint8Array> {
    const options = { ...this.scriptOptions({ source, out: source }), splitting: false } as const;
    const { outputFiles = [] } = await build({ ...options, sourcemap: false });
    const [main, ...others] = outputFiles;
    if (!main || others.length > 0) throw new Error(`a module of one file: ${source}`);
    return main.contents;
  }

  async style(source: string): Promise<string> {
    const result = await build({
      absWorkingDir: this.repo,
      entryPoints: [source],
      outdir: this.outdir,
      outbase: ".",
      bundle: true,
      minify: true,
      sourcemap: "external",
      write: false,
      logLevel: "warning",
    });
    const main = result.outputFiles.find((f) => this.sitePath(f.path) === source);
    if (!main) throw new Error(`esbuild wrote no ${source}`);
    const hashed = hashedPath(source, main.contents);
    for (const file of result.outputFiles) this.keep(file, main, hashed, ".css");
    return hashed;
  }

  async styleText(out: string, css: string): Promise<string> {
    const { code } = await transform(css, { loader: "css", minify: true });
    return this.asset(out, new TextEncoder().encode(code));
  }

  asset(source: string, bytes: Uint8Array = readFileSync(join(this.repo, source))): string {
    const hashed = hashedPath(source, bytes);
    this.files.set(hashed, bytes);
    return hashed;
  }

  private get outdir() {
    return join(this.repo, ".site-bundle"); // never written: esbuild's outputs stay in memory
  }

  private sitePath(path: string) {
    return relative(this.outdir, path).split("\\").join("/");
  }

  private keep(file: OutputFile, main: OutputFile, hashed: string, extension: string) {
    const path = this.sitePath(file.path);
    if (file === main) this.files.set(hashed, file.contents);
    else if (path === `${this.sitePath(main.path)}.map`)
      this.maps.set(`${hashed}.map`, file.contents);
    else if (path.endsWith(".map")) this.maps.set(path, file.contents);
    else if (path.endsWith(extension) || path.endsWith(".js")) this.chunk(path, file.contents);
    else this.files.set(path, file.contents);
  }

  // A chunk is loaded from wherever its importer is, so it must not start workers.
  private chunk(path: string, contents: Uint8Array) {
    if (/import\.meta\.url/.test(new TextDecoder().decode(contents)))
      throw new Error(`a shared chunk refers to import.meta.url: ${path}`);
    this.files.set(path, contents);
  }

  private scriptOptions(entry: ScriptEntry): BuildOptions {
    const extension = extname(entry.out);
    const inline = entry.code !== undefined;
    return {
      absWorkingDir: this.repo,
      entryPoints: [
        {
          in: inline ? `inline:${entry.out}` : (entry.source as string),
          out: entry.out.slice(0, -extension.length),
        },
      ],
      outdir: this.outdir,
      outExtension: { ".js": extension },
      bundle: true,
      splitting: true,
      format: entry.plain ? "iife" : "esm",
      minify: true,
      target: targetOf(entry.source),
      chunkNames: CHUNKS,
      sourcemap: "external",
      write: false,
      metafile: true,
      logLevel: "warning",
      define: entry.define ?? {},
      plugins: [this.inlinePlugin(entry), this.urlPlugin(entry.out)],
    };
  }

  private inlinePlugin(entry: ScriptEntry): Plugin {
    const resolveDir = join(this.repo, dirname(entry.out));
    return {
      name: "inline-script",
      setup: (b) => {
        b.onResolve({ filter: /^inline:/ }, (a) => ({ path: a.path, namespace: "inline" }));
        b.onLoad({ filter: /.*/, namespace: "inline" }, () => ({
          contents: entry.code ?? "",
          resolveDir,
          loader: "js",
        }));
      },
    };
  }

  private urlPlugin(out: string): Plugin {
    return {
      name: "url-names",
      setup: (b) => {
        b.onLoad({ filter: SCRIPT_SOURCE }, async (a) => {
          const source = readFileSync(a.path, "utf8");
          const unfollowed = unfollowedUrls(source);
          if (unfollowed.length > 0)
            throw new Error(
              `${this.repoPath(a.path)} names a file by an address the site's bundler cannot follow (write it as new URL("./literal/path", import.meta.url)): ${unfollowed.join(" | ")}`,
            );
          const workers = workerTargets(source, out);
          const assets = assetTargets(source, this.repoPath(a.path));
          if (workers.size === 0 && assets.size === 0) return undefined;
          return {
            contents: withAssetNames(
              withWorkerNames(source, await this.workerNames(a.path, workers, out)),
              this.assetNames(a.path, assets, out),
            ),
            loader: a.path.endsWith(".ts") ? "ts" : "js",
          };
        });
      },
    };
  }

  private async workerNames(path: string, targets: Map<string, string>, out: string) {
    const names = new Map<string, string>();
    for (const [url, target] of targets) {
      if (target === out) throw new Error(`${path} starts its own bundle as a worker`);
      const worker = await this.worker(target);
      names.set(url, relativeUrl(out, worker));
      this.started.set(out, [...(this.started.get(out) ?? []), worker]);
    }
    return names;
  }

  private assetNames(path: string, targets: Map<string, string>, out: string) {
    const names = new Map<string, string>();
    for (const [url, target] of targets) {
      if (!existsSync(join(this.repo, target)))
        throw new Error(`${path} fetches a file that is not there: ${target}`);
      names.set(url, relativeUrl(out, this.asset(target)));
    }
    return names;
  }

  private repoPath(path: string) {
    return relative(this.repo, path).split("\\").join("/");
  }

  private worker(target: string): Promise<string> {
    if (!existsSync(join(this.repo, target)))
      throw new Error(`a worker that is not there: ${target}`);
    let built = this.workers.get(target);
    if (!built) {
      built = this.script({ source: target, out: target, salt: this.workerSalt(target) });
      this.workers.set(target, built);
    }
    return built;
  }
}
