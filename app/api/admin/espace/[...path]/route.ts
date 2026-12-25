/**
 * ESPACE EMPLOYÉ — administration (page /conges).
 * Reserved to a signed-in admin or manager (cookie set by POST session).
 */
import { NextRequest, NextResponse } from "next/server"
import {
  db, ensureEspaceTables, currentAdmin, openAdminSession, closeAdminSession, sameOrigin,
  hashPassword, passwordProblem, tempPassword, faceSignatureMany, faceProbe, FaceError, iso, parseDay, workingDays, leaveBalance, leaveEntitlement,
  DEFAULT_LEAVE_DAYS_KEY, MONTHLY_LEAVE_KEY, monthlyLeave, setSolde, setCredits, monthSoldes, validSolde, inScope, monthView, verifyLogin, clientAddress,
} from "@/lib/espace"
import { getPointageRules, savePointageRules, DEFAULT_POINTAGE_RULES } from "@/lib/pointage-rules"
import { pushToEmployee, ensurePushLog } from "@/lib/push"
import { forecast, liveForecast, dataVersion, saveRules, saveAdjust, saveDays, saveExtraDays, getRules } from "@/lib/forecast"
import { alertRules, alertPeople, saveAlertRule, toggleAlertRule, deleteAlertRule, setAlertsOff, workPosts, saveWorkPost, deleteWorkPost, setAlertRecipients, ALERT_LIMITS } from "@/lib/alerts"
import { readPlanning, applyPlanning, reportWorkbook, createMissing, applyDueWeeks, weekPlan, saveWeek, firstKeptWeek, weekWorkbook, mondayIso, addDays, showDay } from "@/lib/planning"

export const dynamic = "force-dynamic"
const pool = db()
const json = (body: any, status = 200) =>
  NextResponse.json(body, { status, headers: { "cache-control": "no-store" } })
const fail = (message: string, status = 400) => json({ ok: false, message }, status)

const slug = (name: string) =>
  name.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, ".").replace(/^\.+|\.+$/g, "").slice(0, 60) || "employe"

async function freeLogin(base: string, userId: number) {
  for (let i = 0; i < 50; i++) {
    const candidate = i === 0 ? base : `${base}${i + 1}`
    const r = await pool.query(`SELECT 1 FROM public.employee_accounts WHERE LOWER(login) = $1 AND user_id <> $2`, [candidate, userId])
    if (!r.rows.length) return candidate
  }
  return `${base}.${userId}`
}

const payrollTable = (day: string) => `paiecurrent_${day.slice(0, 4)}_${day.slice(5, 7)}`

async function ensurePayrollTable(day: string) {
  const name = payrollTable(day)
  const has = async () => !!(await pool.query(`SELECT to_regclass($1) AS t`, [`public."${name}"`])).rows[0].t
  if (await has()) return true
  await pool.query(`SELECT public.ensure_payroll_table($1)`, [name.replace("paiecurrent_", "")]).catch(() => { })
  return has()
}

/** Pages switched off for an account in « Gestion Accès » also close their data, not only the menu entry. */
const ROUTE_PAGES: [RegExp, string[], string[]][] = [
  // route, pages for reading, pages for writing
  [/^planning\/week(\.xlsx)?$/, ["planning_excel", "employees"], ["planning_excel"]],
  [/^planning(\/|$)/, ["planning_excel"], ["planning_excel"]],
  [/^forecast(\/|$)/, ["rapport", "payroll", "fiche_payroll", "finance"], ["rapport"]],
  [/^report(\.xlsx)?$/, ["rapport"], ["rapport"]],
  [/^solde$/, ["conges", "employees"], ["conges", "employees"]],
  [/^(overview|accounts|accounts\/scope|access|access\/remove|entitlement|face\/reset|face\/enroll|face\/probe|leaves(\/.*)?)$/, ["conges"], ["conges"]],
]
async function pageClosed(admin: { username: string; role: string }, route: string, write: boolean) {
  if (admin.role === "admin") return false
  const rule = ROUTE_PAGES.find(([re]) => re.test(route))
  if (!rule) return false
  const raw = (await pool.query(`SELECT permissions FROM public.logins WHERE username = $1`, [admin.username])).rows[0]?.permissions
  let perms: any = raw
  try { if (typeof raw === "string") perms = JSON.parse(raw) } catch { perms = null }
  return (write ? rule[2] : rule[1]).every((k) => perms?.sidebar?.[k] === false)
}

/**
 * Tells each employee of a planning change what changed for them: « Semaine du 28/12 : mar. Repos, mer. 07:30-19:30 ».
 * One notification per employee and per change; it also lands in the follow-up page.
 */
async function notifyPlanning(changeId: number) {
  const c = (await pool.query(`SELECT rows, week_start FROM public.planning_changes WHERE id = $1`, [changeId])).rows[0]
  if (!c) return
  const week = c.week_start ? iso(new Date(c.week_start)) : mondayIso()
  const [y, m, d] = week.split("-")
  for (const row of (c.rows as any[]) || []) {
    const id = Number(row?.userId)
    if (!id) continue
    const keys: string[] = Array.isArray(row.changed) && row.changed.length ? row.changed : PLAN_DAYS.map((x) => x[0]).filter((k) => showDay(row.after?.[k] || { shift: "" }) !== showDay(row.before?.[k] || { shift: "" }))
    if (!keys.length) continue
    const text = PLAN_DAYS.filter(([k]) => keys.includes(k)).map(([k, n]) => `${n} ${showDay(row.after?.[k] || { shift: "Repos" }) || "Repos"}`).join(", ")
    pushToEmployee(id, {
      title: "Votre planning a changé",
      body: `Semaine du ${d}/${m}/${y} : ${text}. Ouvrez votre espace pour voir la semaine.`,
      url: "/espace", tag: `planning-${changeId}-${id}`,
    }, "planning")
  }
}
const PLAN_DAYS: [string, string][] = [["lun", "lun."], ["mar", "mar."], ["mer", "mer."], ["jeu", "jeu."], ["ven", "ven."], ["sam", "sam."], ["dim", "dim."]]

/**
 * Writes the leave on the payroll line of each day, the same way a manual
 * correction does (updated = TRUE), so the automatic sync never replaces it
 * with an unjustified absence.
 */
async function applyLeaveToPayroll(userId: number, username: string, days: string[], type: string, paid: boolean) {
  for (const day of days) {
    if (!(await ensurePayrollTable(day))) continue
    await pool.query(
      `INSERT INTO public."${payrollTable(day)}" (user_id, username, date, present, retard, remarque, updated)
       VALUES ($1, $2, $3, $4, 0, $5, TRUE)
       ON CONFLICT (user_id, date) DO UPDATE SET present = EXCLUDED.present, retard = 0, remarque = EXCLUDED.remarque, updated = TRUE`,
      [userId, username, day, paid ? 1 : 0, type])
  }
}

/**
 * Days corrected by hand in the « Rapport mensuel » calendar are written into the pay sheet (Fiche de Présence)
 * too, as a line corrected by hand (updated = TRUE), so both pages count the same days.
 * Back to « Automatique »: the line is given back to the calculation of the day.
 */
const HAND_REMARK: Record<string, string> = { C: "Congé (rapport)", S: "Congé maladie (rapport)", R: "Repos", A: "Absent (rapport)", T: "Présent (rapport)", M: "Mise à pied (rapport)" }
const HAND_REMARKS = Object.values(HAND_REMARK)
async function applyHandDays(req: NextRequest, userId: number, changes: Record<string, string | null>) {
  const user = (await pool.query(`SELECT username FROM public.users WHERE id = $1`, [userId])).rows[0]
  if (!user) return
  const rules = await getRules()
  const today = iso(new Date())
  const resync: string[] = []
  for (const [day, code] of Object.entries(changes)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !(await ensurePayrollTable(day))) continue
    const table = payrollTable(day)
    if (code && HAND_REMARK[code]) {
      const present = code === "C" || code === "T" ? 1 : code === "S" ? (rules.sickPaid ? 1 : 0) : 0
      const cur = (await pool.query(`SELECT clock_in, remarque FROM public."${table}" WHERE user_id = $1 AND date = $2`, [userId, day])).rows[0]
      // « Travail » on a day with real punches keeps the day's remark (lateness…); otherwise the hand remark explains the line.
      const remark = code === "T" && cur?.clock_in && !/absen/i.test(cur?.remarque || "") ? (cur?.remarque || null) : HAND_REMARK[code]
      await pool.query(
        `INSERT INTO public."${table}" (user_id, username, date, present, retard, remarque, updated, mise_a_pied)
         VALUES ($1, $2, $3, $4, 0, $5, TRUE, CASE WHEN $7 THEN 1 ELSE 0 END)
         ON CONFLICT (user_id, date) DO UPDATE SET present = EXCLUDED.present, remarque = EXCLUDED.remarque, updated = TRUE,
           retard = CASE WHEN $6 THEN public."${table}".retard ELSE 0 END,
           mise_a_pied = CASE WHEN $7 THEN 1 WHEN public."${table}".remarque = 'Mise à pied (rapport)' THEN 0 ELSE public."${table}".mise_a_pied END`,
        [userId, user.username, day, present, remark, code === "T", code === "M"])
      // The automatic absence / lateness of that day no longer applies (an « Absence » keeps its own line).
      if (code !== "A") await pool.query(`DELETE FROM public.absents WHERE user_id = $1 AND date = $2 AND auto = TRUE`, [userId, day])
      if (code !== "T") await pool.query(`DELETE FROM public.retards WHERE user_id = $1 AND date::date = $2 AND auto = TRUE`, [userId, day])
      if (code === "A") await pool.query(
        `INSERT INTO public.absents (user_id, username, date, type, reason, auto) VALUES ($1, $2, $3, 'Absence', 'Corrigé dans le rapport mensuel', TRUE)
         ON CONFLICT (user_id, date) DO NOTHING`, [userId, user.username, day]).catch(() => { })
    } else {
      // Back to automatic: only a line this calendar wrote is released.
      await pool.query(
        `UPDATE public."${table}" SET updated = FALSE, present = 0, remarque = NULL, mise_a_pied = CASE WHEN remarque = 'Mise à pied (rapport)' THEN 0 ELSE mise_a_pied END WHERE user_id = $1 AND date = $2 AND remarque = ANY($3::text[])`,
        [userId, day, HAND_REMARKS]).catch(() => { })
      await pool.query(`UPDATE public."${table}" SET updated = FALSE WHERE user_id = $1 AND date = $2 AND updated = TRUE AND present = 1 AND remarque IS DISTINCT FROM 'Repos'`, [userId, day]).catch(() => { })
      if (day <= today) resync.push(day)
    }
  }
  for (const day of resync) {
    try {
      await fetch(`${req.nextUrl.origin}/api/graphql`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-user-done": "Congés", cookie: req.headers.get("cookie") || "" },
        body: JSON.stringify({ query: `mutation($d:String,$u:ID){syncAttendance(date:$d,userId:$u)}`, variables: { d: day, u: String(userId) } }),
        signal: AbortSignal.timeout(20000),
      })
    } catch (e) { console.error("[rapport] resync", day, e) }
  }
}

/** Gives the days back to the automatic calculation (a cancelled leave). */
async function releaseLeaveDays(req: NextRequest, leave: any, days: string[]) {
  if (leave.absent_ids?.length) {
    await pool.query(`DELETE FROM public.absents WHERE id = ANY($1::int[]) AND user_id = $2 AND reason LIKE 'Manual: Congé%'`, [leave.absent_ids, leave.user_id])
  }
  const today = iso(new Date())
  for (const day of days) {
    const table = payrollTable(day)
    await pool.query(
      `UPDATE public."${table}" SET updated = FALSE, present = 0, remarque = NULL WHERE user_id = $1 AND date = $2 AND remarque = $3`,
      [leave.user_id, day, leave.type]).catch(() => { })
    if (day > today) continue
    try {
      await fetch(`${req.nextUrl.origin}/api/graphql`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-user-done": "Congés", cookie: req.headers.get("cookie") || "" },
        body: JSON.stringify({ query: `mutation($d:String,$u:ID){syncAttendance(date:$d,userId:$u)}`, variables: { d: day, u: String(leave.user_id) } }),
        signal: AbortSignal.timeout(20000),
      })
    } catch (e) { console.error("[conges] resync", day, e) }
  }
}

export async function GET(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  const parts = (await ctx.params).path
  const route = parts.join("/")
  try {
    await ensureEspaceTables()
    const admin = await currentAdmin()
    if (route === "session") return json({ ok: true, admin })
    if (!admin) return fail("Reconnectez-vous pour ouvrir cette page.", 401)
    if (await pageClosed(admin, route, false)) return fail("Cette page n'est pas ouverte à ce compte.", 403)

    const scopeSql = `($1::text[] IS NULL OR u."département" = ANY($1::text[]))`
    const xlsx = (buf: Buffer, name: string) => new NextResponse(new Uint8Array(buf), {
      headers: {
        "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "content-disposition": `attachment; filename="${name}"`, "cache-control": "no-store",
      },
    })

    if (route === "solde") {
      // « Solde congé » of one employee, for the employee form.
      const r = (await pool.query(`SELECT id, conge_jours, "département" AS departement FROM public.users WHERE id = $1`, [Number(req.nextUrl.searchParams.get("userId"))])).rows[0]
      if (!r || !inScope(admin, r.departement)) return fail("Employé introuvable.", 404)
      const b = await leaveBalance(r)
      return json({ ok: true, perMonth: await monthlyLeave(), balance: b })
    }
    if (route === "notifs") {
      // Follow-up of the notifications sent to the employees, one day at a time.
      await ensurePushLog()
      const asked = String(req.nextUrl.searchParams.get("day") || "")
      const day = /^\d{4}-\d{2}-\d{2}$/.test(asked) ? asked : new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Tunis" }).format(new Date())
      const r = await pool.query(
        `SELECT l.id, l.user_id, u.username, u."département" AS departement, l.kind, l.title, l.body, l.devices, l.accepted,
                to_char(l.created_at AT TIME ZONE 'Africa/Tunis', 'HH24:MI') AS at,
                to_char(l.received_at AT TIME ZONE 'Africa/Tunis', 'HH24:MI') AS received,
                to_char(l.seen_at AT TIME ZONE 'Africa/Tunis', 'HH24:MI') AS seen
           FROM public.push_log l JOIN public.users u ON u.id = l.user_id
          WHERE (l.created_at AT TIME ZONE 'Africa/Tunis')::date = $1::date AND ($2::text[] IS NULL OR u."département" = ANY($2::text[]))
          ORDER BY l.id DESC LIMIT 2000`, [day, admin.departments])
      return json({ ok: true, day, rows: r.rows.map((x: any) => ({
        id: Number(x.id), userId: Number(x.user_id), name: x.username, department: x.departement || "", kind: x.kind, title: x.title, body: x.body, at: x.at,
        // none: no phone accepts notifications · failed: the phone's service refused · sent: left the server
        status: !Number(x.devices) ? "none" : !Number(x.accepted) ? "failed" : "sent", received: x.received, seen: x.seen,
      })) })
    }
    if (route === "alerts") return json({ ok: true, rules: await alertRules(), people: await alertPeople(admin.departments), posts: await workPosts(), limits: ALERT_LIMITS, canEdit: admin.role === "admin" })
    if (route === "pointage/rules") return json({ ok: true, rules: await getPointageRules(), defaults: DEFAULT_POINTAGE_RULES, canEdit: admin.role === "admin" })
    if (route === "forecast") {
      const m = req.nextUrl.searchParams.get("m") || iso(new Date()).slice(0, 7)
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(m)) return fail("Mois invalide.")
      const live: any = { ...(await liveForecast(m, admin.departments)) }
      // Salaries are for the admin and for the managers allowed to see them (« Voir les salaires »).
      let seeMoney = admin.role === "admin"
      if (!seeMoney) {
        const raw = (await pool.query(`SELECT permissions FROM public.logins WHERE username = $1`, [admin.username])).rows[0]?.permissions
        let perms: any = raw
        try { if (typeof raw === "string") perms = JSON.parse(raw) } catch { perms = null }
        // Same rule as the GraphQL guard: the right « Voir les salaires », or a pay page left open to this account.
        const off = (k: string) => perms?.sidebar?.[k] === false
        seeMoney = perms?.employees?.view_salary === true || !(off("payroll") && off("fiche_payroll") && off("finance"))
      }
      // « Solde congé »: the days of the month added to each balance, and the balance today.
      const sc = await monthSoldes(m, (live.rows || []).map((r: any) => Number(r.id)))
      live.rows = (live.rows || []).map((r: any) => ({ ...r, credits: sc.credits.get(Number(r.id)) || [], solde: sc.soldes.has(Number(r.id)) ? sc.soldes.get(Number(r.id)) : null }))
      if (seeMoney) return json({ ok: true, admin, ...live })
      const MONEY = ["dayValue", "net", "gross", "earned", "loss", "advances", "infractions", "adjust", "lateCut"]
      const rows = (live.rows || []).map((r: any) => {
        const x: any = { ...r, masked: true, salary: r.salary ? 1 : 0, note: "" }
        for (const k of MONEY) x[k] = 0
        x.notes = Array.isArray(r.notes) ? r.notes.filter((n: string) => !/\bDT\b/.test(n)) : []
        return x
      })
      return json({ ok: true, admin, ...live, rows, hideMoney: true })
    }
    // Small index for the search boxes: pointeuse ID, telephone and e-mail of each employee the account may see.
    if (route === "people-index") {
      const r = await pool.query(`SELECT u.id, u.zktime_id AS zk, u.phone, u.email FROM public.users u WHERE ${scopeSql}`, [admin.departments])
      return json({ ok: true, people: r.rows })
    }
    if (route === "forecast/version") {
      const m = req.nextUrl.searchParams.get("m") || iso(new Date()).slice(0, 7)
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(m)) return fail("Mois invalide.")
      return json({ ok: true, version: await dataVersion(m) })
    }
    if (route === "report" || route === "report.xlsx") {
      const m = req.nextUrl.searchParams.get("m") || iso(new Date()).slice(0, 7)
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(m)) return fail("Mois invalide.")
      const users = (await pool.query(`SELECT u.id, u.zktime_id AS zk, u.username, u."département" AS departement FROM public.users u WHERE ${scopeSql} ORDER BY u."département", u.username`, [admin.departments])).rows
      const rows = []
      for (const u of users) {
        const v = await monthView(u, m)
        rows.push({ id: u.id, zk: u.zk, name: u.username, department: u.departement || "", ...v.totals })
      }
      if (route === "report.xlsx") {
        const f = new Map((await forecast(m, admin.departments)).rows.map((x: any) => [x.id, x]))
        return xlsx(await reportWorkbook(m, rows.map((r: any) => ({ ...r, extraDays: f.get(r.id)?.extraDays || 0, paidDays: f.get(r.id)?.paidDays ?? "" }))), `rapport-${m}.xlsx`)
      }
      return json({ ok: true, month: m, rows, admin })
    }
    if (route === "planning/week" || route === "planning/week.xlsx" || route === "planning/template") {
      await applyDueWeeks()
      const now = mondayIso(), asked = String(req.nextUrl.searchParams.get("week") || ""), first = await firstKeptWeek()
      const valid = /^\d{4}-\d{2}-\d{2}$/.test(asked) && asked >= first && asked <= addDays(now, 7 * 12) && mondayIso(new Date(`${asked}T12:00:00`)) === asked
      const week = valid ? asked : route === "planning/template" ? addDays(now, 7) : now
      if (route !== "planning/week") {
        const team = String(req.nextUrl.searchParams.get("team") || "") || undefined
        return xlsx(await weekWorkbook(week, admin.departments, team), `planning-${team ? `${team.normalize("NFD").replace(/[^a-zA-Z0-9]+/g, "-").toLowerCase()}-` : ""}${week}.xlsx`)
      }
      const plan = await weekPlan(week, admin.departments)
      return json({ ok: true, week, current: now, first, last: addDays(now, 7 * 12), ...plan, posts: (await workPosts().catch(() => [])).filter((p) => p.id) })
    }
    if (route === "planning") {
      await applyDueWeeks()
      const r = await pool.query(`SELECT * FROM public.planning_changes ORDER BY (status = 'En attente') DESC, created_at DESC LIMIT 60`)
      const items = r.rows.map((c: any) => ({
        id: c.id, label: c.label || "", source: c.source, status: c.status, createdBy: c.created_by, createdAt: c.created_at,
        decidedBy: c.decided_by, decidedAt: c.decided_at, note: c.note || "",
        weekStart: c.week_start ? iso(new Date(c.week_start)) : null, scheduled: !!c.week_start && !c.applied_at && c.status === "Validé",
        rows: (c.rows as any[]).filter((x) => inScope(admin, x.department)),
      })).filter((c: any) => c.rows.length > 0)
      return json({ ok: true, admin, items })
    }
    if (parts[0] === "leaves" && parts[2] === "certificate" && /^\d+$/.test(parts[1] || "")) {
      const r = await pool.query(
        `SELECT l.certificate, l.certificate_name, u."département" AS departement FROM public.leave_requests l JOIN public.users u ON u.id = l.user_id WHERE l.id = $1`, [parts[1]])
      const row = r.rows[0]
      if (!row?.certificate || !inScope(admin, row.departement)) return fail("Aucun certificat.", 404)
      return json({ ok: true, file: row.certificate, name: row.certificate_name })
    }
    if (route === "accounts") {
      if (admin.role !== "admin") return fail("Réservé à l'administrateur.", 403)
      const r = await pool.query(`SELECT id, username, role, full_name, departments FROM public.logins ORDER BY (role = 'admin') DESC, username`)
      const d = await pool.query(`SELECT DISTINCT "département" AS d FROM public.users WHERE COALESCE("département", '') <> '' ORDER BY 1`)
      return json({
        ok: true, departments: d.rows.map((x: any) => x.d),
        accounts: r.rows.map((a: any) => ({ id: a.id, username: a.username, role: a.role, blocked: (a.full_name || "").toLowerCase() === "block", departments: a.departments || [] })),
      })
    }

    if (route === "overview") {
      const users = (await pool.query(
        `SELECT u.id, u.username, u."département" AS departement, u.is_blocked, u.conge_jours, u.phone,
                a.login, a.must_change, (a.face_vec IS NOT NULL) AS has_face, a.last_login,
                (a.locked_until IS NOT NULL AND a.locked_until > NOW()) AS locked
           FROM public.users u LEFT JOIN public.employee_accounts a ON a.user_id = u.id
          WHERE ${scopeSql}
          ORDER BY u.username`, [admin.departments])).rows
      const employees = []
      for (const u of users) {
        const b = await leaveBalance(u)
        employees.push({
          id: u.id, name: u.username, department: u.departement || "", blocked: !!u.is_blocked, phone: u.phone || "",
          login: u.login || null, mustChange: !!u.must_change, hasFace: !!u.has_face, lastLogin: u.last_login, locked: !!u.locked,
          ownDays: u.conge_jours, entitlement: b.entitlement, taken: b.taken, pending: b.pending, remaining: b.remaining,
          solde: b.solde ? { base: b.base, since: b.since, closedMonths: b.closedMonths } : null,
        })
      }
      const leaves = (await pool.query(
        `SELECT l.id, l.user_id, l.type, l.start_date, l.end_date, l.days, l.reason, l.status, l.paid, l.decided_by, l.decided_at,
                l.decision_note, l.created_at, l.certificate_name, to_jsonb(l)->'leave_dates' AS dates, u.username, u."département" AS departement
           FROM public.leave_requests l
           JOIN public.users u ON u.id = l.user_id
          WHERE ${scopeSql}
          ORDER BY (l.status = 'En attente') DESC, l.created_at DESC LIMIT 300`, [admin.departments])).rows.map((r: any) => ({
        id: r.id, userId: r.user_id, name: r.username, department: r.departement || "", type: r.type,
        start: iso(new Date(r.start_date)), end: iso(new Date(r.end_date)), days: Number(r.days), reason: r.reason || "",
        dates: Array.isArray(r.dates) ? r.dates : [], hasCertificate: !!r.certificate_name, status: r.status, paid: r.paid, decidedBy: r.decided_by, decidedAt: r.decided_at, note: r.decision_note || "", createdAt: r.created_at,
      }))
      const def = await leaveEntitlement({ conge_jours: null })
      return json({ ok: true, admin, employees, leaves, defaultDays: def, perMonth: await monthlyLeave() })
    }
    return fail("Introuvable.", 404)
  } catch (e) {
    console.error("[conges] GET", route, e)
    return fail("Erreur du serveur.", 500)
  }
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  const parts = (await ctx.params).path
  const route = parts.join("/")
  if (!sameOrigin(req)) return fail("Requête refusée.", 403)
  let body: any = {}
  try { body = await req.json() } catch { }
  try {
    await ensureEspaceTables()

    if (route === "session") {
      const username = String(body.username || ""), password = String(body.password || "")
      const row = await verifyLogin(username, password, clientAddress(req))
      if (row === "wait") return fail("Trop de tentatives. Réessayez dans 15 minutes.", 429)
      if (!row || row === "blocked") return fail("Identifiants invalides.", 401)
      await openAdminSession(row.username, row.role)
      return json({ ok: true })
    }
    if (route === "session/close") { await closeAdminSession(); return json({ ok: true }) }

    const admin = await currentAdmin()
    if (!admin) return fail("Reconnectez-vous pour continuer.", 401)
    if (await pageClosed(admin, route, true)) return fail("Cette page n'est pas ouverte à ce compte.", 403)

    // ── Alertes (Employés → Alertes) ──
    if (route === "alerts/people") {
      // The switch of each employee: a manager may use it for their own teams.
      const ids = (Array.isArray(body.userIds) ? body.userIds : []).map(Number).filter((n: number) => Number.isInteger(n) && n > 0).slice(0, 2000)
      if (!ids.length) return fail("Aucun employé choisi.")
      return json({ ok: true, changed: await setAlertsOff(ids, body.off === true, admin.departments) })
    }
    if (route === "alerts/post" || route === "alerts/post/delete") {
      if (admin.role !== "admin") return fail("Réservé à l'administrateur.", 403)
      if (route === "alerts/post") {
        const saved = await saveWorkPost(body)
        return "error" in saved ? fail(saved.error) : json({ ok: true, posts: await workPosts() })
      }
      const id = Number(body.id)
      if (!Number.isInteger(id) || id <= 0 || !(await deleteWorkPost(id))) return fail("Cet horaire n'existe plus.", 404)
      return json({ ok: true, posts: await workPosts() })
    }
    if (route === "alerts/recipients") {
      if (admin.role !== "admin") return fail("Réservé à l'administrateur.", 403)
      const ids = (Array.isArray(body.userIds) ? body.userIds : []).map(Number).filter((n: number) => Number.isInteger(n) && n > 0).slice(0, 2000)
      const rule = await setAlertRecipients(Number(body.id), ids, body.on === true)
      return rule ? json({ ok: true, rule }) : fail("Cette alerte n'existe plus.", 404)
    }
    if (route === "alerts/rule" || route === "alerts/toggle" || route === "alerts/delete") {
      if (admin.role !== "admin") return fail("Réservé à l'administrateur.", 403)
      if (route === "alerts/rule") {
        const saved = await saveAlertRule(body, admin.username)
        return "error" in saved ? fail(saved.error) : json({ ok: true, rule: saved.rule })
      }
      const id = Number(body.id)
      if (!Number.isInteger(id) || id <= 0) return fail("Alerte introuvable.", 404)
      const n = route === "alerts/toggle" ? await toggleAlertRule(id, body.enabled === true) : await deleteAlertRule(id)
      return n ? json({ ok: true }) : fail("Cette alerte n'existe plus.", 404)
    }

    const userId = Number(body.userId)
    const needUser = async () => {
      if (!Number.isInteger(userId)) return null
      const r = await pool.query(`SELECT id, username, conge_jours, "département" AS departement FROM public.users WHERE id = $1`, [userId])
      return r.rows[0] && inScope(admin, r.rows[0].departement) ? r.rows[0] : null
    }

    if (route === "access") {
      // Creates the employee's access, or gives a new temporary password.
      const user = await needUser()
      if (!user) return fail("Employé introuvable.", 404)
      const wanted = String(body.login || "").trim().toLowerCase()
      if (wanted && !/^[a-z0-9._-]{3,60}$/.test(wanted)) return fail("Identifiant : 3 à 60 caractères, lettres, chiffres, point ou tiret.")
      const existing = await pool.query(`SELECT login FROM public.employee_accounts WHERE user_id = $1`, [user.id])
      const login = await freeLogin(wanted || existing.rows[0]?.login || slug(user.username), user.id)
      if (wanted && login !== wanted) return fail("Cet identifiant est déjà utilisé.", 409)
      const password = tempPassword()
      await pool.query(
        `INSERT INTO public.employee_accounts (user_id, login, password_hash, must_change)
         VALUES ($1, $2, $3, TRUE)
         ON CONFLICT (user_id) DO UPDATE SET login = EXCLUDED.login, password_hash = EXCLUDED.password_hash,
           must_change = TRUE, failed = 0, locked_until = NULL`, [user.id, login, hashPassword(password)])
      await pool.query(`DELETE FROM public.employee_sessions WHERE user_id = $1`, [user.id])
      // The temporary password is shown once, here; only its hash is kept.
      return json({ ok: true, login, password, name: user.username, userId: user.id })
    }
    if (route === "access/update") {
      // The admin changes the identifier and / or writes the password himself (an access is created when there is none).
      const user = await needUser()
      if (!user) return fail("Employé introuvable.", 404)
      const existing = (await pool.query(`SELECT login FROM public.employee_accounts WHERE user_id = $1`, [user.id])).rows[0]
      const wanted = String(body.login || "").trim().toLowerCase()
      const password = typeof body.password === "string" ? body.password : ""
      if (wanted && !/^[a-z0-9._-]{3,60}$/.test(wanted)) return fail("Identifiant : 3 à 60 caractères, lettres, chiffres, point ou tiret.")
      if (password) { const problem = passwordProblem(password); if (problem) return fail(problem) }
      if (!existing && !password) return fail("Écrivez un mot de passe pour créer cet accès.")
      const login = wanted || existing?.login || await freeLogin(slug(user.username), user.id)
      if ((await pool.query(`SELECT 1 FROM public.employee_accounts WHERE LOWER(login) = $1 AND user_id <> $2`, [login, user.id])).rows.length) return fail("Cet identifiant est déjà utilisé.", 409)
      if (!existing) {
        await pool.query(`INSERT INTO public.employee_accounts (user_id, login, password_hash, must_change) VALUES ($1, $2, $3, FALSE)`, [user.id, login, hashPassword(password)])
      } else if (password) {
        await pool.query(`UPDATE public.employee_accounts SET login = $2, password_hash = $3, must_change = FALSE, failed = 0, locked_until = NULL WHERE user_id = $1`, [user.id, login, hashPassword(password)])
        await pool.query(`DELETE FROM public.employee_sessions WHERE user_id = $1`, [user.id])
      } else {
        await pool.query(`UPDATE public.employee_accounts SET login = $2 WHERE user_id = $1`, [user.id, login])
      }
      // The password the admin just wrote is sent back once, for the summary to hand to the employee.
      return json({ ok: true, login, password: password || undefined, chosen: !!password, name: user.username, userId: user.id })
    }
    if (route === "access/remove") {
      const user = await needUser()
      if (!user) return fail("Employé introuvable.", 404)
      await pool.query(`DELETE FROM public.employee_sessions WHERE user_id = $1`, [user.id])
      await pool.query(`DELETE FROM public.employee_accounts WHERE user_id = $1`, [user.id])
      return json({ ok: true })
    }
    if (route === "face/reset") {
      const user = await needUser()
      if (!user) return fail("Employé introuvable.", 404)
      await pool.query(`UPDATE public.employee_accounts SET face_vec = NULL, face_at = NULL WHERE user_id = $1`, [user.id])
      await pool.query(`DELETE FROM public.employee_sessions WHERE user_id = $1 AND kind = 'device'`, [user.id])
      return json({ ok: true })
    }
    if (route === "face/probe") {
      try { return json({ ok: true, ...(await faceProbe(body.image)) }) } catch (e) {
        if (e instanceof FaceError) return fail(e.message, 422)
        throw e
      }
    }
    if (route === "face/enroll") {
      // The manager scans the employee's face (the employee is in front of him).
      const user = await needUser()
      if (!user) return fail("Employé introuvable.", 404)
      const acc = await pool.query(`SELECT 1 FROM public.employee_accounts WHERE user_id = $1`, [user.id])
      if (!acc.rows.length) return fail("Créez d'abord l'accès de cet employé.", 409)
      let vec: number[]
      try { vec = await faceSignatureMany(body.images, body.image) } catch (e) {
        if (e instanceof FaceError) return fail(e.message, 422)
        throw e
      }
      await pool.query(`UPDATE public.employee_accounts SET face_vec = $2, face_at = NOW() WHERE user_id = $1`, [user.id, vec])
      return json({ ok: true, name: user.username })
    }
    if (route === "entitlement") {
      const user = await needUser()
      if (!user) return fail("Employé introuvable.", 404)
      const days = body.days === null || body.days === "" ? null : Number(body.days)
      if (days !== null && (!Number.isInteger(days) || days < 0 || days > 365)) return fail("Nombre de jours invalide.")
      await pool.query(`UPDATE public.users SET conge_jours = $2 WHERE id = $1`, [user.id, days])
      return json({ ok: true })
    }
    if (route === "solde") {
      // « Solde congé » of one or several employees, counted from today (+ the monthly days at each month's end).
      const ids: number[] = (Array.isArray(body.userIds) ? body.userIds : [body.userId]).map(Number).filter(Number.isInteger)
      if (!ids.length || ids.length > 1000) return fail("Choisissez au moins un employé.")
      const days = validSolde(body.days)
      if (days === undefined) return fail("Solde invalide (entre -365 et 365 jours).")
      const rows = (await pool.query(`SELECT id, "département" AS departement FROM public.users WHERE id = ANY($1::int[])`, [ids])).rows
      const allowed = rows.filter((r: any) => inScope(admin, r.departement)).map((r: any) => r.id)
      if (!allowed.length) return fail("Employé introuvable.", 404)
      await setSolde(allowed, days)
      return json({ ok: true, count: allowed.length })
    }
    if (route === "settings") {
      if (admin.role !== "admin") return fail("Réservé à l'administrateur.", 403)
      const days = Number(body.defaultDays)
      if (!Number.isInteger(days) || days < 0 || days > 365) return fail("Nombre de jours invalide.")
      let perMonth: number | null = null
      if (body.perMonth != null && body.perMonth !== "") {
        perMonth = Number(String(body.perMonth).replace(",", "."))
        if (!Number.isFinite(perMonth) || perMonth < 0 || perMonth > 31) return fail("Jours par mois invalides.")
      }
      const save = (k: string, v: string) => pool.query(
        `INSERT INTO public.app_settings (key, value) VALUES ($1, $2)
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`, [k, v])
      await save(DEFAULT_LEAVE_DAYS_KEY, String(days))
      if (perMonth != null) await save(MONTHLY_LEAVE_KEY, String(Math.round(perMonth * 100) / 100))
      return json({ ok: true })
    }

    if (route === "accounts/scope") {
      // Limits a manager account to some teams (empty list = every team).
      if (admin.role !== "admin") return fail("Réservé à l'administrateur.", 403)
      const list = Array.isArray(body.departments) ? body.departments.map((d: any) => String(d).slice(0, 255)).slice(0, 50) : []
      const known = (await pool.query(`SELECT DISTINCT "département" AS d FROM public.users`)).rows.map((x: any) => x.d)
      if (list.some((d: string) => !known.includes(d))) return fail("Équipe inconnue.")
      // « Gestion Accès » names the account; « Comptes & équipes » gives its id. An admin account may be limited too (empty = every team).
      const r = typeof body.username === "string" && body.username.trim()
        ? await pool.query(`UPDATE public.logins SET departments = $2 WHERE LOWER(username) = LOWER($1) RETURNING id`, [body.username.trim(), list.length ? list : null])
        : Number.isInteger(Number(body.id))
          ? await pool.query(`UPDATE public.logins SET departments = $2 WHERE id = $1 RETURNING id`, [Number(body.id), list.length ? list : null])
          : { rows: [] as any[] }
      if (!r.rows.length) return fail("Compte introuvable.", 404)
      return json({ ok: true })
    }

    if (route === "planning/import") {
      const raw = String(body.file || "").split(",").pop() || ""
      if (!raw || raw.length > 4_000_000) return fail("Fichier manquant ou trop lourd.")
      const file = Buffer.from(raw, "base64"), week = /^\d{4}-\d{2}-\d{2}$/.test(String(body.week || "")) ? String(body.week) : undefined
      let result = await readPlanning(file, admin.departments, week)
      let created = 0
      if (body.confirm && body.create && result.grid?.unknown.length) {
        // People on the sheet who are not employees yet: created with their name and team only.
        if (admin.role !== "admin") return fail("Seul l'administrateur peut créer des employés.", 403)
        if (!result.grid.team) return fail("Équipe introuvable : nommez la feuille Excel avec le nom de l'équipe.")
        // Nobody is created from a file that still has errors, nor from a file that mixes several teams.
        if (result.errors.length) return json({ ok: false, fix: true, message: "Corrigez votre fichier, puis importez-le de nouveau.", errors: result.errors, grid: result.grid || null }, 422)
        if (result.grid.team.includes(", ")) return fail("Ce fichier contient plusieurs équipes : créez d'abord les nouveaux employés dans « Employés », ou importez une équipe par fichier.")
        if (!!result.grid.week && result.grid.week < mondayIso()) return fail("Ce fichier est celui d'une semaine déjà passée. Importez la semaine en cours ou une semaine à venir.")
        created = await createMissing(result.grid.unknown, result.grid.team)
        result = await readPlanning(file, admin.departments, week)
      }
      // The file must follow the client's own layout: nothing is imported while one line is wrong.
      if (result.errors.length) return json({ ok: false, fix: true, message: "Corrigez votre fichier, puis importez-le de nouveau.", errors: result.errors, grid: result.grid || null }, 422)
      // A week already over is never imported: it would replace the planning of the current week.
      if (result.grid && !!result.grid.week && result.grid.week < mondayIso()) return fail("Ce fichier est celui d'une semaine déjà passée. Importez la semaine en cours ou une semaine à venir.")
      if (!body.confirm) return json({ ok: true, preview: true, canCreate: admin.role === "admin", ...result })
      if (!result.rows.length) return fail(result.errors[0] || (result.grid?.unknown.length ? "Aucun employé de ce fichier n'existe dans l'application." : "Aucun changement dans ce fichier."))
      if (result.grid) {
        // A weekly grid: applied at once when its week has started, otherwise on its Monday.
        const g = result.grid, later = g.scheduled
        const ins = await pool.query(
          `INSERT INTO public.planning_changes (source, label, rows, status, created_by, decided_by, decided_at, week_start, applied_at)
           VALUES ('excel', $1, $2, 'Validé', $3, $3, NOW(), $4, $5) RETURNING id`,
          [`${g.weekLabel}${g.team ? ` · ${g.team}` : ""}`.slice(0, 190), JSON.stringify(result.rows), admin.username, g.week, later ? null : new Date()])
        if (!later) await applyPlanning(result.rows)
        return json({ ok: true, id: ins.rows[0].id, applied: !later, scheduled: later, week: g.week, count: result.rows.length, created, errors: result.errors })
      }
      // The person who imports (admin or manager of the team) is the responsable: applied at once.
      // What waits for validation are the changes asked by the employees from their phone.
      const direct = true
      const label = String(body.label || body.name || "Import Excel").slice(0, 190)
      const ins = await pool.query(
        `INSERT INTO public.planning_changes (source, label, rows, status, created_by, decided_by, decided_at)
         VALUES ('excel', $1, $2, $3, $4, $5, $6) RETURNING id`,
        [label, JSON.stringify(result.rows), direct ? "Validé" : "En attente", admin.username, direct ? admin.username : null, direct ? new Date() : null])
      if (direct) await applyPlanning(result.rows)
      else await pool.query(
        `INSERT INTO public.notifications (type, title, message, user_done, url) VALUES ('schedule', 'Planning à valider', $1, $2, '/planning')`,
        [`${admin.username} propose un changement de planning pour ${result.rows.length} employé(s).`, admin.username]).catch(() => { })
      return json({ ok: true, id: ins.rows[0].id, applied: direct, count: result.rows.length, errors: result.errors })
    }
    if (route === "pointage/rules") {
      if (admin.role !== "admin") return fail("Seul l'administrateur peut changer les règles de pointage.", 403)
      return json({ ok: true, rules: await savePointageRules(body.rules) })
    }
    if (route === "forecast/rules") {
      if (admin.role !== "admin") return fail("Seul l'administrateur peut changer les règles de calcul.", 403)
      return json({ ok: true, rules: await saveRules(body.rules) })
    }
    if (route === "forecast/extra") {
      const month = String(body.month || "")
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return fail("Mois invalide.")
      const u = await pool.query(`SELECT id, "département" AS departement FROM public.users WHERE id = $1`, [Number(body.userId) || 0])
      if (!u.rows[0] || !inScope(admin, u.rows[0].departement)) return fail("Employé introuvable.", 404)
      const raw = String(body.days ?? "").replace(",", ".").trim()
      if (raw !== "" && (Number.isNaN(Number(raw)) || Math.abs(Number(raw)) > 31)) return fail("Nombre de jours invalide.")
      return json({ ok: true, extra: await saveExtraDays(u.rows[0].id, month, raw, admin.username) })
    }
    if (route === "forecast/days") {
      const month = String(body.month || "")
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return fail("Mois invalide.")
      const u = await pool.query(`SELECT id, "département" AS departement FROM public.users WHERE id = $1`, [Number(body.userId) || 0])
      if (!u.rows[0] || !inScope(admin, u.rows[0].departement)) return fail("Employé introuvable.", 404)
      if (!body.days || typeof body.days !== "object") return fail("Aucun jour choisi.")
      const manual = await saveDays(u.rows[0].id, month, body.days, admin.username)
      const changes: Record<string, string | null> = {}
      for (const [d, c] of Object.entries(body.days as Record<string, any>)) if (d.slice(0, 7) === month) changes[d] = c && "TRACSM".includes(String(c)) && String(c).length === 1 ? String(c) : null
      await applyHandDays(req, u.rows[0].id, changes)
      return json({ ok: true, manual })
    }
    if (route === "planning/leave") {
      // Planning grid: cells put on leave (C), sick leave (S) or released (null). Same store as the monthly report.
      const list = Array.isArray(body.days) ? body.days.slice(0, 600) : []
      const by = new Map<string, Record<string, string | null>>()
      for (const x of list) {
        const id = Number(x?.userId) || 0, date = String(x?.date || ""), code = x?.code === "C" || x?.code === "S" ? x.code : null
        if (!id || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue
        const key = `${id}|${date.slice(0, 7)}`
        by.set(key, { ...(by.get(key) || {}), [date]: code })
      }
      if (!by.size) return fail("Aucun jour choisi.")
      let n = 0
      for (const [key, days] of by) {
        const [id, month] = key.split("|")
        const u = await pool.query(`SELECT id, "département" AS departement FROM public.users WHERE id = $1`, [Number(id)])
        if (!u.rows[0] || !inScope(admin, u.rows[0].departement)) continue
        await saveDays(u.rows[0].id, month, days, admin.username)
        await applyHandDays(req, u.rows[0].id, days)
        n += Object.keys(days).length
      }
      return json({ ok: true, days: n })
    }
    if (route === "forecast/credit" || route === "forecast/solde") {
      const u = await pool.query(`SELECT id, "département" AS departement FROM public.users WHERE id = $1`, [Number(body.userId) || 0])
      if (!u.rows[0] || !inScope(admin, u.rows[0].departement)) return fail("Employé introuvable.", 404)
      if (route === "forecast/solde") {
        const days = validSolde(body.days)
        if (days === undefined || days === null) return fail("Solde invalide (entre -365 et 365 jours).")
        // The balance typed is what the employee has NOW: the days added before are already inside it.
        await setSolde([u.rows[0].id], days)
        return json({ ok: true })
      }
      if (!Array.isArray(body.dates) || !body.dates.length) return fail("Aucun jour choisi.")
      const n = await setCredits(u.rows[0].id, body.dates.map(String), body.on !== false, admin.username)
      return json({ ok: true, days: n })
    }
    if (route === "forecast/days/apply-all") {
      // One pass that writes every day already corrected by hand into the pay sheet (they were kept for the report only).
      if (admin.role !== "admin") return fail("Réservé à l'administrateur.", 403)
      const rows = (await pool.query(`SELECT user_id, days FROM public.pay_forecast_adjust WHERE days IS NOT NULL AND days <> '{}'::jsonb`).catch(() => ({ rows: [] as any[] }))).rows
      let n = 0
      for (const r of rows) {
        const changes: Record<string, string | null> = {}
        for (const [d, c] of Object.entries(r.days || {})) if (typeof c === "string" && HAND_REMARK[c]) { changes[d] = c; n++ }
        await applyHandDays(req, Number(r.user_id), changes)
      }
      return json({ ok: true, employees: rows.length, days: n })
    }
    if (route === "forecast/adjust") {
      const month = String(body.month || "")
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return fail("Mois invalide.")
      const u = await pool.query(`SELECT id, "département" AS departement FROM public.users WHERE id = $1`, [Number(body.userId) || 0])
      if (!u.rows[0] || !inScope(admin, u.rows[0].departement)) return fail("Employé introuvable.", 404)
      if (body.salary !== undefined && body.salary !== null && body.salary !== "") {
        if (admin.role !== "admin") return fail("Seul l'administrateur peut changer un salaire.", 403)
        const salary = Number(body.salary)
        if (!Number.isFinite(salary) || salary < 0 || salary > 1e6) return fail("Salaire invalide.")
        await pool.query(`UPDATE public.users SET base_salary = $2 WHERE id = $1`, [u.rows[0].id, salary])
      }
      // Money corrections belong to the administrator only.
      if (admin.role !== "admin" && (body.start || Number(body.amount) || body.note)) return fail("Seul l'administrateur peut corriger un montant.", 403)
      if (body.start && (String(body.start).slice(0, 7) !== month || !/^\d{4}-\d{2}-\d{2}$/.test(String(body.start)))) return fail("Le premier jour compté doit être dans le mois affiché.")
      await saveAdjust(u.rows[0].id, month, { start: body.start || null, amount: body.amount, note: body.note }, admin.username)
      return json({ ok: true })
    }
    if (route === "planning/week") {
      const saved = await saveWeek(String(body.week || ""), body.rows, admin)
      if (!("error" in saved)) notifyPlanning(saved.id).catch((e) => console.error("[planning] notification", e))
      if ("error" in saved) return fail(saved.error as string)
      return json({ ok: true, ...saved })
    }
    if (parts[0] === "planning" && parts[2] === "decide" && /^\d+$/.test(parts[1] || "")) {
      const r = await pool.query(`SELECT * FROM public.planning_changes WHERE id = $1`, [parts[1]])
      const change = r.rows[0]
      // A manager validates the changes of his own teams; an admin validates everything.
      if (!change || !(change.rows as any[]).every((x) => inScope(admin, x.department))) return fail("Changement introuvable.", 404)
      if (change.status !== "En attente") return fail("Ce changement a déjà été traité.", 409)
      const ok = body.decision === "approve"
      if (!ok && body.decision !== "refuse") return fail("Décision invalide.")
      const done = await pool.query(
        `UPDATE public.planning_changes SET status = $2, decided_by = $3, decided_at = NOW(), note = $4 WHERE id = $1 AND status = 'En attente' RETURNING id`,
        [change.id, ok ? "Validé" : "Refusé", admin.username, String(body.note || "").trim().slice(0, 500) || null])
      if (done.rows.length && ok) await applyPlanning(change.rows)
      // A planning imported from Excel and validated: everyone whose days changed is told.
      if (done.rows.length && ok && change.source !== "employe") notifyPlanning(change.id).catch((e) => console.error("[planning] notification", e))
      // L'employé qui l'a demandé depuis son téléphone est prévenu.
      if (done.rows.length && change.source === "employe") {
        for (const x of change.rows as any[]) {
          if (x?.userId) pushToEmployee(Number(x.userId), {
            title: ok ? "Planning : demande acceptée ✅" : "Planning : demande refusée",
            body: `${String(change.label || "Votre demande de changement de planning").replace(/^Demande de [^:]+: /, "")}${String(body.note || "").trim() ? ` — ${String(body.note).trim().slice(0, 120)}` : ""}`,
            url: "/espace", tag: `planning-${change.id}`,
          }, "planning")
        }
      }
      return json({ ok: true })
    }

    if (parts[0] === "leaves" && /^\d+$/.test(parts[1] || "")) {
      const r = await pool.query(
        `SELECT l.*, u."département" AS departement FROM public.leave_requests l JOIN public.users u ON u.id = l.user_id WHERE l.id = $1`, [parts[1]])
      const leave = r.rows[0]
      if (!leave || !inScope(admin, leave.departement)) return fail("Demande introuvable.", 404)
      const note = String(body.note || "").trim().slice(0, 500) || null
      const start = parseDay(iso(new Date(leave.start_date)))!, end = parseDay(iso(new Date(leave.end_date)))!

      if (parts[2] === "decide") {
        if (leave.status !== "En attente") return fail("Cette demande a déjà été traitée.", 409)
        if (body.decision === "refuse") {
          const done = await pool.query(
            `UPDATE public.leave_requests SET status = 'Refusé', decided_by = $2, decided_at = NOW(), decision_note = $3 WHERE id = $1 AND status = 'En attente' RETURNING id`,
            [leave.id, admin.username, note])
          if (!done.rows.length) return fail("Cette demande a déjà été traitée.", 409)
        } else if (body.decision === "approve") {
          // Taken first, so two clicks (or an approval racing a refusal) cannot both go through.
          const taken = await pool.query(
            `UPDATE public.leave_requests SET status = 'Approuvé', decided_by = $2, decided_at = NOW() WHERE id = $1 AND status = 'En attente' RETURNING id`,
            [leave.id, admin.username])
          if (!taken.rows.length) return fail("Cette demande a déjà été traitée.", 409)
          try {
          const paid = typeof body.paid === "boolean" ? body.paid : leave.type !== "Congé sans solde"
          let days = await workingDays(leave.user_id, start, end)
          // The manager ticked the exact days of the leave in the approval window: his choice replaces the proposal.
          if (Array.isArray(body.dates)) {
            const a = iso(start), b = iso(end)
            const picked = [...new Set((body.dates as any[]).map((d) => String(d)).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= a && d <= b))].sort()
            if (!picked.length) {
              await pool.query(`UPDATE public.leave_requests SET status = 'En attente', decided_by = NULL, decided_at = NULL WHERE id = $1`, [leave.id])
              return fail("Cochez au moins un jour de congé.")
            }
            days = picked
          }
          // A day the employee really pointed (a leave declared afterwards, e.g. sick leave) stays a worked day.
          const pointed = new Set<string>()
          for (const day of days.filter((d) => d <= iso(new Date()))) {
            const t = payrollTable(day)
            const row = await pool.query(`SELECT 1 FROM public."${t}" WHERE user_id = $1 AND date = $2 AND clock_in IS NOT NULL AND clock_in <> '' AND present > 0`, [leave.user_id, day]).catch(() => ({ rows: [] as any[] }))
            if (row.rows.length) pointed.add(day)
          }
          days = days.filter((d) => !pointed.has(d))
          const u = await pool.query(`SELECT username FROM public.users WHERE id = $1`, [leave.user_id])
          const ids: number[] = []
          // One line per working day in the absences register, so the payroll counts the leave.
          for (const day of days) {
            const ins = await pool.query(
              `INSERT INTO public.absents (user_id, username, date, type, reason) VALUES ($1, $2, $3::timestamp, $4, $5)
               ON CONFLICT ON CONSTRAINT unique_user_date_absent DO UPDATE SET type = EXCLUDED.type, reason = EXCLUDED.reason, auto = FALSE
               RETURNING id`,
              [leave.user_id, u.rows[0]?.username || "", day, paid ? "Justifié" : "Absence", `Manual: ${leave.type}`])
            ids.push(ins.rows[0].id)
          }
          await pool.query(
            `UPDATE public.leave_requests SET status = 'Approuvé', paid = $2, days = $3, decided_by = $4, decided_at = NOW(),
                    decision_note = $5, absent_ids = $6, leave_dates = $7::date[] WHERE id = $1`,
            [leave.id, paid, days.length, admin.username, note, ids, days])
          await applyLeaveToPayroll(leave.user_id, u.rows[0]?.username || "", days, leave.type, paid)
          } catch (e) {
            // Something failed half-way: the request goes back to waiting instead of staying approved without its days.
            await pool.query(`UPDATE public.leave_requests SET status = 'En attente', decided_by = NULL, decided_at = NULL WHERE id = $1`, [leave.id]).catch(() => { })
            throw e
          }
        } else return fail("Décision invalide.")
        await pool.query(
          `INSERT INTO public.notifications (type, title, message, user_id, user_done, url)
           VALUES ('system', $1, $2, $3, $4, '/conges')`,
          [body.decision === "approve" ? "Congé approuvé" : "Congé refusé",
          `Demande de ${leave.type.toLowerCase()} du ${iso(start)} au ${iso(end)} : ${body.decision === "approve" ? "approuvée" : "refusée"}.`,
          leave.user_id, admin.username]).catch(() => { })
        pushToEmployee(Number(leave.user_id), {
          title: body.decision === "approve" ? "Congé accepté ✅" : "Congé refusé",
          body: `${leave.type} du ${start.toLocaleDateString("fr-FR")} au ${end.toLocaleDateString("fr-FR")}${note ? ` — ${note.slice(0, 120)}` : ""}`,
          url: "/espace", tag: `conge-${leave.id}`,
        }, "conge")
        return json({ ok: true })
      }
      if (parts[2] === "revoke") {
        if (leave.status !== "Approuvé") return fail("Seul un congé approuvé peut être annulé ici.", 409)
        await pool.query(
          `UPDATE public.leave_requests SET status = 'Annulé', decided_by = $2, decided_at = NOW(), decision_note = $3, absent_ids = '{}' WHERE id = $1`,
          [leave.id, admin.username, note])
        await releaseLeaveDays(req, leave, leave.leave_dates?.length ? leave.leave_dates.map((d: any) => iso(new Date(d))) : await workingDays(leave.user_id, start, end))
        return json({ ok: true })
      }
    }
    return fail("Introuvable.", 404)
  } catch (e) {
    console.error("[conges] POST", route, e)
    return fail("Erreur du serveur.", 500)
  }
}
