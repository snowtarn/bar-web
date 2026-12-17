// Compares a frame read back from the GPU with a stored golden image (both RGBA
// or BGRA rows): the mean absolute difference per channel (0..255) and the share
// of pixels where some channel differs by more than DIFFERENT.

const DIFFERENT = 24;
export const TOLERANCE = { meanDifference: 1.5, differingShare: 0.005 };

// image: {bytes, width, height, bytesPerRow, bgra}; golden: {data (RGBA), width, height}.
export function compareImages(image, golden) {
  if (image.width !== golden.width || image.height !== golden.height)
    return { sizeMismatch: [image.width, image.height, golden.width, golden.height] };
  const [ri, bi] = image.bgra ? [2, 0] : [0, 2];
  let total = 0;
  let differing = 0;
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      const at = y * image.bytesPerRow + x * 4;
      const g = (y * golden.width + x) * 4;
      const d = [ri, 1, bi].map((c, k) => Math.abs(image.bytes[at + c] - golden.data[g + k]));
      total += d[0] + d[1] + d[2];
      if (Math.max(...d) > DIFFERENT) differing++;
    }
  }
  const pixels = image.width * image.height;
  return { meanDifference: total / (3 * pixels), differingShare: differing / pixels };
}

// tolerance: TOLERANCE, or a view's own (a view whose subject is small, as a health bar).
export function withinTolerance(comparison, tolerance = TOLERANCE) {
  return (
    !comparison.sizeMismatch &&
    comparison.meanDifference <= tolerance.meanDifference &&
    comparison.differingShare <= tolerance.differingShare
  );
}
