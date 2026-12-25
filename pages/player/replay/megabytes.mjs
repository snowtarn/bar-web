// Sizes as every page tells them, so that the question before a download and the loading screen
// name the same number.

const MB = 1e6;

export const megabytes = (bytes) => {
  const mb = bytes / MB;
  return mb < 10 ? mb.toFixed(1) : String(Math.round(mb));
};
