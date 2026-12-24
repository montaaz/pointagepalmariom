/**
 * NOTIFICATIONS PUSH — abonnement de cet appareil.
 *   GET  /api/push/key           clé publique VAPID
 *   POST /api/push/subscribe     { kind: "staff" | "employee", subscription, machine? }
 *   POST /api/push/unsubscribe   { kind, endpoint }
 *   POST /api/push/status        { endpoint }  → cet appareil est-il abonné ?
 *   POST /api/push/test          { endpoint }  → notification d'essai
 *   POST /api/push/ack           { t, e }      → le téléphone confirme : reçue (r) ou ouverte (s). Sans session : le jeton suffit.
 * « staff » demande une session admin / manager, « employee » une session de l'Espace employé.
 */
import { NextRequest, NextResponse } from "next/server"
import { currentAdmin, currentEmployee, sameOrigin } from "@/lib/espace"
import { vapidKeys, saveSubscription, removeSubscription, findSubscription, pushTest, ackPush } from "@/lib/push"

export const dynamic = "force-dynamic"
const json = (body: any, status = 200) => NextResponse.json(body, { status, headers: { "cache-control": "no-store" } })
const fail = (message: string, status = 400) => json({ ok: false, message }, status)

async function who(kind: unknown) {
  if (kind === "staff") {
    const a = await currentAdmin()
    return a ? { kind: "staff" as const, username: a.username } : null
  }
  if (kind === "employee") {
    const e = await currentEmployee()
    return e ? { kind: "employee" as const, userId: Number(e.id) } : null
  }
  return null
}
const owns = (s: any, w: { kind: string; username?: string; userId?: number }) =>
  s && s.kind === w.kind && (w.kind === "staff" ? s.username === w.username : Number(s.user_id) === w.userId)

export async function GET(_req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  const route = (await ctx.params).path.join("/")
  try {
    if (route === "key") return json({ ok: true, publicKey: (await vapidKeys()).publicKey })
    return fail("Introuvable.", 404)
  } catch (e) {
    console.error("[push] GET", e)
    return fail("Notifications indisponibles pour le moment.", 500)
  }
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  const route = (await ctx.params).path.join("/")
  let body: any = {}
  try { body = await req.json() } catch { return fail("Requête invalide.") }
  // Sent by the service worker, which has no session and not always an Origin header: the secret token of the line is the proof.
  if (route === "ack") {
    try { await ackPush(String(body.t || ""), String(body.e || "")) } catch (e) { console.error("[push] ack", e) }
    return json({ ok: true })
  }
  if (!sameOrigin(req)) return fail("Requête refusée.", 403)
  try {
    if (route === "subscribe") {
      const w = await who(body.kind)
      if (!w) return fail("Session expirée. Reconnectez-vous.", 401)
      try {
        await saveSubscription(w.kind, body.subscription, w, { machine: w.kind === "staff" && body.machine !== false, userAgent: req.headers.get("user-agent") || "" })
      } catch (e: any) { return fail(e?.message || "Abonnement invalide.") }
      return json({ ok: true })
    }
    if (route === "unsubscribe") {
      const w = await who(body.kind)
      if (!w) return fail("Session expirée. Reconnectez-vous.", 401)
      await removeSubscription(String(body.endpoint || ""), w.kind, w)
      return json({ ok: true })
    }
    if (route === "status" || route === "test") {
      const s = await findSubscription(String(body.endpoint || ""))
      const w = await who(body.kind)
      if (!w) return fail("Session expirée. Reconnectez-vous.", 401)
      if (!owns(s, w)) return json({ ok: true, subscribed: false })
      if (route === "status") return json({ ok: true, subscribed: true, machine: !!s.machine })
      const sent = await pushTest(s.endpoint)
      return sent ? json({ ok: true }) : fail("L'envoi a échoué. Désactivez puis réactivez les notifications.", 502)
    }
    return fail("Introuvable.", 404)
  } catch (e) {
    console.error("[push] POST", e)
    return fail("Notifications indisponibles pour le moment.", 500)
  }
}
