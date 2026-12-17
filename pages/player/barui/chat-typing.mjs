// Frees the camera keys (arrows, page up and down) for the chat input's cursor and history
// while BAR's chat is open.

export const NO_CAMERA_KEYS = Object.freeze({
  panLeft: [],
  panRight: [],
  panForward: [],
  panBack: [],
  turnLeft: [],
  turnRight: [],
  tiltUp: [],
  tiltDown: [],
  zoomIn: [],
  zoomOut: [],
});

export function createChatTyping(viewer) {
  let kept = null;
  return {
    set(typing) {
      if (typing && kept === null) {
        kept = viewer.cameraKeys;
        viewer.cameraKeys = NO_CAMERA_KEYS;
      } else if (!typing && kept !== null) {
        viewer.cameraKeys = kept;
        kept = null;
      }
    },
    typing: () => kept !== null,
  };
}
