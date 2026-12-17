// The report that is sent, and the one rule for what a valid report is: the form and the dev
// server's endpoint both check with `reportProblem`.
//   {format: "bar-feedback", version: 1, kind, text, contact?, attachments?: {device?, position?, debug?}}

import { ATTACHMENT_KEYS, FORMAT, KINDS, LIMITS, VERSION, validString } from "./limits.mjs";

const FIELDS = ["format", "version", "kind", "text", "contact", "attachments"];

function isPlainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function unknownKey(object, allowed) {
  return Object.keys(object).find((key) => !allowed.includes(key));
}

function attachmentsProblem(attachments) {
  if (!isPlainObject(attachments)) return "attachments must be an object";
  const extra = unknownKey(attachments, ATTACHMENT_KEYS);
  if (extra !== undefined) return `unknown attachment: ${extra}`;
  for (const [key, value] of Object.entries(attachments))
    if (!validString(value, LIMITS.attachments[key], 1)) return `attachment ${key} is not valid`;
  return null;
}

function textProblem(report) {
  if (!validString(report.text, LIMITS.text, 1) || report.text.trim() === "")
    return "text must be 1 to 5000 characters";
  if ("contact" in report && !validString(report.contact, LIMITS.contact, 1))
    return "contact must be 1 to 200 characters, or left out";
  return null;
}

// `report` is any parsed JSON.
export function reportProblem(report) {
  if (!isPlainObject(report)) return "the report must be an object";
  const extra = unknownKey(report, FIELDS);
  if (extra !== undefined) return `unknown field: ${extra}`;
  if (report.format !== FORMAT || report.version !== VERSION) return "unknown format or version";
  if (!KINDS.includes(report.kind)) return `kind must be one of ${KINDS.join(", ")}`;
  return (
    textProblem(report) ?? ("attachments" in report ? attachmentsProblem(report.attachments) : null)
  );
}

// `attached`: only the attachments the user chose, as the form shows them.
export function buildReport({ kind, text, contact }, attached = {}) {
  const trimmed = contact.trim();
  const chosen = Object.entries(attached).filter(([, value]) => value);
  return {
    format: FORMAT,
    version: VERSION,
    kind,
    text: text.trim(),
    ...(trimmed ? { contact: trimmed } : {}),
    ...(chosen.length > 0 ? { attachments: Object.fromEntries(chosen) } : {}),
  };
}

export function bodyOf(report) {
  const json = JSON.stringify(report);
  return { json, bytes: new TextEncoder().encode(json).length };
}

// In words for the person writing it, or null.
export function sendProblem(report) {
  if (report.text.length === 0) return "Write what happened or what you would like first.";
  if (bodyOf(report).bytes > LIMITS.bodyBytes)
    return "The report is too large: leave out an attachment.";
  return reportProblem(report);
}
