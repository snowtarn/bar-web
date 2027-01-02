// Numbers as the messages to the page around have them.

export const rounded = (value, digits = 2) => Number(value.toFixed(digits));

export const resourcesOf = ({ metal, energy }) => ({
  metal: rounded(metal.current, 3),
  metalStorage: rounded(metal.storage, 3),
  metalIncome: rounded(metal.income, 3),
  metalExpense: rounded(metal.expense, 3),
  energy: rounded(energy.current, 3),
  energyStorage: rounded(energy.storage, 3),
  energyIncome: rounded(energy.income, 3),
  energyExpense: rounded(energy.expense, 3),
});
