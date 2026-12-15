/**
 * NOTIFICATIONS PUSH (comme Facebook) — côté serveur.
 *
 * - Les appareils qui acceptent les notifications sont enregistrés dans push_subscriptions
 *   (un par navigateur / téléphone). kind = 'staff' (admin, manager) ou 'employee' (Espace employé).
 * - Clés VAPID : variables VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY si présentes, sinon créées une
 *   seule fois et gardées dans app_settings.
 * - startPushLoop() (instrumentation.ts) envoie chaque nouvelle ligne des deux cloches (Manager et
 *   Machine) aux admins / managers abonnés. Les managers ne reçoivent que leurs équipes. Les pointages
 *   des machines peuvent être coupés par appareil (case à cocher).
 * - pushToEmployee() prévient un employé (congé accepté / refusé, planning validé…).
 *
 * Fonctionne seulement en https (https://tuniscenter.org) : les navigateurs refusent les
 * notifications push sur une adresse http.
 */
import webpush from "web-push"
import createPool from "./db"

const pool = createPool()
const VAPID_KEY = "web_push_vapid"
const MACHINE = "Machine ZKTeco"

export type PushPayload = { title: string; body: string; url?: string; tag?: string }
type Sub = { id: number; endpoint: string; p256dh: string; auth: string }

let tablesPromise: Promise<void> | null = null
export function ensurePushTables() {
  if (tablesPromise) return tablesPromise
  tablesPromise = (async () => {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS public.app_settings (
        key VARCHAR(100) PRIMARY KEY, value TEXT NOT NULL, updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS public.push_subscriptions (
        id         SERIAL PRIMARY KEY,
        endpoint   TEXT NOT NULL UNIQUE,
        p256dh     TEXT NOT NULL,
        auth       TEXT NOT NULL,
        kind       VARCHAR(10) NOT NULL CHECK (kind IN ('staff', 'employee')),
        username   VARCHAR(255),
        user_id    INTEGER,
        machine    BOOLEAN NOT NULL DEFAULT FALSE,
        user_agent TEXT,
        fails      INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        last_ok    TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_push_sub_user ON public.push_subscriptions (kind, user_id);
    `)
    // « pushed » : les anciennes notifications comptent comme déjà envoyées, les nouvelles non.
    const t = await pool.query(`SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'notifications'`)
    if (t.rowCount) {
      const c = await pool.query(`SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'notifications' AND column_name = 'pushed'`)
      if (!c.rowCount) {
        await pool.query(`ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS pushed BOOLEAN NOT NULL DEFAULT TRUE`)
        await pool.query(`ALTER TABLE public.notifications ALTER COLUMN pushed SET DEFAULT FALSE`)
      }
    }
  })().catch((e) => { tablesPromise = null; throw e })
  return tablesPromise
}

let vapid: { publicKey: string; privateKey: string } | null = null
export async function vapidKeys() {
  if (vapid) return vapid
  if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
    vapid = { publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY }
  } else {
    await ensurePushTables()
    const fresh = webpush.generateVAPIDKeys()
    await pool.query(`INSERT INTO public.app_settings (key, value, updated_at) VALUES ($1, $2, NOW()) ON CONFLICT (key) DO NOTHING`,
      [VAPID_KEY, JSON.stringify(fresh)])
    const r = await pool.query(`SELECT value FROM public.app_settings WHERE key = $1`, [VAPID_KEY])
    vapid = JSON.parse(r.rows[0].value)
  }
  const domain = process.env.PUBLIC_DOMAIN
  webpush.setVapidDetails(domain ? `https://${domain}` : "mailto:admin@localhost", vapid!.publicKey, vapid!.privateKey)
  return vapid!
}

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s)
// Les messages de la cloche portent parfois une référence interne « [REF:…] » : jamais affichée.
const clean = (s: string) => String(s || "").replace(/\s*\[REF:[^\]]*\]\s*/g, " ").replace(/\s+/g, " ").trim()

async function sendTo(subs: Sub[], payload: PushPayload) {
  if (!subs.length) return 0
  await vapidKeys()
  const data = JSON.stringify({
    title: clip(clean(payload.title), 90), body: clip(clean(payload.body), 240),
    url: payload.url && payload.url.startsWith("/") ? payload.url : "/", tag: payload.tag,
  })
  let sent = 0
  await Promise.all(subs.map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, data, { TTL: 6 * 3600, urgency: "high" })
      sent++
      await pool.query(`UPDATE public.push_subscriptions SET fails = 0, last_ok = NOW() WHERE id = $1`, [s.id])
    } catch (e: any) {
      const code = e?.statusCode
      // 404 / 410 : l'appareil a retiré l'autorisation ou n'existe plus.
      if (code === 404 || code === 410) await pool.query(`DELETE FROM public.push_subscriptions WHERE id = $1`, [s.id]).catch(() => { })
      else {
        // Autre erreur (réseau…) : on réessaiera ; après 20 échecs de suite l'appareil est oublié.
        const f = await pool.query(`UPDATE public.push_subscriptions SET fails = fails + 1 WHERE id = $1 RETURNING fails`, [s.id]).catch(() => ({ rows: [] as any[] }))
        if ((f.rows[0]?.fails ?? 0) >= 20) await pool.query(`DELETE FROM public.push_subscriptions WHERE id = $1`, [s.id]).catch(() => { })
        console.error("[push] envoi :", code || e?.message)
      }
    }
  }))
  return sent
}

/** Abonne (ou met à jour) cet appareil. */
export async function saveSubscription(kind: "staff" | "employee", sub: any, who: { username?: string; userId?: number }, opts: { machine?: boolean; userAgent?: string } = {}) {
  const endpoint = String(sub?.endpoint || ""), p256dh = String(sub?.keys?.p256dh || ""), auth = String(sub?.keys?.auth || "")
  if (!/^https:\/\/[^\s]{10,1000}$/.test(endpoint) || !/^[A-Za-z0-9_-]{40,200}$/.test(p256dh) || !/^[A-Za-z0-9_-]{10,100}$/.test(auth))
    throw new Error("Abonnement invalide.")
  await ensurePushTables()
  await pool.query(
    `INSERT INTO public.push_subscriptions (endpoint, p256dh, auth, kind, username, user_id, machine, user_agent)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (endpoint) DO UPDATE SET p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth, kind = EXCLUDED.kind,
       username = EXCLUDED.username, user_id = EXCLUDED.user_id, machine = EXCLUDED.machine, user_agent = EXCLUDED.user_agent, fails = 0`,
    [endpoint, p256dh, auth, kind, who.username || null, who.userId ?? null, !!opts.machine, String(opts.userAgent || "").slice(0, 300)])
}

export async function removeSubscription(endpoint: string, kind: "staff" | "employee", who: { username?: string; userId?: number }) {
  await ensurePushTables()
  await pool.query(
    `DELETE FROM public.push_subscriptions WHERE endpoint = $1 AND kind = $2 AND (username IS NOT DISTINCT FROM $3) AND (user_id IS NOT DISTINCT FROM $4)`,
    [String(endpoint || ""), kind, who.username || null, who.userId ?? null])
}

export async function findSubscription(endpoint: string) {
  await ensurePushTables()
  const r = await pool.query(`SELECT id, endpoint, p256dh, auth, kind, username, user_id, machine FROM public.push_subscriptions WHERE endpoint = $1`, [String(endpoint || "")])
  return r.rows[0] || null
}

export async function pushTest(endpoint: string) {
  const s = await findSubscription(endpoint)
  if (!s) return 0
  return sendTo([s], { title: "Palmarium — notifications activées", body: "Vous recevrez ici les nouvelles notifications, même application fermée.", url: s.kind === "employee" ? "/espace" : "/", tag: "test" })
}

/** Prévient un employé sur tous ses appareils abonnés. Ne bloque jamais l'appelant. */
export async function pushToEmployee(userId: number, payload: PushPayload) {
  try {
    await ensurePushTables()
    const r = await pool.query(`SELECT id, endpoint, p256dh, auth FROM public.push_subscriptions WHERE kind = 'employee' AND user_id = $1`, [userId])
    return await sendTo(r.rows, { url: "/espace", ...payload })
  } catch (e) {
    console.error("[push] employé :", e)
    return 0
  }
}

// ------------------------------------------------------------ boucle « cloche » → admins / managers
const state = { started: false, running: false }

async function pushNewNotifications() {
  if (state.running) return
  state.running = true
  try {
    await ensurePushTables()
    const t = await pool.query(`SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'notifications' AND column_name = 'pushed'`)
    if (!t.rowCount) { tablesPromise = null; return }
    // Réservées en une fois : une notification n'est jamais envoyée deux fois.
    const claimed = await pool.query(
      `UPDATE public.notifications SET pushed = TRUE
        WHERE id IN (SELECT id FROM public.notifications WHERE pushed = FALSE ORDER BY id LIMIT 200 FOR UPDATE SKIP LOCKED)
        RETURNING id, type, title, message, user_id, user_done, url,
                  (timestamp > (NOW() AT TIME ZONE 'Africa/Tunis') - INTERVAL '45 minutes') AS recent`)
    const rows = claimed.rows.filter((r: any) => r.recent).sort((a: any, b: any) => a.id - b.id)
    if (!rows.length) return
    const subs = await pool.query(
      `SELECT s.id, s.endpoint, s.p256dh, s.auth, s.username, s.machine, l.role, l.departments
         FROM public.push_subscriptions s JOIN public.logins l ON l.username = s.username
        WHERE s.kind = 'staff' AND l.role IN ('admin', 'manager') AND LOWER(COALESCE(l.full_name, '')) <> 'block'`)
    if (!subs.rows.length) return
    const userIds = [...new Set(rows.map((r: any) => r.user_id).filter((x: any) => x != null))]
    const dept = new Map<number, string>()
    if (userIds.length) {
      const d = await pool.query(`SELECT id, COALESCE("département", '') AS d FROM public.users WHERE id = ANY($1::int[])`, [userIds])
      for (const u of d.rows) dept.set(u.id, u.d)
    }
    for (const s of subs.rows) {
      const mine = rows.filter((r: any) => {
        if (r.user_done === MACHINE && !s.machine) return false
        if (r.user_done && r.user_done === s.username) return false // sa propre action
        if (s.role === "admin" || r.user_id == null) return true
        const teams: string[] = s.departments || []
        return teams.includes(dept.get(r.user_id) ?? "")
      })
      if (!mine.length) continue
      const payload: PushPayload = mine.length === 1
        ? { title: mine[0].title, body: mine[0].message, url: mine[0].url || "/notifications", tag: `n${mine[0].id}` }
        : mine.every((r: any) => r.user_done === MACHINE)
          ? { title: `${mine.length} nouveaux pointages`, body: mine.slice().reverse().map((r: any) => clean(r.message).replace(/ a pointé son /, " : ").replace(/\.$/, "")).join(" · "), url: "/notifications?source=machine", tag: "pointages" }
          : { title: `${mine.length} nouvelles notifications`, body: mine.slice().reverse().map((r: any) => clean(r.message || r.title)).join(" · "), url: "/notifications", tag: "groupe" }
      await sendTo([s], payload)
    }
  } catch (e) {
    console.error("[push] boucle :", e)
  } finally {
    state.running = false
  }
}

export function startPushLoop() {
  if (state.started || process.env.PUSH_LOOP === "0") return
  state.started = true
  setTimeout(() => {
    pushNewNotifications()
    setInterval(pushNewNotifications, 5000).unref?.()
  }, 15_000)
}
