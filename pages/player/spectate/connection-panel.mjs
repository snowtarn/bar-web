// The lobby page's connection line for testers: which relay it uses, whether it answers, and a
// form to change it. The form opens when the relay does not answer.

import { storedRelay, storeRelay } from "./relay-client.mjs";

export function connectionPanel(view, onChange) {
  const open = (editing) => {
    for (const field of view.fields) field.hidden = !editing;
    view.save.hidden = !editing;
    view.change.hidden = editing;
    if (editing) view.address.focus();
  };
  view.change.onclick = () => open(true);
  view.form.onsubmit = (event) => {
    event.preventDefault();
    try {
      const address = storeRelay(view.address.value);
      open(false);
      onChange(address);
    } catch (error) {
      view.state.textContent = error.message;
    }
  };
  return {
    show(address = storedRelay(), problem = null) {
      view.address.value = address;
      view.state.textContent = problem ?? `Relay at ${address}`;
      view.state.className = problem ? "problem" : "ok";
      if (problem) open(true);
    },
  };
}
