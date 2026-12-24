// Films of placed explosions (film=FRAMES): the first shot, a picture for each simulation frame, one film
// for each of the looks in try=, as raw H.264 in base64 (30 pictures a second).

import { withCandidatesOn } from "./candidates.mjs";

const FPS = 30;
const CODEC = "avc1.640034"; // High profile, level 5.2
const BITS_PER_SECOND = 24e6;

export async function filmBlasts(viewer, blasts, tries, length, frames) {
  const films = tries.map((names) => ({ names, ...startFilm(viewer.canvas) }));
  for (let age = 0; age < length; age++) {
    await blasts.goTo(age);
    for (const film of films)
      await withCandidatesOn(viewer, film.names, async () => {
        await frames(3);
        film.add(age);
      });
  }
  return Promise.all(
    films.map(async ({ names, end }) => ({ on: names.join("+"), h264: await end() })),
  );
}

function startFilm(canvas) {
  const chunks = [];
  let failure = null;
  const encoder = new VideoEncoder({
    output(chunk) {
      const bytes = new Uint8Array(chunk.byteLength);
      chunk.copyTo(bytes);
      chunks.push(bytes);
    },
    error(e) {
      failure = e;
    },
  });
  encoder.configure({
    codec: CODEC,
    width: canvas.width,
    height: canvas.height,
    bitrate: BITS_PER_SECOND,
    framerate: FPS,
    avc: { format: "annexb" },
  });
  return {
    add(age) {
      if (failure) throw failure;
      const frame = new VideoFrame(canvas, { timestamp: (age * 1e6) / FPS });
      encoder.encode(frame, { keyFrame: age % FPS === 0 });
      frame.close();
    },
    async end() {
      await encoder.flush();
      return (await new Blob(chunks).bytes()).toBase64();
    },
  };
}
