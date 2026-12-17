// The command channel: the page's messages to the engine, live play only. The
// ring lies beside the block (the locator's `commandsAddress`, interface-reader.ts
// `locate`) and belongs to the live version, never to recordings. A message is
// written into the ring's next slot, its sequence last, then the ring's `written`;
// the engine side applies the messages on its draw tick (a selection change, an
// order to the selection, a key's actions, a key, a click) and counts them off in
// `applied`. The engine side also writes its selection into the ring.
import {
  COMMAND_SLOTS,
  CommandKind,
  CommandMessage,
  CommandRing,
  KeyEdge,
  MAX_COMMAND_PARAMS,
  MAX_COMMAND_TEXT,
  MAX_COMMAND_UNITS,
  MAX_SELECTION_IDS,
  SelectMode,
  TargetKind,
} from "./render-interface.generated.ts";

export { KeyEdge, SelectMode, TargetKind };

/** The engine's command ids the page sends (rts/Sim/Units/CommandAI/Command.h). */
export const CommandId = {
  Stop: 0,
  Move: 10,
  Patrol: 15,
  Fight: 16,
  Attack: 20,
  AreaAttack: 21,
  Guard: 25,
  Repair: 40,
  LoadUnits: 75,
  UnloadUnits: 80,
  Reclaim: 90,
  ManualFire: 105,
  Restore: 110,
  Resurrect: 125,
  Capture: 130,
} as const;

/** The engine's command option bits (`Command::options`). */
export const CommandOption = {
  Meta: 4,
  RightButton: 16,
  Shift: 32,
  Ctrl: 64,
  Alt: 128,
} as const;

export interface ModifierKeys {
  shiftKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
}

/** The option bits of an order given with these keys held (and the right button, if so). */
export function optionsOf(keys: ModifierKeys, rightButton = false): number {
  return (
    (keys.metaKey ? CommandOption.Meta : 0) |
    (rightButton ? CommandOption.RightButton : 0) |
    (keys.shiftKey ? CommandOption.Shift : 0) |
    (keys.ctrlKey ? CommandOption.Ctrl : 0) |
    (keys.altKey ? CommandOption.Alt : 0)
  );
}

export interface CommandStatus {
  written: number;
  applied: number;
  refused: number;
  selectedCount: number;
  /** The command the last click gave; -1: none or refused. */
  clickCommand: number;
  /** Rises when the engine's selection changes (twice: odd while it is rewritten). */
  selectionSequence: number;
}

/** The last key press the engine applied: its message, its time and its bindings' actions. */
export interface KeyReport {
  message: number;
  micros: number;
  /** "command extra", in the bindings' order. */
  actions: string[];
}

type Edge = (typeof KeyEdge)[keyof typeof KeyEdge];

type Mode = (typeof SelectMode)[keyof typeof SelectMode];
type Target = (typeof TargetKind)[keyof typeof TargetKind];

/** What a click is on (a unit or a feature by id, or only the ground) and the ground point. */
export interface ClickTarget {
  kind: Target;
  id?: number;
  ground: readonly [number, number, number];
}

interface Message {
  kind: number;
  mode?: number;
  options?: number;
  commandId?: number;
  params?: readonly number[];
  unitIds?: readonly number[];
  target?: ClickTarget;
  scanCode?: number;
  text?: Uint8Array;
}

/** A key's actions as an action message's text: one per line, UTF-8. */
export function actionText(lines: readonly string[]): Uint8Array {
  if (lines.length === 0 || lines.some((l) => l === "" || l.includes("\n")))
    throw new Error("a text message carries one or more lines");
  const text = new TextEncoder().encode(lines.join("\n"));
  if (text.length > MAX_COMMAND_TEXT)
    throw new Error(`a text message carries at most ${MAX_COMMAND_TEXT} bytes of text`);
  return text;
}

/** A request to LuaUI's data source as a message's text: UTF-8, not empty. */
function requestText(text: string): Uint8Array {
  const bytes = new TextEncoder().encode(text);
  if (bytes.length === 0 || bytes.length > MAX_COMMAND_TEXT)
    throw new Error(`a request carries one to ${MAX_COMMAND_TEXT} bytes of text`);
  return bytes;
}

export class CommandChannel {
  private readonly u8: Uint8Array;
  private readonly u16: Uint16Array;
  private readonly u32: Uint32Array;
  private readonly i32: Int32Array;
  private readonly f32: Float32Array;

  // ringOffset: where the ring starts in `buffer` (4-byte aligned).
  constructor(buffer: ArrayBufferLike, ringOffset: number) {
    this.u8 = new Uint8Array(buffer, ringOffset, CommandRing.bytes);
    this.u16 = new Uint16Array(buffer, ringOffset, CommandRing.bytes / 2);
    this.u32 = new Uint32Array(buffer, ringOffset, CommandRing.bytes / 4);
    this.i32 = new Int32Array(buffer, ringOffset, CommandRing.bytes / 4);
    this.f32 = new Float32Array(buffer, ringOffset, CommandRing.bytes / 4);
  }

  status(): CommandStatus {
    return {
      written: Atomics.load(this.u32, CommandRing.written / 4),
      applied: Atomics.load(this.u32, CommandRing.applied / 4),
      refused: this.u32[CommandRing.refused / 4] as number,
      selectedCount: this.u32[CommandRing.selectedCount / 4] as number,
      clickCommand: this.i32[CommandRing.clickCommand / 4] as number,
      selectionSequence: Atomics.load(this.u32, CommandRing.selectionSequence / 4),
    };
  }

  /** The last key press the engine applied (message 0: none yet), or null while it is rewritten. */
  lastKey(): KeyReport | null {
    const before = Atomics.load(this.u32, CommandRing.keySequence / 4);
    if (before % 2 === 1) return null;
    const length = Math.min(this.u32[CommandRing.keyActionsLength / 4] as number, MAX_COMMAND_TEXT);
    const text = this.u8.slice(CommandRing.keyActions, CommandRing.keyActions + length);
    const report = {
      message: this.u32[CommandRing.keyMessage / 4] as number,
      micros: this.u32[CommandRing.keyMicros / 4] as number,
    };
    if (Atomics.load(this.u32, CommandRing.keySequence / 4) !== before) return null;
    const lines = new TextDecoder().decode(text).split("\n");
    return { ...report, actions: lines.filter((line) => line !== "") };
  }

  /** Whether the engine side has applied every message written. */
  settled(): boolean {
    const { written, applied } = this.status();
    return written === applied;
  }

  /**
   * The engine's selection (ascending ids, at most MAX_SELECTION_IDS), or null when the
   * engine side is rewriting it as it is read.
   */
  engineSelection(): number[] | null {
    const before = Atomics.load(this.u32, CommandRing.selectionSequence / 4);
    if (before % 2 === 1) return null;
    const count = Math.min(this.u32[CommandRing.selectedCount / 4] as number, MAX_SELECTION_IDS);
    const from = CommandRing.selectedUnits / 4;
    const ids = Array.from(this.u32.subarray(from, from + count));
    return Atomics.load(this.u32, CommandRing.selectionSequence / 4) === before ? ids : null;
  }

  /** Slots free for messages now. */
  room(): number {
    const { written, applied } = this.status();
    return COMMAND_SLOTS - ((written - applied) >>> 0);
  }

  /**
   * Changes the engine's selection by `unitIds`, in as many messages as it takes
   * (a set's later messages add). Returns false, writing nothing, when the ring
   * lacks room for them.
   */
  select(unitIds: readonly number[], mode: Mode = SelectMode.Set): boolean {
    const chunks = chunked(unitIds, MAX_COMMAND_UNITS);
    if (chunks.length > this.room()) return false;
    chunks.forEach((ids, i) => {
      const next = mode === SelectMode.Set && i > 0 ? SelectMode.Add : mode;
      this.write({ kind: CommandKind.Select, mode: next, unitIds: ids });
    });
    return true;
  }

  /** Gives the engine's selection an order; false when the ring is full. */
  order(commandId: number, params: readonly number[], options = 0): boolean {
    if (params.length > MAX_COMMAND_PARAMS)
      throw new Error(`an order carries at most ${MAX_COMMAND_PARAMS} parameters`);
    return this.writeIfRoom({ kind: CommandKind.Order, commandId, options, params });
  }

  /**
   * Runs a key's actions (BAR's action strings, in the key's binding order) as the engine runs
   * a key binding's, with the modifier keys of `options`; false when the ring is full.
   */
  action(lines: readonly string[], options = 0): boolean {
    const text = actionText(lines);
    return this.writeIfRoom({ kind: CommandKind.Action, options, text });
  }

  /**
   * Asks LuaUI's data source `text`; its answer comes back in the answer ring (AnswerChannel)
   * with `id`. The modifier keys of `options` are held while LuaUI answers. False when the ring
   * is full.
   */
  luaRequest(id: number, text: string, options = 0): boolean {
    return this.writeIfRoom({
      kind: CommandKind.LuaRequest,
      commandId: id,
      options,
      text: requestText(text),
    });
  }

  /**
   * A key of the page's keyboard (SDL's key and scan codes) going down, repeating or up, with the
   * modifier keys of `options`; the engine's key bindings resolve it. The message's sequence (the
   * engine's report of a press names it: lastKey), or 0 when the ring is full.
   */
  key(edge: Edge, keyCode: number, scanCode: number, options = 0): number {
    if (this.room() === 0) return 0;
    return this.write({ kind: CommandKind.Key, mode: edge, commandId: keyCode, options, scanCode });
  }

  /** A right click: the selection's default command on `target`; false when the ring is full. */
  defaultClick(target: ClickTarget, options = 0): boolean {
    return this.writeIfRoom({ kind: CommandKind.DefaultClick, options, target });
  }

  /**
   * Input for LuaUI's admitted panels (one event per line, for the UI bridge: ui-channel.ts);
   * false when the ring is full.
   */
  uiInput(lines: readonly string[]): boolean {
    return this.writeIfRoom({ kind: CommandKind.UiInput, text: actionText(lines) });
  }

  /** A click with `commandId` chosen, on `target`; false when the ring is full. */
  commandClick(commandId: number, target: ClickTarget, options = 0): boolean {
    return this.writeIfRoom({ kind: CommandKind.CommandClick, commandId, options, target });
  }

  private writeIfRoom(message: Message): boolean {
    if (this.room() === 0) return false;
    this.write(message);
    return true;
  }

  private write(message: Message): number {
    const sequence = (Atomics.load(this.u32, CommandRing.written / 4) + 1) >>> 0;
    const slot = CommandRing.messages + ((sequence - 1) % COMMAND_SLOTS) * CommandMessage.bytes;
    this.u8.fill(0, slot, slot + CommandMessage.bytes);
    this.u8[slot + CommandMessage.kind] = message.kind;
    this.writeOrder(slot, message);
    this.writeUnits(slot, message);
    this.writeTarget(slot, message);
    this.writeText(slot, message);
    if (message.scanCode !== undefined)
      this.u32[(slot + CommandMessage.targetId) / 4] = message.scanCode;
    Atomics.store(this.u32, (slot + CommandMessage.sequence) / 4, sequence);
    Atomics.store(this.u32, CommandRing.written / 4, sequence);
    return sequence;
  }

  private writeOrder(slot: number, message: Message): void {
    this.u8[slot + CommandMessage.options] = message.options ?? 0;
    this.i32[(slot + CommandMessage.commandId) / 4] = message.commandId ?? 0;
    const params = message.params ?? [];
    this.u8[slot + CommandMessage.paramCount] = params.length;
    this.f32.set(params, (slot + CommandMessage.params) / 4);
  }

  private writeUnits(slot: number, message: Message): void {
    this.u8[slot + CommandMessage.mode] = message.mode ?? 0;
    const ids = message.unitIds ?? [];
    this.u16[(slot + CommandMessage.unitCount) / 2] = ids.length;
    this.u32.set(ids, (slot + CommandMessage.unitIds) / 4);
  }

  private writeTarget(slot: number, message: Message): void {
    const target = message.target;
    if (!target) return;
    this.u8[slot + CommandMessage.targetKind] = target.kind;
    this.u32[(slot + CommandMessage.targetId) / 4] = target.id ?? 0;
    this.u8[slot + CommandMessage.paramCount] = 3;
    this.f32.set(target.ground, (slot + CommandMessage.params) / 4);
  }

  private writeText(slot: number, message: Message): void {
    const text = message.text ?? new Uint8Array();
    this.u16[(slot + CommandMessage.textLength) / 2] = text.length;
    this.u8.set(text, slot + CommandMessage.text);
  }
}

function chunked<T>(items: readonly T[], size: number): T[][] {
  if (items.length === 0) return [[]];
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size));
  return chunks;
}
