// Types of replay-messages.mjs, for TypeScript code that reuses it (tools/replay/src/publish).

export interface ReplayMessages {
  chat: { frame: number; player: number; to: string; text: string }[];
  cameras: { frame: number; player: number; mode: string; state: Record<string, number> }[];
  cursors: number[]; // flat: frame, player, x, z
  commands: { frame: number; player: number; command: number; x: number; z: number }[];
  marks: { frame: number; player: number; x: number; z: number; label: string }[];
  lastFrame: number;
}

export function replayMessages(bytes: Uint8Array): ReplayMessages;
