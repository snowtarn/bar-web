// What BAR online (player/spectate/) keeps in this browser: the relay's address when a tester
// changed it, the lobby's client ID, the login (only with "remember me"; else only in the tab
// while logged in) and the battle we are in, to go back after a reload.

// The hosted relay (tools/bar-relay) and where it keeps BAR's content.
export const DEFAULT_RELAY = "https://bar-relay.snowtarn.dev";
export const LIVE_CONTENT = "https://bar-live.snowtarn.dev/content/";

export const RELAY_KEY = "bar-online.relay"; // the relay's address, when not the default
export const CLIENT_KEY = "bar-online.client"; // the lobby's client ID for this browser
export const LOGIN_KEY = "bar-online.login"; // {user, hash}, only with "remember me"
// {user, hash} in this tab's sessionStorage while logged in: a reload logs in again
export const SESSION_LOGIN_KEY = "bar-online.session-login";
export const REJOIN_KEY = "bar-online.rejoin"; // the battle we are in, to go back after a reload
