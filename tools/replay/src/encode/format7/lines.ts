// A few values that change together over some frames (a piece's place and turns), given in as few
// frames as straight lines between allow. Values are in steps, the smallest difference stored.

export interface Sample {
  t: number;
  values: Int32Array;
}

/** What does not change for longer than this rests: read back, it must not move either. */
export const REST = 4; // frames

/** By frame: whether the value is the one before it, in a rest. */
export function restsOf(course: Float64Array): Uint8Array {
  const out = new Uint8Array(course.length);
  for (let from = 0; from < course.length; ) {
    let to = from + 1;
    while (to < course.length && course[to] === course[from]) to++;
    if (to - from > REST) out.fill(1, from + 1, to);
    from = to;
  }
  return out;
}

/** One value's course, and what a line from a sample may do to it. */
class Course {
  readonly values: Float64Array;
  private readonly rests: Uint8Array;
  private readonly within: number;
  private from = 0; // the sample's value
  private low = -Infinity; // the slopes a line may still have
  private high = Infinity;

  constructor(values: Float64Array, within: number) {
    this.values = values;
    this.rests = restsOf(values);
    this.within = Math.max(0.5, within);
  }

  at(t: number): number {
    return Math.round(this.values[t] as number);
  }

  start(value: number): void {
    this.from = value;
    this.low = -Infinity;
    this.high = Infinity;
  }

  /** What rests has its own rounded value, not one that is merely near. */
  restsRight(t: number): boolean {
    return this.rests[t] !== 1 || this.at(t) === this.from;
  }

  keepRest(t: number): void {
    if (this.rests[t] === 1) this.narrow(0, 0);
  }

  reaches(t: number, frames: number): boolean {
    const slope = (this.at(t) - this.from) / frames;
    return slope >= this.low && slope <= this.high;
  }

  /** Whether some line passes near enough to this frame and all before it. */
  passes(t: number, frames: number): boolean {
    const away = (this.values[t] as number) - this.from;
    this.narrow((away - this.within) / frames, (away + this.within) / frames);
    return this.low <= this.high;
  }

  private narrow(low: number, high: number): void {
    this.low = Math.max(this.low, low);
    this.high = Math.min(this.high, high);
  }

  /** Whether the value can stay `value` from `t` to the end, where it must be the exact one's. */
  stays(t: number, value: number): boolean {
    for (let i = t + 1; i < this.values.length; i++) {
      if (Math.abs((this.values[i] as number) - value) > this.within) return false;
      if (this.rests[i] === 1 && this.at(i) !== value) return false;
    }
    return this.at(this.values.length - 1) === value;
  }
}

/** The samples of courses of one length, the first frame's among them. */
export function samplesOf(values: Float64Array[], within: number[]): Sample[] {
  const courses = values.map((v, k) => new Course(v, within[k] as number));
  const length = values[0]?.length ?? 0;
  const sampleAt = (t: number): Sample => ({ t, values: Int32Array.from(courses, (c) => c.at(t)) });
  let last = sampleAt(0);
  const out = [last];
  while (!courses.every((c, k) => c.stays(last.t, last.values[k] as number))) {
    last = sampleAt(farthest(courses, last, length));
    out.push(last);
  }
  return out;
}

/** The last frame a straight line from a sample may lead to. */
function farthest(courses: Course[], from: Sample, length: number): number {
  courses.forEach((c, k) => {
    c.start(from.values[k] as number);
  });
  let best = from.t + 1;
  for (let t = from.t + 1; t < length; t++) {
    const frames = t - from.t;
    if (!courses.every((c) => c.restsRight(t))) break;
    for (const c of courses) c.keepRest(t);
    if (courses.every((c) => c.reaches(t, frames))) best = t;
    if (!courses.every((c) => c.passes(t, frames))) break;
  }
  return best;
}
