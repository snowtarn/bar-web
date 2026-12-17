// The catalogue as the table in docs/telemetry.md, so that what is documented is what the code
// can send. `node catalogue-doc.mjs` prints it.

import { GROUPS } from "./catalogue.mjs";

const typeText = (type) => (Array.isArray(type) ? type.join(" | ") : type);

// "length (int), ms (int)" for an entry's fields; "none" for an event without any.
export function fieldsText(fields) {
  const entries = Object.entries(fields).map(([key, type]) => `${key} (${typeText(type)})`);
  return entries.length > 0 ? entries.join(", ") : "none";
}

export function markdown() {
  const sections = Object.entries(GROUPS).map(([title, events]) => {
    const rows = Object.entries(events).map(
      ([name, { fields, when }]) => `| \`${name}\` | ${fieldsText(fields)} | ${when} |`,
    );
    return [`## ${title}`, "", "| Event | Fields | When |", "| --- | --- | --- |", ...rows].join(
      "\n",
    );
  });
  return `${sections.join("\n\n")}\n`;
}

if (import.meta.main) process.stdout.write(markdown());
