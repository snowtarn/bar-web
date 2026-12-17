// The draft survives closing the dialog by accident, and a reload: it is kept
// on this device (the settings store) as the person types, and removed once sent.

import { remember, stored } from "../../shared/settings-store.mjs";
import { KINDS } from "./limits.mjs";

const KEY = "feedback-draft";

export const EMPTY = {
  kind: "request",
  text: "",
  contact: "",
  attached: { device: true, position: true, debug: false },
};

function asString(value) {
  return typeof value === "string" ? value : "";
}

function flags(value, fallback) {
  const given = typeof value === "object" && value !== null ? value : {};
  return Object.fromEntries(
    Object.entries(fallback).map(([key, on]) => [
      key,
      typeof given[key] === "boolean" ? given[key] : on,
    ]),
  );
}

// Anything missing or damaged is the empty draft's value.
export function loadDraft(storage) {
  try {
    const kept = JSON.parse(stored(KEY, storage) ?? "null") ?? {};
    return {
      kind: KINDS.includes(kept.kind) ? kept.kind : EMPTY.kind,
      text: asString(kept.text),
      contact: asString(kept.contact),
      attached: flags(kept.attached, EMPTY.attached),
    };
  } catch {
    return structuredClone(EMPTY);
  }
}

export function saveDraft(draft, storage) {
  remember(KEY, JSON.stringify(draft), storage);
}

// The kind and contact stay for the next report.
export function clearDraft(draft, storage) {
  const next = { ...draft, text: "" };
  saveDraft(next, storage);
  return next;
}
