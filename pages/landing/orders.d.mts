// Types of orders.mjs, for TypeScript code that reuses it (tools/replay/src/index).
export interface Orderable {
  id: string;
  date?: string | null;
  uploaded?: string;
  map?: string;
  durationS?: number;
  teams?: readonly (readonly string[])[];
  interest?: number;
  measures?: { dpm?: number };
}

export type OrderName = "best" | "uploaded" | "played" | "duration" | "players" | "action" | "map";

export const ORDER_NAMES: OrderName[];
export const NO_INTEREST: number;
export const HALF_LIFE_DAYS: number;
export function bestKey(entry: Orderable): number;
export function playedAt(entry: Orderable): number;
export function uploadedAt(entry: Orderable): number;
export function playerCount(entry: Orderable): number;
export function compareValues(a: number | string, b: number | string): number;
export function compareIn(order: OrderName): (a: Orderable, b: Orderable) => number;
export function primaryOf(order: OrderName, entry: Orderable): number | string;
export function comparePrimary(order: OrderName, a: number | string, b: number | string): number;
export function searchTextOf(entry: Orderable): string;
