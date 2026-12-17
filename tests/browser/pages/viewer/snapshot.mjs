// A picture of a frame read back from the GPU, as a PNG data URL no wider than
// maxWidth (scaled down by the browser), for the page's result; at full size
// the pixels are exact.

function imageData(image) {
  const rgba = new Uint8ClampedArray(image.width * image.height * 4);
  const [ri, bi] = image.bgra ? [2, 0] : [0, 2];
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      const from = y * image.bytesPerRow + x * 4;
      const to = (y * image.width + x) * 4;
      rgba[to] = image.bytes[from + ri];
      rgba[to + 1] = image.bytes[from + 1];
      rgba[to + 2] = image.bytes[from + bi];
      rgba[to + 3] = 255;
    }
  }
  return new ImageData(rgba, image.width, image.height);
}

async function dataUrl(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:image/png;base64,${btoa(binary)}`;
}

export async function pngDataUrl(image, maxWidth) {
  const full = new OffscreenCanvas(image.width, image.height);
  full.getContext("2d").putImageData(imageData(image), 0, 0);
  const scale = Math.min(1, maxWidth / image.width);
  if (scale === 1) return dataUrl(await full.convertToBlob({ type: "image/png" })); // exact
  const width = Math.round(image.width * scale);
  const height = Math.round(image.height * scale);
  const small = new OffscreenCanvas(width, height);
  const context = small.getContext("2d");
  context.imageSmoothingQuality = "high";
  context.drawImage(full, 0, 0, width, height);
  return dataUrl(await small.convertToBlob({ type: "image/png" }));
}
