// The link back in a page of ours that another website frames, as the visitor has it: where it leads,
// and whether anything hides or covers it.
import type { Frame } from "playwright-core";
import { CREDIT_HREF } from "../../../pages/ui/credit-link.mjs";

interface SeenLink {
  href: string;
  target: string;
  rel: string;
  onTop: boolean;
  inside: boolean;
}

export const seenLink = (frame: Frame): Promise<SeenLink> =>
  frame.evaluate(() => {
    const link = document.querySelector<HTMLAnchorElement>(".credit-link");
    if (!link) throw new Error("the link is gone");
    const box = link.getBoundingClientRect();
    const points = [0.05, 0.5, 0.95].map(
      (part) => [box.left + part * box.width, box.top + box.height / 2] as const,
    );
    return {
      href: link.href,
      target: link.target,
      rel: link.rel,
      onTop:
        link.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
        points.every(([x, y]) => document.elementFromPoint(x, y) === link),
      inside: box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight,
    };
  });

export const STAYS = {
  href: CREDIT_HREF,
  target: "_blank",
  rel: "noopener",
  onTop: true,
  inside: true,
};
