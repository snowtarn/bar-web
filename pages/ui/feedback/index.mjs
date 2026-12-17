// The feedback form wired to the site's endpoint. A page gives it the attachments it can offer.
//   const feedback = mountFeedback(root, {attachments(): [{key, label, text}], toast});
//   feedback.set(true)

import { destinationName, loadEndpoint } from "./endpoint.mjs";
import { sendReport } from "./send.mjs";
import { mountFeedbackView } from "./view.mjs";

const OFF = "This site does not take feedback yet.";

export function mountFeedback(root, { attachments, toast, storage, net = globalThis }) {
  const origin = () => net.location.origin;
  const endpoint = () => loadEndpoint(origin(), net);
  const submit = async (report) => {
    const address = await endpoint();
    return address === null ? { ok: false, message: OFF } : await sendReport(report, address, net);
  };
  const destination = async () => destinationName(await endpoint(), origin());
  return mountFeedbackView(root, { submit, attachments, destination, toast, storage });
}
