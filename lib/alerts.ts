/**
 * ALERTES — reminders sent to the employees' phones, set up by the admin (Employés → Alertes).
 *
 * A rule says WHEN (so many minutes before or after the start of the post planned that day),
 * for WHICH posts (day, night or both), to WHOM (everybody or chosen employees) and WHAT (title + text).
 * An employee can be taken out of every alert with one switch (users.alerts_off).
 * The sending itself is in lib/push.ts (one check per minute).
 */
import createPool from "./db"

const pool = createPool()

export type AlertRule = {
  id: number; name: string; enabled: boolean
  /** Minutes from the start of the post: negative = before, positive = after. */
  offset: number
  shifts: "all" | "day" | "night" | "posts"
  /** With shifts = "posts": the work times concerned, each written « 07:30-19:30 ». */
  posts: string[]
  title: string; body: string
  target: "all" | "some"; userIds: number[]
}

export type WorkPost = { key: string; in: string; out: string; name: string; id: number | null; people: number; night: boolean }
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/
/** « 7:30 », « 07h30 », « 07:30:00 » → « 07:30 » ; null when it is not an hour. */
export const hhmm = (t: any) => { const m = /^\s*(\d{1,2})\s*[:hH.]\s*(\d{2})/.exec(String(t ?? "")); const v = m ? `${m[1].padStart(2, "0")}:${m[2]}` : ""; return HHMM.test(v) ? v : null }
export const isNightPost = (tin: string, tout: string) => tin >= "12:00" && tout <= tin

export const ALERT_LIMITS = { posts: 30, rules: 20, offset: 240, title: 60, body: 240, name: 60 }
const LATE_TITLE = "Vous êtes en retard"
const LATE_BODY = "Votre poste a commencé à {heure} et aucun pointage n'est enregistré. Rejoignez vite votre poste et pointez."

let ready: Promise<void> | null = null
export function ensureAlertTables() {
  if (ready) return ready
  ready = (async () => {
    await pool.query(`CREATE TABLE IF NOT EXISTS public.push_reminders (
      user_id INTEGER NOT NULL, day DATE NOT NULL, kind TEXT NOT NULL, sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), PRIMARY KEY (user_id, day, kind))`)
    await pool.query(`ALTER TABLE public.users ADD COLUMN IF NOT EXISTS alerts_off BOOLEAN NOT NULL DEFAULT FALSE`)
    const had = await pool.query(`SELECT to_regclass('public.alert_rules') AS t`)
    await pool.query(`CREATE TABLE IF NOT EXISTS public.alert_rules (
      id SERIAL PRIMARY KEY, name TEXT NOT NULL, enabled BOOLEAN NOT NULL DEFAULT TRUE, offset_min INTEGER NOT NULL,
      shifts TEXT NOT NULL DEFAULT 'all', title TEXT NOT NULL, body TEXT NOT NULL,
      target TEXT NOT NULL DEFAULT 'all', user_ids INTEGER[] NOT NULL DEFAULT '{}',
      created_by TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`)
    await pool.query(`ALTER TABLE public.alert_rules ADD COLUMN IF NOT EXISTS posts TEXT[] NOT NULL DEFAULT '{}'`)
    await pool.query(`CREATE TABLE IF NOT EXISTS public.work_posts (
      id SERIAL PRIMARY KEY, name TEXT NOT NULL, t_in TEXT NOT NULL, t_out TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), UNIQUE (t_in, t_out))`)
    if (!had.rows[0]?.t) {
      // First time: the reminder that already existed (30 minutes late, no punch) becomes the first rule,
      // and a reminder before the post is proposed, switched off.
      const first = await pool.query(
        `INSERT INTO public.alert_rules (name, enabled, offset_min, shifts, title, body, created_by)
         VALUES ('Retard : 30 min après le début', TRUE, 30, 'all', $1, $2, 'système') RETURNING id`, [LATE_TITLE, LATE_BODY])
      await pool.query(
        `INSERT INTO public.alert_rules (name, enabled, offset_min, shifts, title, body, created_by)
         VALUES ('Rappel : 30 min avant le début', FALSE, -30, 'all', 'Votre poste commence bientôt', 'Bonjour {nom}, votre poste commence à {heure}. Pensez à pointer en arrivant.', 'système')`)
      // Whoever already got today's reminder under the old name does not get it twice.
      await pool.query(
        `INSERT INTO public.push_reminders (user_id, day, kind) SELECT user_id, day, $1 FROM public.push_reminders WHERE kind = 'late' AND day >= CURRENT_DATE - 1 ON CONFLICT DO NOTHING`,
        [`rule:${first.rows[0].id}`])
    }
  })().catch((e) => { ready = null; throw e })
  return ready
}

const shape = (r: any): AlertRule => ({
  id: Number(r.id), name: r.name, enabled: !!r.enabled, offset: Number(r.offset_min),
  shifts: r.shifts === "day" || r.shifts === "night" || r.shifts === "posts" ? r.shifts : "all", posts: r.posts || [],
  title: r.title, body: r.body, target: r.target === "some" ? "some" : "all", userIds: (r.user_ids || []).map(Number),
})

export async function alertRules(onlyEnabled = false) {
  await ensureAlertTables()
  const r = await pool.query(`SELECT * FROM public.alert_rules ${onlyEnabled ? "WHERE enabled" : ""} ORDER BY offset_min, id`)
  return r.rows.map(shape)
}

/** The employees, with their switch and whether a phone of theirs accepts notifications. */
export async function alertPeople(departments: string[] | null) {
  await ensureAlertTables()
  const r = await pool.query(
    `SELECT u.id, u.username, u."département" AS departement, u.alerts_off, COALESCE(u.is_blocked, FALSE) AS blocked,
            EXISTS (SELECT 1 FROM public.push_subscriptions p WHERE p.kind = 'employee' AND p.user_id = u.id) AS phone
       FROM public.users u WHERE ($1::text[] IS NULL OR u."département" = ANY($1::text[]))
      ORDER BY u."département", u.username`, [departments])
  return r.rows.map((u: any) => ({ id: Number(u.id), name: u.username as string, department: (u.departement || "Sans équipe") as string, off: !!u.alerts_off, phone: !!u.phone, blocked: !!u.blocked }))
}

/** Creates or changes a rule. Returns { error } with a sentence for the screen when something is wrong. */
export async function saveAlertRule(input: any, by: string): Promise<{ error: string } | { rule: AlertRule }> {
  await ensureAlertTables()
  const id = Number(input?.id) || 0
  const name = String(input?.name || "").trim().slice(0, ALERT_LIMITS.name)
  const title = String(input?.title || "").trim().slice(0, ALERT_LIMITS.title)
  const body = String(input?.body || "").trim().slice(0, ALERT_LIMITS.body)
  const offset = Math.round(Number(input?.offset))
  const shifts = input?.shifts === "day" || input?.shifts === "night" || input?.shifts === "posts" ? input.shifts : "all"
  const posts = shifts === "posts" && Array.isArray(input?.posts) ? [...new Set<string>(input.posts.map(String).filter((k: string) => /^\d{2}:\d{2}-\d{2}:\d{2}$/.test(k)))].slice(0, 60) : []
  if (shifts === "posts" && !posts.length) return { error: "Choisissez au moins un horaire de travail, ou tous les postes." }
  const target = input?.target === "some" ? "some" : "all"
  const userIds = target === "some" && Array.isArray(input?.userIds) ? [...new Set<number>(input.userIds.map(Number).filter((n: number) => Number.isInteger(n) && n > 0))].slice(0, 2000) : []
  if (!title) return { error: "Écrivez le titre de l'alerte." }
  if (!body) return { error: "Écrivez le texte de l'alerte." }
  if (!Number.isFinite(offset) || offset === 0 || Math.abs(offset) > ALERT_LIMITS.offset) return { error: `Le délai va de 1 à ${ALERT_LIMITS.offset} minutes, avant ou après le début du poste.` }
  if (target === "some" && !userIds.length) return { error: "Choisissez au moins un employé, ou envoyez à tous." }
  const label = name || `${offset < 0 ? "Rappel" : "Retard"} : ${Math.abs(offset)} min ${offset < 0 ? "avant" : "après"} le début`
  const enabled = input?.enabled !== false
  if (id) {
    const r = await pool.query(
      `UPDATE public.alert_rules SET name = $2, enabled = $3, offset_min = $4, shifts = $5, title = $6, body = $7, target = $8, user_ids = $9, posts = $10, updated_at = NOW() WHERE id = $1 RETURNING *`,
      [id, label, enabled, offset, shifts, title, body, target, userIds, posts])
    return r.rows[0] ? { rule: shape(r.rows[0]) } : { error: "Cette alerte n'existe plus." }
  }
  const n = await pool.query(`SELECT count(*)::int AS n FROM public.alert_rules`)
  if (n.rows[0].n >= ALERT_LIMITS.rules) return { error: `${ALERT_LIMITS.rules} alertes au maximum. Supprimez-en une d'abord.` }
  const r = await pool.query(
    `INSERT INTO public.alert_rules (name, enabled, offset_min, shifts, title, body, target, user_ids, created_by, posts) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *`,
    [label, enabled, offset, shifts, title, body, target, userIds, by, posts])
  return { rule: shape(r.rows[0]) }
}

export async function toggleAlertRule(id: number, enabled: boolean) {
  await ensureAlertTables()
  return (await pool.query(`UPDATE public.alert_rules SET enabled = $2, updated_at = NOW() WHERE id = $1`, [id, enabled])).rowCount
}

export async function deleteAlertRule(id: number) {
  await ensureAlertTables()
  return (await pool.query(`DELETE FROM public.alert_rules WHERE id = $1`, [id])).rowCount
}

/** Switches the alerts on or off for employees (only those of the admin's teams). */
export async function setAlertsOff(userIds: number[], off: boolean, departments: string[] | null) {
  await ensureAlertTables()
  const r = await pool.query(
    `UPDATE public.users SET alerts_off = $2 WHERE id = ANY($1::int[]) AND ($3::text[] IS NULL OR "département" = ANY($3::text[]))`, [userIds, off, departments])
  return r.rowCount || 0
}

/** The text an employee receives: {heure} = start of the post, {nom} = their name, {minutes} = the delay of the rule. */
export const alertText = (text: string, v: { heure: string; nom: string; minutes: number }) =>
  text.replace(/\{heure\}/gi, v.heure).replace(/\{nom\}/gi, v.nom).replace(/\{minutes\}/gi, String(v.minutes))

// ------------------------------------------------------------ horaires de travail
const WEEK_COLS = ["dim", "lun", "mar", "mer", "jeu", "ven", "sam"]

/**
 * The work times of the centre: those the admin named, plus every pair of hours found in the planning in place
 * (so a work time used in the planning can be chosen for an alert without typing it first).
 */
export async function workPosts(): Promise<WorkPost[]> {
  await ensureAlertTables()
  const [named, plans] = await Promise.all([
    pool.query(`SELECT id, name, t_in, t_out FROM public.work_posts ORDER BY t_in, t_out`),
    pool.query(`SELECT s.* FROM public.user_schedules s JOIN public.users u ON u.id = s.user_id WHERE COALESCE(u.is_blocked, FALSE) = FALSE`).catch(() => ({ rows: [] as any[] })),
  ])
  const by = new Map<string, WorkPost>()
  for (const p of named.rows) by.set(`${p.t_in}-${p.t_out}`, { key: `${p.t_in}-${p.t_out}`, in: p.t_in, out: p.t_out, name: p.name, id: Number(p.id), people: 0, night: isNightPost(p.t_in, p.t_out) })
  for (const s of plans.rows) {
    const mine = new Set<string>()
    for (const c of WEEK_COLS) {
      const shift = String(s[c] || "").trim().toLowerCase()
      if (!shift || shift === "repos") continue
      const tin = hhmm(s[`${c}_in`]) || hhmm(s.fixed_in), tout = hhmm(s[`${c}_out`]) || hhmm(s.fixed_out)
      if (tin && tout) mine.add(`${tin}-${tout}`)
    }
    for (const key of mine) {
      const [tin, tout] = key.split("-")
      const p = by.get(key) || { key, in: tin, out: tout, name: "", id: null, people: 0, night: isNightPost(tin, tout) }
      p.people++; by.set(key, p)
    }
  }
  return [...by.values()].sort((a, b) => a.in.localeCompare(b.in) || a.out.localeCompare(b.out))
}

/** Adds a work time, or renames / changes one. */
export async function saveWorkPost(input: any): Promise<{ error: string } | { ok: true }> {
  await ensureAlertTables()
  const id = Number(input?.id) || 0, name = String(input?.name || "").trim().slice(0, 40), tin = hhmm(input?.in), tout = hhmm(input?.out)
  if (!tin || !tout) return { error: "Écrivez les heures comme 07:30 et 19:30." }
  if (tin === tout) return { error: "L'heure de fin doit être différente de l'heure de début." }
  if (!name) return { error: "Donnez un nom à cet horaire, par exemple « Jour » ou « Ménage matin »." }
  try {
    if (id) {
      const r = await pool.query(`UPDATE public.work_posts SET name = $2, t_in = $3, t_out = $4 WHERE id = $1`, [id, name, tin, tout])
      return r.rowCount ? { ok: true } : { error: "Cet horaire n'existe plus." }
    }
    const n = await pool.query(`SELECT count(*)::int AS n FROM public.work_posts`)
    if (n.rows[0].n >= ALERT_LIMITS.posts) return { error: `${ALERT_LIMITS.posts} horaires au maximum.` }
    await pool.query(`INSERT INTO public.work_posts (name, t_in, t_out) VALUES ($1, $2, $3) ON CONFLICT (t_in, t_out) DO UPDATE SET name = EXCLUDED.name`, [name, tin, tout])
    return { ok: true }
  } catch (e: any) {
    if (e?.code === "23505") return { error: "Un horaire avec ces heures existe déjà." }
    throw e
  }
}

export async function deleteWorkPost(id: number) {
  await ensureAlertTables()
  return (await pool.query(`DELETE FROM public.work_posts WHERE id = $1`, [id])).rowCount
}

/**
 * Adds employees to an alert or takes them out (the switches of Employés → Alertes).
 * An alert that ends up with every employee goes back to « tous », so newcomers get it too.
 */
export async function setAlertRecipients(id: number, userIds: number[], on: boolean) {
  await ensureAlertTables()
  const r = await pool.query(`SELECT * FROM public.alert_rules WHERE id = $1`, [id])
  if (!r.rows[0]) return null
  const all: number[] = (await pool.query(`SELECT id FROM public.users`)).rows.map((u: any) => Number(u.id))
  const now = new Set<number>(r.rows[0].target === "some" ? (r.rows[0].user_ids || []).map(Number) : all)
  for (const u of userIds) { if (on) now.add(u); else now.delete(u) }
  const list = all.filter((u) => now.has(u)), everyone = list.length === all.length
  const done = await pool.query(`UPDATE public.alert_rules SET target = $2, user_ids = $3, updated_at = NOW() WHERE id = $1 RETURNING *`, [id, everyone ? "all" : "some", everyone ? [] : list])
  return shape(done.rows[0])
}
