// The replay's top bar shares the player overview's snapshot and update clock.
import { DomWriter, element } from "../../ui/dom.mjs";
import { resourceFigures } from "./player-view-model.mjs";

function meter(kind, label, writer) {
  const stored = element("strong");
  const income = element("span", { className: "in" });
  const expense = element("span", { className: "out" });
  const fill = element("span", { className: "gauge-fill" });
  const view = element("div", { className: kind }, [
    element("span", { className: "resource-name", textContent: label }),
    income,
    stored,
    expense,
    element("div", { className: "gauge" }, [fill]),
  ]);
  return {
    view,
    update(stock) {
      const figures = resourceFigures(stock);
      writer.text(stored, figures.stored);
      writer.text(income, figures.income);
      writer.text(expense, figures.expense);
      writer.style(fill, "width", `${(stock.fill * 100).toFixed(1)}%`);
    },
  };
}

export function mountResources(root, players) {
  const writer = new DomWriter();
  const name = element("strong", { className: "owner" });
  const metal = meter("metal", "Metal", writer);
  const energy = meter("energy", "Energy", writer);
  const bar = element("div", { className: "view meters" }, [name, metal.view, energy.view]);
  const view = element("div", { id: "resources", className: "ui", hidden: true }, [bar]);
  root.append(view);

  // The list can collapse to its handle and the meters can wrap on a phone.
  const layout = new ResizeObserver((entries) => {
    for (const {
      target,
      borderBoxSize: [size],
    } of entries) {
      if (target === players)
        view.style.right = `calc(var(--safe-r) + 2 * var(--gap) + ${size.inlineSize}px)`;
      else document.documentElement.style.setProperty("--resources-h", `${size.blockSize}px`);
    }
  });
  layout.observe(players);
  layout.observe(bar);
  return {
    stop() {
      layout.disconnect();
      document.documentElement.style.removeProperty("--resources-h");
      view.remove();
    },
    update(row) {
      const hidden = row === null;
      if (view.hidden !== hidden) view.hidden = hidden;
      if (!row) return;
      writer.text(name, row.name);
      writer.style(name, "borderColor", row.colour);
      metal.update(row.metal);
      energy.update(row.energy);
    },
  };
}
