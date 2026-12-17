// What a page needs of bar-net (built into dist/web by `npm run build`): BAR's lobby through a
// relay, logged in from the page, with the bridge's controller in the page.

export type { RoomKeeper } from "../lobby/private-room.ts";
export type { PrivateInstance } from "../lobby/protocol.ts";
export { newClientId, passwordHash } from "../lobby/protocol.ts";
export type { ChatLine, Member } from "../lobby/room.ts";
export type { GatewayRoute, SpectateState } from "./controller.ts";
export {
  type Account,
  type BattleList,
  logIn,
  PageLobby,
  type PageLobbyOptions,
  type RoomState,
} from "./page-lobby.ts";
export { openRelayLink, relayLobbyUrl } from "./relay-link.ts";
export type { BattleSummary } from "./summary.ts";
