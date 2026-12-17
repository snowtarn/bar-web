// A battle's dialog before joining it: map, facts, the ways in, and a password field when needed.

import { element } from "../../ui/dom.mjs";
import { roomFacts } from "./battle-list.mjs";
import { mountMinimap, pictureOf } from "./room-minimap.mjs";

export function mountRoomView(dialog, { thumbs }) {
  const title = element("h2", { id: "room-view-title" });
  const map = element("div", { className: "room-view-map" });
  const facts = element("dl", { className: "room-view-facts" });
  const buttons = element("div", { className: "room-view-actions" });
  const password = element("input", {
    type: "password",
    autocomplete: "off",
    placeholder: "The room's password",
  });
  const asked = element("label", { className: "room-view-password" }, [
    element("span", { textContent: "Password" }),
    password,
  ]);
  dialog.setAttribute("aria-labelledby", title.id);
  dialog.replaceChildren(
    title,
    element("div", { className: "room-view-body" }, [map, facts]),
    asked,
    buttons,
  );
  const minimap = mountMinimap(map, (name) => pictureOf(name, { thumbs }));
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close(); // backdrop click
  });

  const open = (battle, actions, elapsed = 0) => {
    title.textContent = battle.title;
    minimap.update(battle.map, []);
    facts.replaceChildren(...roomFacts(battle, elapsed).flatMap(factElements));
    const needed = asksPassword(battle);
    asked.hidden = !needed;
    password.value = "";
    const given = (run) => () => {
      const pw = passwordGiven(needed, password.value);
      if (pw === null) return password.focus();
      dialog.close();
      run(pw);
    };
    password.onkeydown = (event) => {
      if (event.key === "Enter" && actions[0]) given(actions[0].run)();
    };
    buttons.replaceChildren(
      ...actions.map((action) => actionButton({ ...action, run: given(action.run) })),
      actionButton({ text: "Close", quiet: true, run: () => dialog.close() }),
    );
    dialog.showModal();
    (needed ? password : buttons.firstChild)?.focus();
  };
  return { open };
}

export const asksPassword = (battle) => battle.passworded === true && battle.ours !== true;

// undefined when no password is asked, null while a needed one is missing.
export function passwordGiven(needed, typed) {
  if (!needed) return undefined;
  return typed || null;
}

function factElements([label, text]) {
  return [element("dt", { textContent: label }), element("dd", { textContent: text })];
}

function actionButton({ text, run, quiet = false }) {
  const b = element("button", {
    type: "button",
    textContent: text,
    className: quiet ? "quiet" : "",
  });
  b.onclick = run;
  return b;
}
