/**
 * Every day, hour and « today » of the app is Tunis time. A server set to another time zone
 * (UTC on most hosts) would shift the days around midnight: the zone is fixed here unless
 * the host already sets TZ.
 */
export async function register() {
  if (!process.env.TZ) process.env.TZ = "Africa/Tunis"
  // Lecture automatique des pointeuses ZKTeco (page Pointeuses), seulement côté serveur Node.
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startPointeuseSync } = await import("./lib/pointeuses")
    startPointeuseSync()
    // Notifications push (cloche → téléphones / ordinateurs abonnés).
    const { startPushLoop } = await import("./lib/push")
    startPushLoop()
  }
}
