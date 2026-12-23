// The landing page's checks in one headless Chromium (checks.ts):
// laptop first (search, filters, a link in the search bar, feedback, fetching ahead, the
// list: list-checks.ts, the tags with made-up entries: tag-checks.ts, one click), then phone
// (a link in the search bar, the list, one tap), the layout at every size, and a share link.
import { join } from "node:path";
import { cdpOf, emulate, LAPTOP, stopEmulating } from "../phone/touch.ts";
import { launchHeadless } from "../src/browser.ts";
import { redirectsOf, startServer } from "../src/static-server.ts";
import {
  aheadState,
  failureMessage,
  feedbackLinkCheck,
  filterChecks,
  landingLayout,
  lateViewsCheck,
  linkBoxChecks,
  moreNamesChecks,
  oneClick,
  openFilters,
  openLanding,
  PHONE,
  shareLink,
} from "./checks.ts";
import { listChecks } from "./list-checks.ts";
import { LANDING_PAGE, MADE_UP_TAGS, WATCH_PAGE, watchAddress } from "./site.ts";
import { tagChecks } from "./tag-checks.ts";
import { unhappyChecks } from "./unhappy.ts";

const NOT_THERE = "0".repeat(32); // a replay the site has no details for
const NOT_IN_INDEX = "https://bar-rts.com/replays/00000000000000000000000000000abc";

interface Entry {
  id: string;
  teams: string[][];
  enhanced: boolean;
  madeUp?: boolean;
}

// A real 1v1 and a real game with large teams, and a player of the 1v1.
function known(entries: Entry[]) {
  const real = entries.filter((e) => !e.madeUp);
  const duel = real.find((e) => e.teams.every((t) => t.length === 1));
  const large = real.find((e) => e.teams.some((t) => t.length >= 5));
  if (!duel || !large) throw new Error("the checks need a 1v1 and a game of 5v5 or more");
  return { duel: duel.id, large: large.id, player: duel.teams[0]?.[0] ?? "" };
}

export async function runChecks(
  site: string,
  index: { replays: Entry[] },
  out: string,
): Promise<Record<string, unknown>> {
  const ids = known(index.replays);
  const server = await startServer(site, 0, undefined, {
    isolation: false,
    storage: true,
    siteRedirects: redirectsOf(site),
  });
  const session = await launchHeadless();
  const { page } = session;
  const cdp = await cdpOf(page);
  const shot = (name: string) => page.screenshot({ path: join(out, `${name}.png`) }).then(() => {});
  const landing = `http://localhost:${server.port}/${LANDING_PAGE}`;
  const results: Record<string, unknown> = { browser: session.browserVersion };
  try {
    await emulate(page, cdp, LAPTOP);
    results.laptop = await openLanding(page, landing);
    await shot("laptop-start");
    await page.hover(".card .play");
    await shot("laptop-card-hover");
    results.ahead = await aheadState(page);
    results.filters = await filterChecks(page, ids);
    results.linkBoxLaptop = await linkBoxChecks(page, ids.duel, NOT_IN_INDEX);
    results.feedbackLink = await feedbackLinkCheck(page);
    results.lateViews = await lateViewsCheck(page, `${landing}?sort=latest`, ids.duel);
    results.moreNamesLaptop = await moreNamesChecks(page, `${landing}?size=8v8`);
    if (index.replays.some((e) => e.madeUp)) {
      results.tags = await tagChecks(page, landing, MADE_UP_TAGS[0] as string);
      await openLanding(page, `${landing}?tag=${MADE_UP_TAGS[0]}`);
      await shot("laptop-tag");
      await openFilters(page);
      await shot("laptop-tag-filters");
    }
    await openLanding(page, `${landing}?len=long&sort=latest`);
    await shot("laptop-marked");
    await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
    await shot("laptop-foot");
    results.listLaptop = await listChecks(page, landing, index.replays, (n) => shot(`laptop-${n}`));
    await openLanding(page, landing);
    results.oneClickLaptop = await oneClick(page);
    await emulate(page, cdp, PHONE);
    results.phone = await openLanding(page, landing);
    results.linkBoxPhone = await linkBoxChecks(page, ids.large, NOT_IN_INDEX);
    results.moreNamesPhone = await moreNamesChecks(page, `${landing}?size=8v8`);
    await page.fill("#q", NOT_IN_INDEX);
    results.layout = await landingLayout(page, cdp, shot);
    await emulate(page, cdp, PHONE);
    await openLanding(page, `${landing}?len=long&sort=latest`);
    await shot("phone-marked");
    results.listPhone = await listChecks(page, landing, index.replays, (n) => shot(`phone-${n}`));
    await openLanding(page, `${landing}?tag=${MADE_UP_TAGS[0]}`);
    await shot("phone-tag");
    await openFilters(page);
    await shot("phone-tag-filters");
    await openLanding(page, landing);
    await shot("phone-start");
    await page.hover(".card .play");
    await shot("phone-card-hover");
    results.oneTapPhone = await oneClick(page);
    results.shareLink = await shareLink(
      page,
      `http://localhost:${server.port}/${watchAddress(ids.duel)}`,
      "2:00",
      "3000,2500,1800",
    );
    await shot("share-link");
    results.failure = await failureMessage(
      page,
      `http://localhost:${server.port}/${watchAddress(NOT_THERE)}`,
    );
    await shot("failure");
  } finally {
    await stopEmulating(cdp).catch(() => {});
    await session.close();
    await server.close();
  }
  return results;
}

// The unhappy states (unhappy.ts) on the site, served twice: plain, and cross-origin
// isolated for the engine page.
export async function runUnhappy(
  site: string,
  index: { replays: Entry[] },
  out: string,
): Promise<Record<string, unknown>> {
  const ids = known(index.replays);
  const plain = await startServer(site, 0, undefined, {
    isolation: false,
    storage: true,
    siteRedirects: redirectsOf(site),
  });
  const isolated = await startServer(site, 0, undefined, {
    isolation: true,
    storage: true,
    siteRedirects: redirectsOf(site),
  });
  const session = await launchHeadless();
  const browser = session.page.context().browser();
  if (!browser) throw new Error("no browser");
  try {
    const results = await unhappyChecks(
      browser,
      {
        root: site,
        plain: `http://localhost:${plain.port}`,
        isolated: `http://localhost:${isolated.port}`,
        landing: `/${LANDING_PAGE}`,
        watch: (id, extra = "") => `/${WATCH_PAGE}/${id}${extra}`,
        duel: { id: ids.duel },
        notThere: NOT_THERE,
      },
      out,
    );
    return { browser: session.browserVersion, ...results };
  } finally {
    await session.close();
    await plain.close();
    await isolated.close();
  }
}
