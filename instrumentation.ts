/**
 * Every day, hour and « today » of the app is Tunis time. A server set to another time zone
 * (UTC on most hosts) would shift the days around midnight: the zone is fixed here unless
 * the host already sets TZ.
 */
export function register() {
  if (!process.env.TZ) process.env.TZ = "Africa/Tunis"
}
