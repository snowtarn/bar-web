// The cameras of the dump view, from its address: shot=NAME:KIND:ARGS, repeatable.
//   NAME:overview               the whole map from above
//   NAME:unit:ID:D[:YAW[:PITCH]] looking at unit ID from distance D (yaw, pitch in radians)
//   NAME:point:X:Z:D[:YAW[:PITCH]] looking at the ground at (X, Z), or the water over it
//   NAME:air:X:Y:Z:D[:YAW[:PITCH]] looking at the point (X, Y, Z), e.g. a projectile in flight

const DEFAULT_YAW = 0.6;
const DEFAULT_PITCH = 0.7;

function number(text, what) {
  const value = Number(text);
  if (!Number.isFinite(value)) throw new Error(`shot: ${what} is not a number: ${text}`);
  return value;
}

export function parseShot(text) {
  const [name, kind, ...args] = text.split(":");
  if (!name || !/^[A-Za-z0-9_-]+$/.test(name)) throw new Error(`shot: bad name in ${text}`);
  const angles = (from) => ({
    yaw: args[from] === undefined ? DEFAULT_YAW : number(args[from], "yaw"),
    pitch: args[from + 1] === undefined ? DEFAULT_PITCH : number(args[from + 1], "pitch"),
  });
  if (kind === "overview") return { name, kind };
  if (kind === "unit")
    return {
      name,
      kind,
      unit: number(args[0], "unit"),
      distance: number(args[1], "distance"),
      ...angles(2),
    };
  if (kind === "point")
    return {
      name,
      kind,
      x: number(args[0], "x"),
      z: number(args[1], "z"),
      distance: number(args[2], "distance"),
      ...angles(3),
    };
  if (kind === "air")
    return {
      name,
      kind,
      x: number(args[0], "x"),
      y: number(args[1], "y"),
      z: number(args[2], "z"),
      distance: number(args[3], "distance"),
      ...angles(4),
    };
  throw new Error(`shot: unknown kind in ${text}`);
}

export function parseShots(params) {
  return params.getAll("shot").map(parseShot);
}
