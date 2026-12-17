// Card pictures: the first row loads eagerly at high priority (it holds the largest paint).
// The rest get their address only after that row has loaded or a timeout, so they do not
// compete for the connection.

export function firstRowCount(tops) {
  const count = tops.findIndex((top) => top !== tops[0]);
  return count === -1 ? tops.length : count;
}

const WAIT_MS = 1500; // how long the rest waits for the first row at most

// Pictures carry their address as data-src until they are given it.
const picturesOf = (cards) => cards.flatMap((card) => [...card.querySelectorAll("img.thumb")]);

function give(picture) {
  if (picture.dataset.src) picture.src = picture.dataset.src;
}

function settled(picture) {
  if (picture.complete && picture.src) return Promise.resolve();
  return new Promise((resolve) => {
    picture.addEventListener("load", resolve, { once: true });
    picture.addEventListener("error", resolve, { once: true });
  });
}

function firstRowDone(pictures, ms) {
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(resolve, ms);
  });
  return Promise.race([Promise.all(pictures.map(settled)), timeout]).finally(() =>
    clearTimeout(timer),
  );
}

let rowDone = Promise.resolve(); // the current list's first row has loaded (or waited long enough)

// `first`: a new list. Holding back the rest is needed since fetch priority alone is not
// honoured everywhere.
export function startPictures(cards, { first, wait = WAIT_MS }) {
  if (first) {
    const row = picturesOf(cards.slice(0, firstRowCount(cards.map((card) => card.offsetTop))));
    for (const picture of row) {
      picture.loading = "eager";
      picture.fetchPriority = "high";
      give(picture);
    }
    rowDone = firstRowDone(row, wait);
  }
  const rest = picturesOf(cards).filter((picture) => !picture.src);
  rowDone.then(() => rest.forEach(give));
}
