// The viewer holds one list each of range rings, ghosts and minimap shapes, which several
// features fill: a layer keeps each feature's items by name and gives the viewer all of them.

function createLayer(show) {
  const layers = new Map();
  const apply = () => show([...layers.values()].flat());
  return {
    set(name, items) {
      layers.set(name, items);
      apply();
    },
    clear(name) {
      layers.delete(name);
      apply();
    },
  };
}

export const createRingLayer = (viewer) => createLayer((rings) => viewer.setRangeRings(rings));

export const createGhostLayer = (viewer) => createLayer((ghosts) => viewer.setGhosts(ghosts));

export const createShapeLayer = (viewer) =>
  createLayer((shapes) => viewer.setMinimapShapes(shapes));
