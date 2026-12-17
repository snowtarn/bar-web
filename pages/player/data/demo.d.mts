// Types of demo.mjs, for TypeScript code that reuses it (tools/replay).

export interface ExpectedRun {
  replay: string;
  map: string;
  engineVersion: string;
  lastFrame: number;
  demo: [frame: number, player: number, checksum: number][];
}

export function packets(bytes: Uint8Array): Generator<[offset: number, length: number]>;
export function engineVersion(bytes: Uint8Array): string;
export function startScript(bytes: Uint8Array): string;
export function mapName(script: string): string;
export function expectedFromDemo(bytes: Uint8Array, replayName: string): ExpectedRun;
