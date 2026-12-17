// How long a page's last load took on this device, to the first frame; the loading screen
// shows it as the time to expect (loading.mjs). Kept per page path.

const PREFIX = "bar-web.load-ms:";

export function loadMemory(storage, key) {
  const name = `${PREFIX}${key}`;
  return {
    last() {
      try {
        const ms = Number(storage?.getItem(name));
        return ms > 0 ? ms : null;
      } catch {
        return null;
      }
    },
    keep(ms) {
      try {
        storage?.setItem(name, String(Math.round(ms)));
      } catch {
        // a browser that keeps nothing: no time to expect next time
      }
    },
  };
}
