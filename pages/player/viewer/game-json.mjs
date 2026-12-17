// A JSON file of the game's archives (e.g. BAR's language/en files), read once by the page.
//   readGameJson(read, path) -> its value, or null (no reader, no such file, or not JSON)

export async function readGameJson(read, path) {
  const bytes = read ? await read(path).catch(() => null) : null;
  if (!bytes) return null;
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
}
