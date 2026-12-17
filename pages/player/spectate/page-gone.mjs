// When the page goes, keep the battle for a rejoin and leave the lobby at once, so no ghost session.
// No quit is sent: a game server quits once all its players have gone.
export function leaveOnGone(rejoins, lobby) {
  rejoins.left();
  lobby?.logout();
}
