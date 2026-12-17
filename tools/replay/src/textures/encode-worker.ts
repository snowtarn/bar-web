// One encoding process of EncodePool: encodes each image it is sent with the
// encoders given as its argument (JSON) and sends back the blocks and, if
// asked, the squared errors of the blocks decoded again against the image.
// A process of its own, not a thread: starting an encoder from a small
// process is cheap, from a large one it costs tens of milliseconds of system time.
import { encodeImage, type ImageJob } from "./encode-job.ts";
import type { Encoders } from "./encoders.ts";

const enc = JSON.parse(process.argv[2] as string) as Encoders;

process.on("message", (job: ImageJob) => {
  process.send?.(encodeImage(enc, job));
});
