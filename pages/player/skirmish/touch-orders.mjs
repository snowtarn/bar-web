// The touch order pad, in place of BAR's order menu whose buttons are about 14 px on a phone.
// Queue holds Shift for the presses after it, as with a mouse.

export const CMD = Object.freeze({
  stop: 0,
  move: 10,
  patrol: 15,
  fight: 16,
  attack: 20,
  guard: 25,
  repair: 40,
  reclaim: 90,
});

export function createOrderPad({ orders, channel, optionsOf }) {
  let queue = false;
  const press = (order) => {
    if (order.immediate) {
      if (orders.chosenCommand() !== null) orders.drop(); // as Escape does
      return channel.order(order.command, [], optionsOf({ shiftKey: queue }));
    }
    if (orders.chosenCommand() === order.command) return orders.drop(); // pressed again: off
    orders.choose(order.command);
    return true;
  };
  return {
    press,
    toggleQueue: () => {
      queue = !queue;
      return queue;
    },
    get queue() {
      return queue;
    },
    keys: () => (queue ? { shiftKey: true } : {}),
    lit: (order) => !order.immediate && orders.chosenCommand() === order.command,
  };
}
