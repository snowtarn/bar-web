// Asks the browser to keep the site's storage when the device runs short of space, where it
// answers by itself: Chrome, Edge and Safari decide from how the site is used and show nothing.
// Firefox asks the person, which a game's start should not, so it is left alone.

const asksThePerson = (userAgent) => /\bfirefox\//i.test(userAgent);

export async function keepStorage({ storage, userAgent } = globalThis.navigator) {
  if (!storage?.persist || asksThePerson(userAgent)) return false;
  try {
    return await storage.persist();
  } catch {
    return false;
  }
}
