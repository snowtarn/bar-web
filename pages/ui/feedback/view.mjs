// The feedback dialog: a kind, a text, optional contact, and the attachments the page offers,
// each showing the exact text that would be sent. The draft is kept as it is typed, so closing
// the dialog by accident loses nothing.
//   const view = mountFeedbackView(root, {submit(report), attachments(), destination(): Promise<string>, toast(spec), storage?});
//   view.set(true)

import { track } from "../../usage/track.mjs";
import { bytes } from "../about-model.mjs";
import { element, tagEvent, tagTracked } from "../dom.mjs";
import { icon } from "../icons.mjs";
import { clearDraft, loadDraft, saveDraft } from "./draft.mjs";
import { KINDS, LIMITS, lengthOf } from "./limits.mjs";
import { buildReport, sendProblem } from "./report.mjs";

// The kinds as the form names them; the strings sent are the contract's (limits.mjs KINDS).
const KIND_LABELS = { request: "Feature", bug: "Bug" };
const KIND_HINTS = {
  request: "Something you would like to have",
  bug: "Something is broken or wrong",
};

function kindChoices(onPick) {
  const radios = KINDS.map((kind) => {
    const input = element("input", { type: "radio", name: "feedback-kind", value: kind });
    input.addEventListener("change", () => onPick(kind));
    return input;
  });
  const labels = radios.map((input, i) =>
    element("label", { title: KIND_HINTS[KINDS[i]] }, [
      input,
      element("span", { textContent: KIND_LABELS[KINDS[i]] }),
    ]),
  );
  const group = element("div", { className: "kinds", role: "radiogroup" }, labels);
  group.setAttribute("aria-label", "What kind of feedback");
  return { group, radios };
}

function field(label, control, hint) {
  return element("label", { className: "field" }, [
    element("span", { className: "label", textContent: label }),
    control,
    ...(hint ? [hint] : []),
  ]);
}

function attachmentRow({ key, label, text }, on, onTick) {
  const box = element("input", { type: "checkbox", checked: on });
  box.dataset.attachment = key;
  box.addEventListener("change", () => onTick(box.checked));
  return element("details", { className: "attachment" }, [
    element("summary", {}, [
      box,
      element("span", { className: "name", textContent: label }),
      element("span", {
        className: "size",
        textContent: bytes(new TextEncoder().encode(text).length),
      }),
    ]),
    element("pre", { textContent: text }),
  ]);
}

export function mountFeedbackView(root, { submit, attachments, destination, toast, storage }) {
  let draft = loadDraft(storage);
  let offered = [];
  let sending = false;
  const kinds = kindChoices((kind) => change({ kind }));
  const text = element("textarea", { rows: 4, className: "text", maxLength: 100000 });
  text.setAttribute("aria-required", "true");
  text.addEventListener("input", () => change({ text: text.value }));
  const count = element("span", { className: "count" });
  const contact = element("input", { type: "text", className: "contact", autocomplete: "off" });
  contact.placeholder = "An email or a name; only to ask you back";
  contact.addEventListener("input", () => change({ contact: contact.value }));
  const list = element("div", { className: "attachments" });
  const problem = element("div", { className: "problem", role: "alert" });
  const send = tagTracked(
    element("button", { type: "button", className: "send", textContent: "Send" }),
    "feedback",
  );
  const privacy = element("p", { className: "privacy", hidden: true });
  const close = tagEvent(
    element("button", { type: "button", className: "close", title: "Close (your text is kept)" }, [
      icon("close", 14),
    ]),
    "feedback",
    { step: "close", kind: "none" },
  );
  const body = element("div", { className: "body" }, [
    element("div", { className: "form" }, [
      kinds.group,
      field("What happened, or what would you like?", text, count),
      field("Contact (optional)", contact),
    ]),
    element("div", { className: "extras" }, [element("h4", { textContent: "Attach:" }), list]),
    problem,
  ]);
  const view = element("div", { id: "feedback", className: "ui", hidden: true, role: "dialog" }, [
    element("div", { className: "head" }, [element("h3", { textContent: "Send feedback" }), close]),
    body,
    element("div", { className: "foot" }, [privacy, send]),
  ]);
  view.setAttribute("aria-label", "Send feedback");
  root.append(view);

  const attached = () =>
    Object.fromEntries(offered.filter((a) => draft.attached[a.key]).map((a) => [a.key, a.text]));
  const report = () => buildReport(draft, attached());
  const showCount = () => {
    const n = lengthOf(text.value);
    count.textContent = `${n} of ${LIMITS.text}`;
    count.classList.toggle("over", n > LIMITS.text);
  };
  function change(part) {
    draft = { ...draft, ...part };
    saveDraft(draft, storage);
    showCount();
    problem.textContent = "";
  }
  const fill = () => {
    for (const radio of kinds.radios) radio.checked = radio.value === draft.kind;
    text.value = draft.text;
    contact.value = draft.contact;
    showCount();
    offered = attachments();
    list.replaceChildren(
      ...offered.map((a) =>
        attachmentRow(a, draft.attached[a.key], (on) =>
          change({ attached: { ...draft.attached, [a.key]: on } }),
        ),
      ),
    );
  };
  const showDestination = () =>
    destination().then(
      (name) => {
        privacy.hidden = name === "this site";
        privacy.textContent = privacy.hidden ? "" : `It goes to ${name}.`;
      },
      () => {},
    );
  async function press() {
    const wrong = sendProblem(report());
    if (wrong) {
      problem.textContent = wrong;
      return;
    }
    sending = true;
    send.disabled = true;
    send.textContent = "Sending…";
    const result = await submit(report());
    sending = false;
    send.disabled = false;
    send.textContent = "Send";
    result.ok ? sent() : toast({ kind: "error", text: result.message });
  }
  function sent() {
    track("feedback", { step: "send", kind: draft.kind });
    draft = clearDraft(draft, storage);
    toast({ text: "Thank you: your feedback was sent." });
    feedback.set(false);
  }
  const feedback = {
    element: view,
    get open() {
      return !view.hidden;
    },
    get draft() {
      return draft;
    },
    get sending() {
      return sending;
    },
    set(on) {
      view.hidden = !on;
      if (!on) return;
      fill();
      text.focus();
      showDestination();
    },
  };
  send.addEventListener("click", press);
  close.addEventListener("click", () => feedback.set(false));
  // Keys typed here must not reach the camera or the playback bar.
  for (const type of ["keydown", "keyup"])
    view.addEventListener(type, (e) => {
      e.stopPropagation();
      if (type === "keydown" && e.key === "Escape") feedback.set(false);
    });
  return feedback;
}
