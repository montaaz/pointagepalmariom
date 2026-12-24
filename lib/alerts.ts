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
  shifts: "all" | "day" | "night"
  title: string; body: string
  target: "all" | "some"; userIds: number[]
}

export const ALERT_LIMITS = { rules: 20, offset: 240, title: 60, body: 240, name: 60 }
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
  shifts: r.shifts === "day" || r.shifts === "night" ? r.shifts : "all",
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
  const shifts = input?.shifts === "day" || input?.shifts === "night" ? input.shifts : "all"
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
      `UPDATE public.alert_rules SET name = $2, enabled = $3, offset_min = $4, shifts = $5, title = $6, body = $7, target = $8, user_ids = $9, updated_at = NOW() WHERE id = $1 RETURNING *`,
      [id, label, enabled, offset, shifts, title, body, target, userIds])
    return r.rows[0] ? { rule: shape(r.rows[0]) } : { error: "Cette alerte n'existe plus." }
  }
  const n = await pool.query(`SELECT count(*)::int AS n FROM public.alert_rules`)
  if (n.rows[0].n >= ALERT_LIMITS.rules) return { error: `${ALERT_LIMITS.rules} alertes au maximum. Supprimez-en une d'abord.` }
  const r = await pool.query(
    `INSERT INTO public.alert_rules (name, enabled, offset_min, shifts, title, body, target, user_ids, created_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
    [label, enabled, offset, shifts, title, body, target, userIds, by])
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
