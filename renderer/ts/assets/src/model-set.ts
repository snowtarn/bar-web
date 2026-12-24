// Models finer than the game's own (tools/model-levels), kept like a content store in a folder
// of their own: one list of what there is, in the asset lists' form.
import type { PreviewSource } from "./previews.ts";

/** Where the list is in that folder. */
export const MODEL_SET = "model-sets/ultra.json";

/** The path of a level's file in the list. */
export const levelPath = (file: string) => `levels/${file}`.toLowerCase();

/** The list: the models with their levels (the scene's LevelIndex), and every file they use. */
export interface ModelSet {
  models: Record<string, unknown>;
  files: PreviewSource[];
}
