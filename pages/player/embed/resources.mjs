// Numbers as the messages to the page around have them.

export const rounded = (value, digits = 2) => Number(value.toFixed(digits));

export const resourcesOf = ({ metal, energy }) => ({
  metal: rounded(metal.current, 1),
  metalStorage: rounded(metal.storage, 1),
  metalIncome: rounded(metal.income, 1),
  metalExpense: rounded(metal.expense, 1),
  energy: rounded(energy.current, 1),
  energyStorage: rounded(energy.storage, 1),
  energyIncome: rounded(energy.income, 1),
  energyExpense: rounded(energy.expense, 1),
});
