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
import { randomBytes } from "node:crypto"
import createPool from "./db"
import { alertRules, alertText, hhmm } from "./alerts"

const pool = createPool()
const VAPID_KEY = "web_push_vapid"
const MACHINE = "Machine ZKTeco"

export type PushPayload = { title: string; body: string; url?: string; tag?: string; log?: string }
/** What the notification is about, for the follow-up page (« Suivi des notifications »). */
export type PushKind = "alerte" | "planning" | "conge" | "autre"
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
    url: payload.url && payload.url.startsWith("/") ? payload.url : "/", tag: payload.tag, log: payload.log,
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

let logReady: Promise<void> | null = null
/**
 * Le journal de chaque notification destinée à un employé : partie ou non, arrivée sur le téléphone, vue.
 * « reçue » et « vue » sont renvoyées par le téléphone lui-même (public/sw.js → /api/push/ack) avec le jeton de la ligne.
 */
export function ensurePushLog() {
  if (logReady) return logReady
  logReady = (async () => {
    await pool.query(`CREATE TABLE IF NOT EXISTS public.push_log (
      id BIGSERIAL PRIMARY KEY, token TEXT NOT NULL UNIQUE, user_id INTEGER NOT NULL, kind TEXT NOT NULL DEFAULT 'autre',
      title TEXT NOT NULL, body TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      devices INTEGER NOT NULL DEFAULT 0, accepted INTEGER NOT NULL DEFAULT 0,
      received_at TIMESTAMPTZ, seen_at TIMESTAMPTZ)`)
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_push_log_day ON public.push_log (created_at DESC)`)
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_push_log_user ON public.push_log (user_id, created_at DESC)`)
  })().catch((e) => { logReady = null; throw e })
  return logReady
}

/** Le téléphone confirme : « r » = la notification est arrivée, « s » = l'employé l'a ouverte. */
export async function ackPush(token: string, event: string) {
  if (!/^[0-9a-f]{32}$/.test(token)) return
  await ensurePushLog()
  if (event === "s") await pool.query(`UPDATE public.push_log SET seen_at = COALESCE(seen_at, NOW()), received_at = COALESCE(received_at, NOW()) WHERE token = $1`, [token])
  else await pool.query(`UPDATE public.push_log SET received_at = COALESCE(received_at, NOW()) WHERE token = $1`, [token])
}

/** L'employé ouvre son espace : ce qui est arrivé sur son téléphone ces derniers jours est compté comme vu. */
export async function markPushSeen(userId: number) {
  await ensurePushLog()
  await pool.query(`UPDATE public.push_log SET seen_at = NOW() WHERE user_id = $1 AND seen_at IS NULL AND accepted > 0 AND created_at > NOW() - INTERVAL '3 days'`, [userId])
}

/** Prévient un employé sur tous ses appareils abonnés, et l'écrit au journal (même s'il n'a aucun appareil). Ne bloque jamais l'appelant. */
export async function pushToEmployee(userId: number, payload: PushPayload, kind: PushKind = "autre") {
  try {
    await ensurePushTables()
    await ensurePushLog()
    const r = await pool.query(`SELECT id, endpoint, p256dh, auth FROM public.push_subscriptions WHERE kind = 'employee' AND user_id = $1`, [userId])
    const token = randomBytes(16).toString("hex")
    await pool.query(`INSERT INTO public.push_log (token, user_id, kind, title, body, devices) VALUES ($1, $2, $3, $4, $5, $6)`,
      [token, userId, kind, clip(clean(payload.title), 90), clip(clean(payload.body), 240), r.rows.length])
    const sent = await sendTo(r.rows, { url: "/espace", ...payload, log: token })
    if (sent) await pool.query(`UPDATE public.push_log SET accepted = $2 WHERE token = $1`, [token, sent])
    return sent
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

// ------------------------------------------------------------ alertes → l'employé lui-même
/** Une alerte part dans les minutes qui suivent son heure ; passé ce délai (serveur arrêté…) elle n'a plus de sens. */
const ALERT_WINDOW = 20
const DAY_COLS = ["dim", "lun", "mar", "mer", "jeu", "ven", "sam"]
const late = { running: false }

/**
 * Chaque minute : les alertes réglées par l'admin (Employés → Alertes, lib/alerts.ts).
 * Une alerte part tant de minutes avant ou après le début du poste prévu au planning ce jour-là,
 * à un employé qui a activé les notifications et qui n'a pas encore pointé. Une seule fois par alerte et par jour.
 * Jamais pendant un repos, un congé (demande validée ou jour posé à la main), pour un compte bloqué,
 * ni pour un employé dont les alertes sont coupées.
 */
async function pushLateReminders() {
  if (late.running) return
  late.running = true
  try {
    await ensurePushTables()
    const rules = await alertRules(true)
    if (!rules.length) return
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Tunis", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date()).map((x) => [x.type, x.value]))
    const day = `${parts.year}-${parts.month}-${parts.day}`, now = Number(parts.hour) * 60 + Number(parts.minute)
    const col = DAY_COLS[new Date(`${day}T12:00:00Z`).getUTCDay()]
    const who = await pool.query(
      `SELECT u.id, u.username, s.${col} AS shift, COALESCE(NULLIF(s.${col}_in, ''), NULLIF(s.fixed_in, '')) AS start_at,
              COALESCE(NULLIF(s.${col}_out, ''), NULLIF(s.fixed_out, '')) AS end_at
         FROM public.users u JOIN public.user_schedules s ON s.user_id = u.id
        WHERE COALESCE(u.is_blocked, FALSE) = FALSE AND COALESCE(u.alerts_off, FALSE) = FALSE`)
    const mins = (t: any) => { const m = /^(\d{1,2}):(\d{2})/.exec(String(t || "")); return m ? Number(m[1]) * 60 + Number(m[2]) : null }
    // (employé, alerte) dont c'est l'heure
    const due: { u: any; rule: (typeof rules)[number] }[] = []
    for (const u of who.rows) {
      const shift = String(u.shift || "").trim().toLowerCase(), start = mins(u.start_at), end = mins(u.end_at)
      if (!shift || shift === "repos" || start === null) continue
      u.start = start
      const night = start >= 12 * 60 && end !== null && end <= start
      const post = `${hhmm(u.start_at)}-${hhmm(u.end_at)}`
      for (const rule of rules) {
        if (rule.shifts === "day" && night) continue
        if (rule.shifts === "night" && !night) continue
        if (rule.shifts === "posts" && !rule.posts.includes(post)) continue
        if (rule.target === "some" && !rule.userIds.includes(Number(u.id))) continue
        const at = start + rule.offset
        if (now >= at && now <= at + ALERT_WINDOW) due.push({ u, rule })
      }
    }
    if (!due.length) return
    const ids = [...new Set(due.map((d) => Number(d.u.id)))]
    const sent = await pool.query(`SELECT user_id, kind FROM public.push_reminders WHERE day = $1::date AND user_id = ANY($2::int[])`, [day, ids])
    const done = new Set(sent.rows.map((r: any) => `${r.user_id}|${r.kind}`))
    const todo = due.filter((d) => !done.has(`${d.u.id}|rule:${d.rule.id}`))
    if (!todo.length) return
    // En congé : demande validée, ou jour posé à la main (congé, maladie, repos) dans le rapport / le planning.
    const off = new Set<number>()
    const lv = await pool.query(`SELECT DISTINCT user_id FROM public.leave_requests WHERE status = 'Approuvé' AND user_id = ANY($1::int[]) AND start_date <= $2::date AND end_date >= $2::date`, [ids, day]).catch(() => ({ rows: [] as any[] }))
    lv.rows.forEach((r: any) => off.add(Number(r.user_id)))
    const hd = await pool.query(`SELECT user_id FROM public.pay_forecast_adjust WHERE user_id = ANY($1::int[]) AND month = $2 AND days->>$3 IN ('C', 'S', 'R')`, [ids, day.slice(0, 7), day]).catch(() => ({ rows: [] as any[] }))
    hd.rows.forEach((r: any) => off.add(Number(r.user_id)))
    // Déjà pointé : un pointage du jour à partir de 4 h avant le début (la sortie du matin d'un poste de nuit ne compte pas).
    const table = day.replace(/-/g, "_")
    const punched = new Map<number, number[]>()
    const pr = await pool.query(`SELECT user_id, EXTRACT(HOUR FROM device_time::timestamp) * 60 + EXTRACT(MINUTE FROM device_time::timestamp) AS m FROM public."${table}" WHERE user_id = ANY($1::int[])`, [ids]).catch(() => null)
    // Pas encore de table de pointage aujourd'hui : personne n'a pointé. Un rappel AVANT le poste part quand même ;
    // un rappel de retard attend, car on ne sait pas si les pointeuses répondent.
    pr?.rows.forEach((r: any) => punched.set(Number(r.user_id), [...(punched.get(Number(r.user_id)) || []), Number(r.m)]))
    for (const { u, rule } of todo) {
      if (off.has(Number(u.id))) continue
      if (!pr && rule.offset > 0) continue
      if ((punched.get(Number(u.id)) || []).some((m) => m >= u.start - 240)) continue
      // Réservé d'abord : une alerte n'est jamais envoyée deux fois, même si deux serveurs tournent.
      const got = await pool.query(`INSERT INTO public.push_reminders (user_id, day, kind) VALUES ($1, $2::date, $3) ON CONFLICT DO NOTHING RETURNING user_id`, [u.id, day, `rule:${rule.id}`])
      if (!got.rowCount) continue
      const v = { heure: `${String(Math.floor(u.start / 60)).padStart(2, "0")}:${String(u.start % 60).padStart(2, "0")}`, nom: String(u.username || ""), minutes: Math.abs(rule.offset) }
      await pushToEmployee(Number(u.id), { title: alertText(rule.title, v), body: alertText(rule.body, v), url: "/espace", tag: `alerte-${rule.id}-${day}` }, "alerte")
    }
  } catch (e) {
    console.error("[push] alertes :", e)
  } finally {
    late.running = false
  }
}

export function startPushLoop() {
  if (state.started || process.env.PUSH_LOOP === "0") return
  state.started = true
  setTimeout(() => {
    pushNewNotifications()
    setInterval(pushNewNotifications, 5000).unref?.()
    pushLateReminders()
    setInterval(pushLateReminders, 60_000).unref?.()
  }, 15_000)
}
