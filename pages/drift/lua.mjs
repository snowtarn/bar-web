// What the drift check reads from a Lua file's text. No parser: comments are removed, then
// names are matched, which is enough to compare two versions of the same files.

const COMMENT_OR_STRING =
  /--\[(=*)\[[\s\S]*?\]\1\]|--[^\n]*|\[(=*)\[[\s\S]*?\]\2\]|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g;
// WG.name or WG["name"]
const KEY = String.raw`\bWG(?:\.(\w+)|\[\s*["'](\w+)["']\s*\])`;

const all = (text, pattern) => new Set([...text.matchAll(pattern)].map((m) => m[1] ?? m[2]));

export const code = (text) =>
  text.replace(COMMENT_OR_STRING, (s) => (s.startsWith("--") ? " " : s));

export const glNames = (lua) => all(lua, /(?<![\w.:])gl\.(\w+)/g);

export const includes = (lua) => all(lua, /VFS\.Include\s*\(\s*["']([^"']+)["']/g);

export const wgKeys = (lua) => all(lua, new RegExp(KEY, "g"));

// Keys given a value other than nil, directly or by defining a member.
export const wgDefined = (lua) =>
  new Set([
    ...all(lua, new RegExp(String.raw`${KEY}(?:\.\w+)*\s*=(?!=)(?!\s*nil\b)`, "g")),
    ...all(lua, new RegExp(String.raw`\bfunction\s+${KEY}`, "g")),
  ]);

// "key.member" of every WG member read, directly or through a local alias of the key.
export function wgMembers(lua) {
  const found = new Set();
  for (const [, a, b, member] of lua.matchAll(new RegExp(String.raw`${KEY}\.(\w+)`, "g")))
    found.add(`${a ?? b}.${member}`);
  const aliases = lua.matchAll(
    new RegExp(String.raw`\blocal\s+(\w+)\s*=[^\n]*?${KEY}(?![.\[\w])`, "g"),
  );
  for (const [, alias, a, b] of aliases)
    for (const member of all(lua, new RegExp(String.raw`(?<![\w.])${alias}\.(\w+)`, "g")))
      found.add(`${a ?? b}.${member}`);
  return found;
}

export const definesMember = (lua, member) =>
  new RegExp(
    String.raw`\b${member}\s*=(?!=)(?!\s*nil\b)|\bfunction\s+[\w.:]*\.${member}\s*\(`,
  ).test(lua);

export const drawCallIns = (lua) => all(lua, /\bfunction\s+widget[.:](Draw\w+)/g);

export const offByDefault = (lua) => /\bGetInfo\b[\s\S]*?\benabled\s*=\s*false\b/.test(lua);

export const mentions = (lua, name) => new RegExp(String.raw`(?<!\w)${name}(?!\w)`).test(lua);

// The names of the recorder's supported gl functions, from record.lua's three tables.
export function supportedGl(recordLua) {
  const lua = code(recordLua);
  const block = (name) => {
    const found = new RegExp(String.raw`Record\.${name} = \{([\s\S]*?)\n?\}\n`).exec(lua);
    if (!found) throw new Error(`no Record.${name} in record.lua`);
    return found[1];
  };
  return new Set([
    ...all(`${block("SUPPORTED")}${block("QUERIES")}`, /"(\w+)"/g),
    ...all(block("NOTHING_IN_2D"), /(\w+)\s*=\s*\{/g),
  ]);
}
