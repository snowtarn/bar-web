// What a page offers to attach to a report. Each attachment is the exact text the form shows
// and sends.

import { aboutSections, aboutText } from "../about-model.mjs";
import { clock } from "../clock.mjs";
import { deviceInfo } from "../device-info.mjs";

const fixed = (x) => Number(x.toFixed(1));

export function positionText({ frame, firstFrame, perSecond, camera, link }) {
  const lines = [
    `Position: frame ${frame}, ${clock(frame - firstFrame, perSecond)} into the replay`,
  ];
  if (camera) {
    const { x, z, distance, yaw, pitch } = camera;
    lines.push(
      `Camera: x ${fixed(x)}, z ${fixed(z)}, distance ${fixed(distance)}, yaw ${fixed(yaw)}, pitch ${fixed(pitch)}`,
    );
  }
  lines.push(`Link: ${link}`);
  return lines.join("\n");
}

// Each part is a text, or empty or absent when there is none.
export function attachmentList({ device, position, debug }) {
  return [
    device && { key: "device", label: "Device and replay information", text: device },
    position && { key: "position", label: "Play position and camera", text: position },
    debug && { key: "debug", label: "Debug log, last lines", text: debug },
  ].filter(Boolean);
}

// `camera()` returns the pose or null, `link()` the address of this moment.
export function pageAttachments({ snapshot, transport, camera, link, debug }) {
  return attachmentList({
    device: aboutText(aboutSections(snapshot())),
    position: positionText({
      frame: transport.frame(),
      firstFrame: transport.first,
      perSecond: transport.perSecond,
      camera: camera(),
      link: link(),
    }),
    debug: debug(),
  });
}

export function deviceAttachments(env) {
  const device = aboutText(aboutSections({ device: deviceInfo(env, null, null) }));
  return attachmentList({ device });
}
