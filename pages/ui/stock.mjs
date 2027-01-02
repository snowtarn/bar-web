// A player's metal or energy in what the player's interface tells of the economy
// (docs/embedding.md): one resource of a row by its `name`.

export const stockOf = (row, name) => ({
  current: row[name],
  storage: row[`${name}Storage`],
  income: row[`${name}Income`],
  expense: row[`${name}Expense`],
});

/** How full a store is, from 0 to 1. */
export const fillOf = ({ current, storage }) =>
  storage > 0 ? Math.min(1, Math.max(0, current / storage)) : 0;
