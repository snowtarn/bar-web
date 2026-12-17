// The renderer's standing request for one unit's details, and the answers
// to it. When time did not follow on (a seek), the request is asked
// again, and answers to the earlier one (from the time before) are not given
// out: the source answers afresh for the time now.
import type { UnitDetails } from "./team-records.ts";

/** What this uses of the block (InterfaceReader has it). */
export interface DetailsSource {
  requestDetails(unitId: number): number;
  readDetails(): UnitDetails | null;
}

export const NO_UNIT = 0xffffffff;

export class DetailsRequest {
  private readonly source: DetailsSource;
  private unitId = NO_UNIT;
  private sinceSequence = 0; // the request answers must answer, or a later one
  private following = false; // the standing request is the selection's (not a page's own)

  constructor(source: DetailsSource) {
    this.source = source;
  }

  /** The unit asked for (NO_UNIT: none). */
  get asked(): number {
    return this.unitId;
  }

  /** The sequence of the request an answer must answer (or a later one). */
  get since(): number {
    return this.sinceSequence;
  }

  /** Asks for unit `unitId`'s details (NO_UNIT: none); returns the request's sequence. */
  ask(unitId: number): number {
    this.following = false;
    this.unitId = unitId >>> 0;
    this.sinceSequence = this.source.requestDetails(this.unitId);
    return this.sinceSequence;
  }

  /** The latest answer to the standing request, or null (none yet, or being written). */
  answer(): UnitDetails | null {
    const answer = this.source.readDetails();
    return answer && answer.requestSequence >= this.sinceSequence ? answer : null;
  }

  /**
   * Once per drawn frame: one unit selected, its details are asked for and the
   * request left standing (the unit view shows them); none, the selection's
   * request is taken back and a page's own left standing; several, nothing changes.
   */
  follow(units: { readonly size: number; idAt(i: number): number }): void {
    if (units.size === 1) {
      const id = units.idAt(0) >>> 0;
      if (id !== this.unitId || !this.following) this.ask(id);
      this.following = true;
    } else if (units.size === 0 && this.following) {
      this.ask(NO_UNIT);
      this.following = false;
    }
  }

  /** Time did not follow on: the standing request is asked again. */
  restart(): void {
    if (this.unitId !== NO_UNIT) this.ask(this.unitId);
  }
}
