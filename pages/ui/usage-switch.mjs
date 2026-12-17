// The usage statistics' switch in the settings panel. The viewer's settings panel has the same
// switch (player/ui/advanced.mjs).

import { element } from "./dom.mjs";

// Null when the site has no statistics.
export function usageSwitch(usage) {
  if (!usage?.config) return null;
  const box = element("input", {
    type: "checkbox",
    checked: usage.enabled,
    dataset: { usageSwitch: "" },
  });
  box.addEventListener("change", () => usage.setEnabled(box.checked));
  return element("label", { className: "usage-switch" }, [box, "Usage statistics"]);
}

export async function mountUsageSwitch(panel, usage) {
  await usage?.ready;
  const line = usageSwitch(usage);
  if (line) panel.append(line);
  return line;
}
