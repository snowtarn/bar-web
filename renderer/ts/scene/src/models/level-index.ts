// The models that have levels of detail, as tools/model-levels lists them.

export interface LevelIndex {
  /** By the model's path in the game, lower case ("objects3d/units/corak.s3o"). */
  models: Record<string, LevelledModel>;
}

export interface LevelledModel {
  /** Texture file names as a model file has them. */
  textures: readonly [string, string];
  /** Up to how many pixels per elmo its textures' previews are as sharp as the screen. */
  previewUntil: number;
  /** Finest first. */
  levels: readonly LevelEntry[];
}

export interface LevelEntry {
  file: string;
  /** How far it is off the full model at most, elmos. */
  error: number;
  triangles: number;
  /** As downloaded. */
  bytes: number;
}
