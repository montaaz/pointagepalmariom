/* Palmarium — service worker des notifications push.
 * Affiche la notification reçue du serveur et ouvre la bonne page quand on la touche. */
self.addEventListener("install", () => self.skipWaiting())
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()))

const ack = (log, e) => (log ? fetch("/api/push/ack", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ t: log, e: e }), keepalive: true }).catch(() => { }) : Promise.resolve())

self.addEventListener("push", (event) => {
  let data = {}
  try { data = event.data ? event.data.json() : {} } catch (e) { data = { title: "Palmarium", body: event.data ? event.data.text() : "" } }
  const title = data.title || "Palmarium"
  const options = {
    body: data.body || "",
    icon: "/push/icon-192.png?v=3",
    badge: "/push/badge-96.png?v=3",
    data: { url: data.url || "/", log: data.log || "" },
    tag: data.tag || undefined,
    renotify: !!data.tag,
    lang: "fr",
    timestamp: Date.now(),
  }
  event.waitUntil((async () => {
    await self.registration.showNotification(title, options)
    // Le serveur apprend que la notification est bien arrivée sur ce téléphone (page « Suivi des notifications »).
    await ack(data.log, "r")
    // Pastille sur l'icône de l'application installée (si le téléphone le permet).
    try { if (self.navigator && self.navigator.setAppBadge) await self.navigator.setAppBadge() } catch (e) { }
  })())
})

self.addEventListener("notificationclick", (event) => {
  event.notification.close()
  const target = new URL((event.notification.data && event.notification.data.url) || "/", self.location.origin).href
  event.waitUntil((async () => {
    await ack(event.notification.data && event.notification.data.log, "s")
    try { if (self.navigator && self.navigator.clearAppBadge) await self.navigator.clearAppBadge() } catch (e) { }
    const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true })
    for (const c of all) {
      if (new URL(c.url).origin === self.location.origin && "focus" in c) {
        await c.focus()
        if ("navigate" in c) { try { await c.navigate(target) } catch (e) { } }
        return
      }
    }
    await self.clients.openWindow(target)
  })())
})
