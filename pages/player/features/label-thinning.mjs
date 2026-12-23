// Labels that would cover one another, such as metal spot values seen from far, are thinned:
// placed by `rank`, highest first, leaving out any that would overlap one already placed. A
// cluster of close spots then shows its highest value. Boxes are centred on `at`, null when off
// the picture.

export function overlaps(a, b, gap = 0) {
  return (
    Math.abs(a.at[0] - b.at[0]) * 2 < a.width + b.width + gap * 2 &&
    Math.abs(a.at[1] - b.at[1]) * 2 < a.height + b.height + gap * 2
  );
}

export function thinLabels(labels, gap = 0) {
  const shown = labels.map(() => false);
  const order = labels
    .map((_, i) => i)
    .filter((i) => labels[i].at !== null)
    .sort((a, b) => labels[b].rank - labels[a].rank || a - b);
  const placed = [];
  for (const i of order) {
    if (placed.some((p) => overlaps(p, labels[i], gap))) continue;
    placed.push(labels[i]);
    shown[i] = true;
  }
  return shown;
}

// The place nearest to the label's own, straight above or below it, where it covers none of the
// labels `placed`: its own where it covers none there.
export function clearOf(label, placed, gap = 0) {
  const [x, y] = label.at;
  const free = (row) => !placed.some((p) => overlaps(p, { ...label, at: [x, row] }, gap));
  const beside = placed
    .filter((p) => overlaps(p, { ...label, at: [x, p.at[1]] }, gap)) // those in its column
    .flatMap((p) => {
      const reach = (p.height + label.height) / 2 + gap;
      return [Math.floor(p.at[1] - reach), Math.ceil(p.at[1] + reach)];
    });
  const rows = [y, ...beside].sort((a, b) => Math.abs(a - y) - Math.abs(b - y));
  return [x, rows.find(free)];
}
