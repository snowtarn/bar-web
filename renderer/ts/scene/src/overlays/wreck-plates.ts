// The soft dark ground under wrecks and rocks, as BAR's Ground AO Plates Features GL4 widget has it
// (gui_ground_ao_plates_features_gl4.lua). The widget lays down a picture of each wreck; what shows
// of it beside the wreck is a soft edge, so here it is a rounded blob of the picture's size and
// softness (ground-blob.wgsl) and no file is read. The page says which wreck has which.
import type { FeatureDefInfo } from "../reader/records.ts";
import { PlateInstances } from "./ground-plates.ts";

/** A blob: half its sizes x and z, how far it fades out beyond them (elmos), how opaque it is, its middle. */
export type WreckPlate = readonly [
  halfX: number,
  halfZ: number,
  soft: number,
  opacity: number,
  middleX: number,
  middleZ: number,
];

/** By the name of the wreck's model, in lower case without folder and ending. */
export type WreckTable = Readonly<Record<string, WreckPlate>>;

const modelOf = (def: FeatureDefInfo) =>
  def.model
    .toLowerCase()
    .replace(/^.*[\\/]/, "")
    .replace(/\.s3o$/, "");

export class WreckPlates extends PlateInstances {
  private defs: readonly FeatureDefInfo[] = [];
  private table: WreckTable = {};

  setDefs(defs: readonly FeatureDefInfo[]): void {
    this.defs = defs;
    this.match();
  }

  /** The wrecks' blobs; none is drawn before. */
  setPlates(table: WreckTable): void {
    this.table = table;
    this.match();
  }

  private match(): void {
    this.plates = this.defs.map((def) => {
      const name = modelOf(def);
      if (!Object.hasOwn(this.table, name)) return null;
      const [x, z, soft, alpha, ...middle] = this.table[name] as WreckPlate;
      const rect = [x, z, soft, def.height];
      return { halfX: x + soft, halfZ: z + soft, alpha, middle, rect };
    });
  }
}
