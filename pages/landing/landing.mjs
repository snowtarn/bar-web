// The landing page (docs/interface-guide.md): the paged replay list streamed as the visitor
// scrolls, search and filters kept in the address, and fetching ahead for the watch page.
// Parameters: filter.mjs, shared/page-addresses.mjs, and replay=LINK for a link in the search bar.

import { conversionsPath, readConversion } from "../shared/conversions.mjs";
import { startFrame } from "../shared/curated-starts.mjs";
import { storesFor } from "../shared/data-sources.mjs";
import { firstFiles } from "../shared/first-files.mjs";
import { AddressRefused } from "../shared/own-address.mjs";
import {
  engineHref,
  fromIndex,
  pageAddress,
  pagesOf,
  watchHref,
} from "../shared/page-addresses.mjs";
import { replayId } from "../shared/replay-id.mjs";
import { findConverted, findMirrored, findRecorded } from "../shared/replay-lookup.mjs";
import { readSite } from "../shared/site-config.mjs";
import { engineVersions } from "../shared/site-engines.mjs";
import { sparesLink } from "../shared/spare-link.mjs";
import { browserStorage } from "../shared/storage.mjs";
import { keepOrder } from "../shared/watch-order.mjs";
import { element, setFlag, tagEvent } from "../ui/dom.mjs";
import { engineChoice, engineDevice, engineMissing } from "../ui/engine-support.mjs";
import { icon } from "../ui/icons.mjs";
import { layoutOf } from "../ui/layout.mjs";
import { mountDeviceFeedback } from "../ui/page-feedback.mjs";
import { clearProblem, showProblem } from "../ui/problem.mjs";
import { ACTIONS, isMissing, isRetryable, PROBLEMS } from "../ui/problems.mjs";
import { withRetries } from "../ui/retry.mjs";
import { mountSiteFoot } from "../ui/site-foot.mjs";
import { mountSiteNav } from "../ui/site-nav.mjs";
import { mountThreadSetting } from "../ui/thread-setting.mjs";
import { track, trackUiReady } from "../usage/track.mjs";
import { engineOffered, number, sourceHref } from "./addresses.mjs";
import { createAhead, upTo } from "./ahead.mjs";
import { card } from "./cards.mjs";
import { enhanceRequests, requestStates } from "./enhance-requests.mjs";
import {
  activeChoices,
  clearChoices,
  countLine,
  DEFAULT_SORT,
  filterChips,
  LENGTHS,
  offeredSorts,
  passesAll,
  readFilters,
  SINCE,
  SIZES,
  SORTS,
  tagChoices,
  tagList,
  tagText,
  WITHOUT_COUNTS_SORT,
  writeFilters,
} from "./filter.mjs";
import { closeIntro, introClosed, rememberClosed } from "./intro.mjs";
import { linkAction, listedEntry, searchAtStart, splitSearch } from "./link-box.mjs";
import { convertingParts, convertParts, failedParts, submittedParts } from "./link-convert.mjs";
import {
  countOf,
  loadLists,
  pageFetcher,
  tagsOf,
  withRepeats,
  withSearchText,
} from "./list-source.mjs";
import { takeUpTo, viewStream } from "./list-stream.mjs";
import { openedAs } from "./opened.mjs";
import { mountOrderMenu } from "./order-menu.mjs";
import { previewFiles } from "./preview-files.mjs";
import { mountSubmitBox } from "./submit-box.mjs";
import { mountTagCombo } from "./tag-combo.mjs";
import { startPictures } from "./thumbs.mjs";
import { addViewCounts, readViews } from "./views.mjs";

function idOf(link) {
  try {
    return replayId(link);
  } catch {
    return null;
  }
}

const LIST_STEP = 24; // cards added at a time
// Batches added by scrolling alone before "More" must be pressed, so the page's foot is reachable.
const AUTO_STEPS = 5;
const NEAR_END_PX = 900; // how close to the list's end scrolling adds the next cards
const AHEAD_AFTER_MS = 300; // the list draws before anything is fetched ahead
const PHONE_AHEAD_BYTES = 1_500_000; // the likely replays' files fetched ahead on a phone
const LIKELY = 3; // the top replays fetched ahead before anyone points at one
const SAVE_AFTER_MS = 200; // the list's place is saved this long after scrolling stops
// The watch page's code, relative to it. A built site hands over its hashed bundles (build-site.ts).
const WATCH_CODE = globalThis.SITE_WATCH_CODE ?? [
  "watch.mjs",
  "early-fetch.mjs",
  "player-worker.js",
  "../viewer/hud.css",
  "../../ui/ui.css",
  "../ui/interface.css",
];

const $ = (id) => document.getElementById(id);

function applyLayout() {
  const coarse = matchMedia("(pointer: coarse)").matches;
  const layout = layoutOf({ width: innerWidth, height: innerHeight, coarse });
  setFlag("layout", layout);
  return layout;
}

function endSkeleton() {
  $("skeleton")?.remove();
}

function showWaiting(ms) {
  endSkeleton();
  $("status").hidden = false;
  $("status").textContent = `The replay list did not load; trying again in ${ms / 1000} s…`;
}

function listProblem(error) {
  if (!navigator.onLine) return PROBLEMS.offline("The replay list");
  return isMissing(error) || error?.wrongFormat
    ? PROBLEMS.listMissing()
    : PROBLEMS.listFailed(error);
}

// Retries with back-off (ui/retry.mjs) until a head loads, and again once back online.
// Resolves once a head is there.
function listShown(urls, fetchPage) {
  return new Promise((resolve) => {
    const attempt = async () => {
      clearProblem($("problem"));
      $("status").hidden = false;
      $("status").textContent = "Loading the replay list…";
      try {
        resolve(
          await withRetries(() => sourceLists(urls, fetchPage), {
            retryable: isRetryable,
            onWait: showWaiting,
          }),
        );
        $("status").hidden = true;
      } catch (error) {
        $("status").hidden = true;
        endSkeleton();
        const actions = [{ label: ACTIONS.retry, run: attempt }];
        showProblem($("problem"), { ...listProblem(error), actions });
        if (!navigator.onLine) addEventListener("online", attempt, { once: true });
      }
    };
    attempt();
  });
}

const sourceLists = async (urls, fetchPage, options) =>
  withRepeats(await loadLists(urls, options), fetchPage);

// Fetched only when the visitor asks for replays without a recording.
async function withEngineList(state) {
  if (!state.engine || !state.filters.all || state.lists.engine) return;
  state.engineFailed = false;
  try {
    state.lists.engine = await withRetries(
      () => sourceLists(state.pages.engineLists, state.fetchPage),
      { retryable: isRetryable },
    );
  } catch {
    state.engineFailed = true;
  }
  listOptions(listsOf(state), state.filters);
  setChoices(state.filters);
}

const listsOf = (state) =>
  state.filters.all && state.lists.engine
    ? [...state.lists.recorded, ...state.lists.engine]
    : state.lists.recorded;

function options(select, choices, any) {
  select.replaceChildren(
    element("option", { value: "" }, [any]),
    ...Object.entries(choices).map(([value, label]) => element("option", { value }, [label])),
  );
}

let tagCombo = null;

function listOptions(lists, filters) {
  tagCombo.setChoices(tagChoices(tagsOf(lists), filters.tag));
}

const SELECTS = ["size", "len", "since"]; // the filter panel's lists

const pickedTags = () => tagText(tagCombo.get());

function setChoices(filters) {
  for (const key of SELECTS) $(key).value = filters[key];
  tagCombo.set(tagList(filters.tag));
  $("all").checked = filters.all;
}

// `changed(filters)` runs on every change, "Clear filters" included.
function mountFilters(filters, lists, changed, sorts) {
  tagCombo = mountTagCombo($("tags"), () => changed(read()));
  options($("size"), SIZES, "Any team size");
  options($("len"), LENGTHS, "Any length");
  options($("since"), SINCE, "Any time");
  listOptions(lists, filters);
  setChoices(filters);
  let sort = filters.sort;
  const read = () => ({
    ...Object.fromEntries(SELECTS.map((k) => [k, $(k).value])),
    sort,
    q: splitSearch($("q").value).q,
    tag: pickedTags(),
    all: $("all").checked,
  });
  const order = mountOrderMenu(
    $("sort-toggle"),
    $("sort-menu"),
    (chosen) => {
      sort = chosen;
      changed(read());
    },
    sorts,
  );
  order.set(sort);
  for (const id of ["filters", "q"]) $(id).addEventListener("input", () => changed(read()));
  $("filters").addEventListener("submit", (event) => event.preventDefault());
  for (const id of ["filters-clear", "filters-reset"])
    $(id).addEventListener("click", () => {
      setChoices(clearChoices(read()));
      changed(read());
    });
  return order;
}

// A chosen filter beside the count, a link to the list without it.
function filterChip({ text, note, href }) {
  const says = `Stop filtering by ${text}`;
  const dataset = { event: "filter", eventItem: "clear" };
  return element("a", { className: "tag active", href, title: says, "aria-label": says, dataset }, [
    element("span", {}, [
      text,
      ...(note ? [element("span", { className: "touch-note" }, [note])] : []),
    ]),
    icon("close", 12),
  ]);
}

// Drawn after the address is written, which the chips' links are made from.
function showFilterChips(filters) {
  $("filter-chips").replaceChildren(...filterChips(filters, location.href).map(filterChip));
}

const choiceOf = (offered) => engineChoice(offered, engineMissing(engineDevice()));

function mountEngineChoice(offered) {
  const choice = choiceOf(offered);
  const label = $("all").closest("label");
  label.hidden = choice.hidden;
  label.title = choice.title;
  $("all").disabled = choice.disabled;
  $("all-label").textContent = choice.label;
}

// A modal dialog, so focus, Escape and the return of focus come from the browser.
function mountFilterIcon() {
  const button = $("filters-toggle");
  const dialog = $("filters");
  button.prepend(icon("filter", 18));
  const show = () => {
    button.setAttribute("aria-expanded", String(dialog.open));
    button.classList.toggle("open", dialog.open);
  };
  const set = (open) => {
    if (open && !dialog.open) {
      dialog.showModal();
      track("panel", { item: "filters", open: true });
    }
    if (!open && dialog.open) dialog.close();
    show();
  };
  button.addEventListener("click", () => set(!dialog.open));
  $("filters-done").addEventListener("click", () => set(false));
  dialog.addEventListener("click", (event) => event.target === dialog && set(false));
  dialog.addEventListener("close", () => {
    show();
    track("panel", { item: "filters", open: false });
  });
  show();
}

function markFilters(filters) {
  const chosen = activeChoices(filters);
  const button = $("filters-toggle");
  button.classList.toggle("active", chosen > 0);
  button.title = chosen > 0 ? `Filters: ${chosen} chosen` : "Filters";
  button.querySelector(".sr").textContent = button.title;
  $("filters-count").textContent = String(chosen);
  $("filters-count").hidden = chosen === 0;
  $("filters-clear").hidden = chosen === 0;
}

function renderState(state) {
  const { view } = state;
  const filtered = !passesAll(state.filters);
  const total = countOf(listsOf(state));
  $("count").textContent = countLine({
    shown: view.shown.length,
    done: view.done,
    total,
    filtered,
  });
  $("more").hidden = view.done;
  $("more").disabled = view.loading;
  $("more").textContent = view.loading ? "Loading…" : "More";
  $("list").setAttribute("aria-busy", String(view.loading));
  $("empty").hidden = !(view.done && view.shown.length === 0);
  $("engine-note").hidden = !(state.engineFailed && state.filters.all);
  $("more-failed").hidden = !view.failed;
  const looking = filtered && view.loading && view.stream.looked > 0;
  $("looked").hidden = !looking;
  $("looked").textContent = looking
    ? `Looked through ${number(view.stream.looked)} of ${number(view.stream.total)} replays…`
    : "";
  markFilters(state.filters);
}

// `via`: where its replay is opened from, for the usage event (opened.mjs).
function drawnCard(state, entry, via) {
  const missing = engineMissing(engineDevice());
  const { views, versions } = state;
  return card(entry, state.pages, state.now, {
    missing,
    here: location.href,
    views,
    versions,
    via,
  });
}

// aria-setsize is -1 until the view's end is known.
function appendCards(state, entries) {
  const first = state.view.shown.length;
  const cards = entries.map((e, i) => {
    const c = drawnCard(state, e);
    c.setAttribute("aria-posinset", String(first + i + 1));
    return c;
  });
  $("list").append(...cards);
  if (cards.length > 0) trackUiReady();
  startPictures(cards, { first: first === 0 });
  state.view.shown.push(...entries);
  const size = state.view.done ? String(state.view.shown.length) : "-1";
  for (const c of $("list").children) c.setAttribute("aria-setsize", size);
}

// A page the head named that is gone means the head was stale: reopen from a fresh head.
async function showMore(state, n = LIST_STEP) {
  const { view } = state;
  if (view.loading || view.done) return;
  view.loading = true;
  view.failed = false;
  renderState(state);
  const timer = setInterval(() => renderState(state), 250); // "looked through…" while it scans
  try {
    const entries = await takeUpTo(view.stream, n);
    if (state.view !== view) return; // a newer view replaced this one
    view.done = entries.length < n;
    appendCards(state, entries);
    requestAnimationFrame(() => keepFilling(state)); // the list's end may still be near
  } catch (error) {
    if (state.view !== view) return;
    if (isMissing(error)) return reopen(state, view.shown.length);
    view.failed = true;
  } finally {
    clearInterval(timer);
    endSkeleton();
    view.loading = false;
    if (state.view === view) renderState(state);
  }
}

function sortOf(state) {
  const sort = SORTS[state.filters.sort] ?? SORTS[DEFAULT_SORT];
  return sort.watched ? { ...sort, counts: state.views } : sort;
}

async function openView(state, n = LIST_STEP) {
  const lists = listsOf(state);
  if (state.filters.q) await Promise.all(lists.map((list) => withSearchText(list, state.pages)));
  const sort = sortOf(state);
  const stream = viewStream(lists, state.filters, sort, state.now, state.fetchPage);
  state.view = { stream, shown: [], done: false, loading: false, failed: false };
  state.autoSteps = AUTO_STEPS;
  $("list").replaceChildren();
  await showMore(state, n);
}

async function reopen(state, shown) {
  const reload = { reload: true };
  state.lists.recorded = await sourceLists(state.pages.lists, state.fetchPage, reload);
  if (state.lists.engine)
    state.lists.engine = await sourceLists(state.pages.engineLists, state.fetchPage, reload);
  await openView(state, Math.max(LIST_STEP, shown));
}

function nearEnd() {
  const more = $("more");
  return !more.hidden && more.getBoundingClientRect().top < innerHeight + NEAR_END_PX;
}

// One filling at a time. A running showMore calls this again when done.
async function keepFilling(state) {
  if (state.filling) return;
  state.filling = true;
  const canAdd = ({ view }) => !view.done && !view.failed && !view.loading;
  try {
    while (state.autoSteps > 0 && canAdd(state) && nearEnd()) {
      state.autoSteps--;
      await showMore(state);
    }
  } finally {
    state.filling = false;
  }
}

// Pressing "More" allows AUTO_STEPS scroll batches again.
function mountFeed(state) {
  const near = new IntersectionObserver(
    (seen) => {
      if (seen.some((s) => s.isIntersecting)) keepFilling(state);
    },
    { rootMargin: `${NEAR_END_PX}px 0px` },
  );
  near.observe($("more"));
  $("more").addEventListener("click", () => {
    state.autoSteps = AUTO_STEPS;
    showMore(state);
  });
  $("more-retry").addEventListener("click", () => showMore(state));
}

// The view's place lives in the history entry's state, so coming back from a replay finds it.
const placeKey = () => location.search;

function savePlace(state) {
  const place = { key: placeKey(), shown: state.view.shown.length, y: Math.round(scrollY) };
  history.replaceState({ ...history.state, place }, "");
}

// Not saved on leaving: by then a phone's browser may have moved the page (Chromium phone emulation).
function mountPlaceSaving(state) {
  let timer = 0;
  addEventListener("scroll", () => {
    clearTimeout(timer);
    timer = setTimeout(() => savePlace(state), SAVE_AFTER_MS);
  });
  $("list").addEventListener("click", () => savePlace(state), { capture: true });
}

// The list as the visitor sees it, for the next replay at the end of the one opened (a click, or
// the middle button's, which opens a new tab).
function mountOrderKeeping(state) {
  const keep = (event) => {
    const id = event.target.closest?.("[data-event-replay]")?.dataset.eventReplay;
    if (id) keepOrder(state.view.shown, id);
  };
  for (const type of ["click", "auxclick"]) $("list").addEventListener(type, keep);
}

function savedPlace() {
  const place = history.state?.place;
  return place && place.key === placeKey() ? place : null;
}

// Nothing with save-data or on a 2G link, a little on a phone's mobile data, else all. A chosen
// replay is whole.
function capOf(state, chosen) {
  if (sparesLink()) return 0;
  if (chosen) return Number.POSITIVE_INFINITY;
  return state.layout === "phone" ? PHONE_AHEAD_BYTES : Number.POSITIVE_INFINITY;
}

const watchCode = (state) =>
  WATCH_CODE.map((path) => ({ url: new URL(path, state.pages.watch).href, bytes: 0 }));

// A replay's files for its first picture: the recording's from its manifest (true after a
// migration, which the details' list written at upload is not) at the moment its card opens it
// (curated-starts.mjs), then, with `maps`, the map's pictures from the details (the minimap), then
// its textures' previews from its asset list. The manifest and the asset list are fetched here.
async function replayFiles(state, entry, maps) {
  const at = fromIndex(entry.details, state.pages);
  const details = await (await fetch(at)).json();
  // the details' files are relative to the details file (its source's)
  const listed = details.ahead.map((f) => ({
    ...f,
    url: fromIndex(new URL(f.url, at).href, state.pages),
  }));
  const manifestUrl = listed.find((f) => f.url.endsWith("/manifest.json"))?.url;
  const manifest = manifestUrl ? await (await fetch(manifestUrl)).json() : null;
  const rec = manifestUrl && new URL(".", manifestUrl).href;
  const frame = startFrame(entry.id) ?? undefined;
  const recording = manifest ? firstFiles(manifest, rec, frame) : [];
  const pictures = listed.filter((f) => f.kind === "assets" && !f.url.endsWith("/assets.json"));
  const previews = manifest?.assets ? await replayPreviews(state, manifest, rec) : [];
  return [...recording, ...(maps ? pictures : []), ...previews];
}

// The previews of the textures the recording at `rec` lists, from the store the watch page reads.
async function replayPreviews(state, manifest, rec) {
  const list = await (await fetch(new URL(manifest.assets.file, rec))).json();
  const [store] = storesFor(rec, [state.pages.content, ...(state.pages.contentFallbacks ?? [])]);
  return previewFiles(list, store);
}

async function fetchAhead(state, entry) {
  state.ahead.want(watchCode(state));
  try {
    const files = await replayFiles(state, entry, true);
    if (state.choice !== entry.id) return; // a newer choice came
    state.ahead.want([...watchCode(state), ...upTo(files, capOf(state, true))]);
  } catch {
    // ahead-fetching is a bonus: the watch page fetches what it lacks
  }
}

// A replay pointed at or touched: its files, whole.
function aheadFor(state, entry) {
  if (!entry || state.choice === entry.id || !entry.enhanced) return;
  state.choice = entry.id;
  state.pending = fetchAhead(state, entry);
}

// While nobody has pointed at a replay: the top LIKELY replays' first files, the first with its
// map's pictures, within the link's cap. A choice takes over (its fetches abort these).
async function fetchLikely(state) {
  const cap = capOf(state, false);
  if (cap === 0) return;
  const files = [];
  const likely = state.view.shown.filter((e) => e.enhanced).slice(0, LIKELY);
  for (const [i, entry] of likely.entries()) {
    try {
      files.push(...(await replayFiles(state, entry, i === 0)));
    } catch {
      continue; // the next replay may do
    }
    if (state.choice !== null) return;
    state.ahead.want([...watchCode(state), ...upTo(files, cap)]);
  }
}

function watchChoices(state) {
  const choose = (event) => {
    const id = event.target.closest?.(".card")?.dataset.id;
    if (id)
      aheadFor(
        state,
        state.view.shown.find((e) => e.id === id),
      );
  };
  for (const type of ["pointerover", "focusin", "touchstart"])
    $("list").addEventListener(type, choose, { passive: true });
}

const ASK_WHEN = { waiting: "converting", failed: "failed" };

// A pasted replay's recording, and the way to one it has not ("ask", link-box.mjs).
async function lookUp(id, { pages, conversions }) {
  if (!conversions) return { entry: await findRecorded(id, pages), ask: "request" };
  const conversion = await readConversion(conversions, id);
  const ask = ASK_WHEN[conversion?.state] ?? "convert";
  const why = conversion?.reason; // of a failed one
  return { entry: await findConverted(id, pages, conversion), ask, why };
}

// `submit`: the visitor has pressed Submit already, so the replay is asked for at once.
function askParts(state, { id, offer, why }, text, { submit, current }) {
  if (offer.includes("request")) return [requestButton(state, id, text)];
  if (offer.includes("converting")) return convertingParts(id, state.pages);
  if (offer.includes("failed")) return failedParts(why);
  if (!offer.includes("convert")) return [];
  const replay = { id, pages: state.pages, path: state.conversions };
  if (submit) return submittedParts({ ...replay, current });
  return convertParts({ ...replay, alone: !offer.includes("engine") });
}

const ON_ANY_DEVICE = {
  request: "A recording can be requested and watched on any device.",
  convert: "Submit it to watch it on any device.",
  converting: "Once it is ready, it plays on any device.",
  failed: "",
};

// Puts the answer to a pasted link into `out` while the visitor still asks for it (`current`).
async function answerLink(state, text, { out, current, submit = false }) {
  const { link } = splitSearch(text);
  const id = idOf(link);
  const { entry, ask, why } = id ? await lookUp(id, state) : { entry: null };
  const mirrored = id && !entry && state.engine ? await findMirrored(id, state.pages) : null;
  const action = linkAction(text, entry ? [entry] : [], engineDevice(), {
    engine: state.engine,
    mirrored,
    ask,
  });
  if (!current()) return action;
  if (action.error) {
    out.replaceChildren(element("p", { className: "error" }, [action.error]));
    return action;
  }
  const parts = [];
  if (action.offer.includes("watch")) parts.push(foundReplay(state, action.entry));
  if (action.offer.includes("engine"))
    parts.push(
      element("p", {}, [
        "No recording of this replay yet. It can run with the engine in this browser.",
      ]),
      element(
        "a",
        {
          className: "button primary",
          href: engineHref(action.id, state.pages, { engine: action.engine }),
          dataset: openedAs(action.id, "link"),
        },
        ["Run with the engine"],
      ),
    );
  if (action.offer.includes("absent") && action.offer.includes("request"))
    parts.push(
      element("p", { className: "note" }, [
        "This replay is not on this site yet. Request a recording and watch it here once it is ready.",
      ]),
    );
  if (action.missing)
    parts.push(
      element("p", { className: "note" }, [
        `${action.missing}. It may not run here. ${submit ? "" : ON_ANY_DEVICE[ask]}`,
      ]),
    );
  if (action.offer.join() === "request")
    parts.push(
      element("p", { className: "note" }, [
        "No recording of this replay yet. Request one and watch it here once it is ready.",
      ]),
    );
  parts.push(...(await askParts(state, { ...action, why }, text, { submit, current })));
  if (!current()) return action;
  out.replaceChildren(...parts);
  startPictures([...out.querySelectorAll(".card")], { first: false });
  return action;
}

// The replay's card as the list shows it. A details file without the list's entry gives a button.
function foundReplay(state, found) {
  const entry = listedEntry(found, state.pages);
  if (entry) return element("div", { className: "cards" }, [drawnCard(state, entry, "link")]);
  const href = watchHref(found.id, state.pages);
  const dataset = openedAs(found.id, "link");
  return element("a", { className: "button primary", href, dataset }, ["Watch"]);
}

function requestButton(state, id, link) {
  const button = element(
    "button",
    {
      type: "button",
      className: "button",
      dataset: { event: "button", eventItem: "request" },
    },
    ["Request recording"],
  );
  button.addEventListener("click", () => {
    const kept = state.requests.add({ id, link: link.trim() });
    button.replaceWith(
      element("p", { className: "note" }, [
        kept ? "Requested." : "This browser could not keep the request.",
      ]),
    );
    renderRequests(state);
  });
  return button;
}

// A replay link typed, pasted or dropped onto the search bar is answered below it.
function mountSearchLink(state) {
  const input = $("q");
  const out = $("link-answer");
  const linkNow = () => splitSearch(input.value).link;
  const answer = () => {
    const link = linkNow();
    const current = () => linkNow() === link;
    if (link) state.linkAnswered = answerLink(state, link, { out, current });
    else out.replaceChildren();
  };
  input.addEventListener("input", answer);
  const bar = input.closest(".find");
  bar.addEventListener("dragover", (event) => {
    event.preventDefault();
    bar.classList.add("drop");
  });
  bar.addEventListener("dragleave", () => bar.classList.remove("drop"));
  bar.addEventListener("drop", (event) => {
    event.preventDefault();
    bar.classList.remove("drop");
    input.value = event.dataTransfer.getData("text/uri-list") || event.dataTransfer.getData("text");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  answer();
}

function mountSubmit(state) {
  if (!state.conversions) return;
  mountSubmitBox($("count-line"), (text, asked) =>
    answerLink(state, text, { ...asked, submit: true }),
  );
}

// Not where replays are converted on demand: a request kept in this browser reaches nobody.
async function renderRequests(state) {
  if (state.conversions) return;
  const requests = state.requests.list();
  const found = await Promise.all(requests.map((r) => findRecorded(r.id, state.pages)));
  const states = requestStates(requests, found.filter(Boolean));
  $("requests").hidden = states.length === 0;
  $("request-list").replaceChildren(
    ...states.map((r) =>
      element("li", {}, [
        element("code", {}, [r.id.slice(0, 8)]),
        " ",
        r.entry
          ? element(
              "a",
              { href: watchHref(r.entry.id, state.pages), dataset: openedAs(r.id, "link") },
              ["ready: watch"],
            )
          : `requested ${r.at.slice(0, 10)}, waiting`,
      ]),
    ),
  );
}

// The device feedback form (feedback/), which #feedback opens at once.
function mountForm() {
  const feedback = mountDeviceFeedback(document.body).form;
  if (location.hash === "#feedback") feedback.set(true);
  return feedback;
}

function mountSourceLink(foot, site) {
  const href = sourceHref(site, location.href);
  if (href === null) return;
  const link = tagEvent(
    element("a", { id: "source-link", href, rel: "noopener" }, ["Source"]),
    "link",
    { item: "source" },
  );
  foot.add(link);
}

function mountNav(site, settings) {
  const nav = mountSiteNav(document.body, { site, here: location.href, current: "home" });
  nav.slot.append(settings);
}

function mountIntro(site, storage = browserStorage()) {
  // a link made here: the landing page's HTML may not name the player's pages
  const href = pageAddress(site, "skirmish", location.href);
  const play = element("a", { id: "intro-play", href }, ["Play"]);
  $("intro-play").replaceWith(play);
  if (introClosed(storage)) closeIntro(document);
  $("intro-close").addEventListener("click", () => {
    rememberClosed(storage);
    closeIntro(document);
  });
}

// The filters' dialog closes itself on Escape.
function keyboard(feedback) {
  addEventListener("keydown", (event) => {
    const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName ?? "");
    if (event.key === "/" && !typing) {
      event.preventDefault();
      $("q").focus();
    }
    if (event.key !== "Escape") return;
    if (feedback.open) feedback.set(false);
  });
}

// A new address is a new view, so its saved place is dropped.
function writeAddress(filters) {
  const params = writeFilters(new URLSearchParams(location.search), filters);
  const { link } = splitSearch($("q").value);
  if (link) params.set("replay", link);
  else params.delete("replay");
  history.replaceState(null, "", `?${params}`);
}

// Scrolls only once `laidOut`, the requests below the list, are in place.
async function restorePlace(state, laidOut) {
  const place = savedPlace();
  await openView(state, Math.max(LIST_STEP, place?.shown ?? 0));
  await laidOut;
  if (place) scrollTo(0, place.y);
}

function countsArrived(state, counts, order) {
  if (!counts) return;
  state.views = counts;
  order.offer(offeredSorts(true));
  addViewCounts($("list"), counts);
}

// null when the page's address names one the site's rule refuses (shared/page-addresses.mjs).
function pagesOrRefusal(params, site) {
  try {
    return pagesOf(params, location.href, site);
  } catch (error) {
    if (!(error instanceof AddressRefused)) throw error;
    console.warn(`[landing] ${error.message}`);
    $("status").hidden = true; // no list is loading
    endSkeleton();
    const actions = [{ label: ACTIONS.home, href: location.pathname }];
    showProblem($("problem"), { ...PROBLEMS.linkRefused(), actions });
    return null;
  }
}

export async function landing(params) {
  history.scrollRestoration = "manual"; // the page puts the scroll back once the cards are there
  const layout = applyLayout();
  addEventListener("resize", applyLayout);
  const feedback = mountForm();
  const openFeedback = () => feedback.set(true);
  const foot = mountSiteFoot(document.querySelector(".page-column"), { feedback: openFeedback });
  mountFilterIcon();
  const settings = mountThreadSetting(document.querySelector(".top"), {
    feedback: openFeedback,
  });
  keyboard(feedback);
  const site = await readSite(location.href);
  mountNav(site, settings);
  mountIntro(site);
  $("search-hint").hidden = conversionsPath(site) === null; // elsewhere not every link plays
  mountSourceLink(foot, site);
  const counting = readViews(site, location.href); // the cards do not wait for it
  const pages = pagesOrRefusal(params, site);
  if (!pages) return { refused: true, layout };
  const engine = engineOffered(site);
  mountEngineChoice(engine);
  const sort = readFilters(params).sort;
  // The counts are waited for only by the order that needs them.
  const fetchPage = pageFetcher(pages);
  const [recorded, views] = await Promise.all([
    listShown(pages.lists, fetchPage),
    SORTS[sort]?.watched ? counting : null,
  ]);
  const state = {
    views, // views.mjs counts, or null
    pages,
    engine, // the site offers engine replays (addresses.mjs engineOffered)
    conversions: conversionsPath(site), // replays are converted on demand, or null
    versions: engineVersions(site), // newest first
    lists: { recorded, engine: null },
    engineFailed: false,
    filters: { ...readFilters(params), ...(choiceOf(engine).disabled ? { all: false } : {}) },
    now: Date.now(),
    fetchPage,
    view: null,
    autoSteps: AUTO_STEPS,
    filling: false,
    ahead: createAhead(),
    choice: null, // the replay fetched ahead
    pending: Promise.resolve(),
    counted: Promise.resolve(),
    linkAnswered: Promise.resolve(),
    layout,
    // The browser checks wait for this.
    ready: async () => {
      await state.counted;
      await state.pending;
      await state.ahead.idle();
    },
    requests: enhanceRequests(browserStorage()),
  };
  if (!views && SORTS[state.filters.sort]?.watched) state.filters.sort = WITHOUT_COUNTS_SORT;
  const search = searchAtStart(params.get("replay"), state.filters.q, $("q").value);
  $("q").value = search.text;
  state.filters.q = search.q;
  const changed = async (filters) => {
    state.filters = filters;
    writeAddress(filters);
    showFilterChips(filters);
    await withEngineList(state);
    await openView(state);
  };
  const order = mountFilters(state.filters, recorded, changed, offeredSorts(Boolean(views)));
  state.counted = counting.then((counts) => countsArrived(state, counts, order));
  showFilterChips(state.filters);
  await withEngineList(state);
  $("engine-retry").addEventListener("click", async () => {
    await withEngineList(state);
    await openView(state);
  });
  mountFeed(state);
  mountSubmit(state);
  await restorePlace(state, renderRequests(state));
  mountPlaceSaving(state);
  mountOrderKeeping(state);
  mountSearchLink(state);
  watchChoices(state);
  // the likely replays, unless the visitor has pointed at one already
  setTimeout(() => {
    if (state.choice === null) state.pending = fetchLikely(state);
  }, AHEAD_AFTER_MS);
  globalThis.landing = state; // for the checks (tests/browser/landing)
  const shown = state.view.shown.map((e) => e.id);
  return { replays: countOf(listsOf(state)), shown, layout, engine };
}
