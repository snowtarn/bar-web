// Models finer than the game's own (tools/model-levels), published in the content store beside the
// recordings' files: one list of what there is, in the asset lists' form.
import type { PreviewSource } from "./previews.ts";

/** Where the list is in the content store. */
export const MODEL_SET = "model-sets/ultra.json";

/** The path of a level's file in the list. */
export const levelPath = (file: string) => `levels/${file}`.toLowerCase();

/** The list: the models with their levels (the scene's LevelIndex), and every file they use. */
export interface ModelSet {
  models: Record<string, unknown>;
  files: PreviewSource[];
}
