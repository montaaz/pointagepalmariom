/**
 * ESPACE EMPLOYÉ — API used by the employee's phone (/espace).
 * Every answer is limited to the signed-in employee: the user id is read from
 * the session, never from the request.
 */
import { markPushSeen } from "@/lib/push"
import { NextRequest, NextResponse } from "next/server"
import {
  db, ensureEspaceTables, currentEmployee, deviceEmployee, openEmployeeSession, closeEmployeeSession,
  verifyPassword, hashPassword, passwordProblem, registerFailure, isLocked, sameOrigin,
  faceSignature, faceSignatureMany, faceProbe, cosine, FACE_THRESHOLD, FaceError,
  iso, parseDay, weekPlan, workingDays, leaveBalance, publicLeave, LEAVE_TYPES, monthView, tableExists, DAY_KEYS } from "@/lib/espace"
import { currentPlans, WEEK, applyDueWeeks, upcomingWeeks, weekLeaves, mondayIso } from "@/lib/planning"

export const dynamic = "force-dynamic"
const pool = db()
const json = (body: any, status = 200) =>
  NextResponse.json(body, { status, headers: { "cache-control": "no-store" } })
const fail = (message: string, status = 400) => json({ ok: false, message }, status)
const BAD_LOGIN = "Identifiant ou mot de passe incorrect."
const LOCKED = "Trop de tentatives. Réessayez dans 15 minutes ou contactez votre responsable."

const me = (u: any, deviceTrusted: boolean) => ({
  id: u.id, name: u.username, department: u.departement || "", login: u.login,
  mustChange: u.must_change, hasFace: u.has_face, deviceTrusted,
})

async function todayPunches(user: any) {
  const now = new Date()
  const table = `${now.getFullYear()}_${String(now.getMonth() + 1).padStart(2, "0")}_${String(now.getDate()).padStart(2, "0")}`
  if (!(await tableExists(table))) return []
  const r = await pool.query(`SELECT device_time FROM public."${table}" WHERE user_id = $1 ORDER BY device_time`, [user.id])
  return r.rows.map((x: any) => {
    const d = new Date(x.device_time)
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`
  })
}

// --------------------------------------------------------------------- GET
export async function GET(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  const parts = (await ctx.params).path
  const route = parts.join("/")
  try {
    await ensureEspaceTables()
    if (route === "me") {
      const user = await currentEmployee()
      const device = await deviceEmployee()
      if (!user) {
        // Not signed in: say only whether this phone can offer Face ID, and for whom.
        return json({
          ok: true, user: null,
          device: device?.has_face ? { name: String(device.username).split(" ")[0] } : null,
        })
      }
      // The employee has their space open: what reached their phone is counted as seen (follow-up page of the admin).
      markPushSeen(Number(user.id)).catch(() => { })
      return json({ ok: true, user: me(user, device?.id === user.id) })
    }

    const user = await currentEmployee()
    if (!user) return fail("Session expirée. Reconnectez-vous.", 401)

    if (route === "photo") {
      const r = await pool.query(`SELECT photo FROM public.users WHERE id = $1`, [user.id])
      return json({ ok: true, photo: r.rows[0]?.photo || null })
    }
    if (route === "month") {
      const m = req.nextUrl.searchParams.get("m") || iso(new Date()).slice(0, 7)
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(m)) return fail("Mois invalide.")
      return json({ ok: true, ...(await monthView(user, m)), today: iso(new Date()), punches: await todayPunches(user) })
    }
    if (route === "planning") {
      await applyDueWeeks()
      const plan = await weekPlan(user.id)
      const ahead = await upcomingWeeks(user.id)      // weeks imported in advance
      const leaves = (await pool.query(
        `SELECT type, start_date, end_date FROM public.leave_requests
          WHERE user_id = $1 AND status = 'Approuvé' AND end_date >= CURRENT_DATE`, [user.id])).rows
      const next: any[] = []
      const d = new Date()
      for (let i = 0; i < 14; i++, d.setDate(d.getDate() + 1)) {
        const key = iso(d)
        let p = plan[d.getDay()]
        const wk = [...ahead].reverse().find((w) => w.weekStart <= key)
        const v = wk?.days[DAY_KEYS[d.getDay()]]
        if (v) p = { ...p, shift: v.shift || "—", rest: (v.shift || "").toLowerCase() === "repos", slots: v.in && v.out ? [`${v.in} – ${v.out}`] : [] }
        const leave = !p.rest && leaves.find((l: any) => iso(new Date(l.start_date)) <= key && key <= iso(new Date(l.end_date)))
        next.push({ date: key, day: p.name, shift: leave ? leave.type : p.shift, rest: p.rest, leave: !!leave, slots: leave ? [] : p.slots })
      }
      const mine = await pool.query(
        `SELECT id, rows, status, note, created_at FROM public.planning_changes
          WHERE source = 'employe' AND (rows->0->>'userId')::int = $1 ORDER BY created_at DESC LIMIT 10`, [user.id])
      const requests = mine.rows.map((c: any) => {
        const row = c.rows[0], key = row.changed[0]
        return { id: c.id, day: WEEK.find((d) => d.key === key)?.name || key, from: row.before[key]?.shift || "—", to: row.after[key]?.shift, reason: row.reason || "", status: c.status, note: c.note || "", createdAt: c.created_at }
      })
      return json({ ok: true, week: plan, next, requests })
    }
    if (parts[0] === "leaves" && parts[2] === "certificate" && /^\d+$/.test(parts[1] || "")) {
      const r = await pool.query(`SELECT certificate, certificate_name FROM public.leave_requests WHERE id = $1 AND user_id = $2`, [parts[1], user.id])
      if (!r.rows[0]?.certificate) return fail("Aucun certificat.", 404)
      return json({ ok: true, file: r.rows[0].certificate, name: r.rows[0].certificate_name })
    }
    if (route === "leaves") {
      const r = await pool.query(`SELECT id, user_id, type, start_date, end_date, days, reason, status, decision_note, decided_at, created_at, certificate_name FROM public.leave_requests WHERE user_id = $1 ORDER BY created_at DESC LIMIT 100`, [user.id])
      return json({ ok: true, balance: await leaveBalance(user), types: LEAVE_TYPES, items: r.rows.map(publicLeave) })
    }
    return fail("Introuvable.", 404)
  } catch (e) {
    console.error("[espace] GET", route, e)
    return fail("Erreur du serveur.", 500)
  }
}

// -------------------------------------------------------------------- POST
export async function POST(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  const parts = (await ctx.params).path
  const route = parts.join("/")
  if (!sameOrigin(req)) return fail("Requête refusée.", 403)
  let body: any = {}
  try { body = await req.json() } catch { }
  try {
    await ensureEspaceTables()

    if (route === "login") {
      const login = String(body.login || "").trim().toLowerCase()
      const password = String(body.password || "")
      if (!login || !password || login.length > 120 || password.length > 200) return fail(BAD_LOGIN, 401)
      const phone = login.replace(/[^0-9]/g, "")
      const r = await pool.query(
        `SELECT a.*, u.is_blocked FROM public.employee_accounts a JOIN public.users u ON u.id = a.user_id
          WHERE LOWER(a.login) = $1
             OR ($2 <> '' AND LENGTH($2) >= 8 AND regexp_replace(COALESCE(u.phone, ''), '[^0-9]', '', 'g') = $2)
          LIMIT 2`, [login, phone])
      const acc = r.rows.length === 1 ? r.rows[0] : null
      if (!acc) { hashPassword(password); return fail(BAD_LOGIN, 401) } // same cost whether the account exists or not
      if (isLocked(acc)) return fail(LOCKED, 429)
      if (acc.is_blocked) return fail("Votre accès est bloqué. Contactez votre responsable.", 403)
      if (!verifyPassword(password, acc.password_hash)) {
        await registerFailure(acc.user_id)
        return fail(BAD_LOGIN, 401)
      }
      await openEmployeeSession(acc.user_id, true)
      return json({ ok: true })
    }

    if (route === "face-login") {
      // Face ID only opens the account this phone was already trusted for.
      const dev = await deviceEmployee()
      if (!dev || !dev.has_face) return fail("Face ID n'est pas activé sur ce téléphone. Connectez-vous avec votre mot de passe.", 401)
      if (isLocked(dev)) return fail(LOCKED, 429)
      let vec: number[]
      try { vec = await faceSignature(body.image) } catch (e) {
        if (e instanceof FaceError) return fail(e.message, 422)
        throw e
      }
      const score = cosine(vec, dev.face_vec)
      if (score < FACE_THRESHOLD) {
        await registerFailure(dev.id)
        return fail("Visage non reconnu. Réessayez face à la lumière, ou utilisez votre mot de passe.", 401)
      }
      await openEmployeeSession(dev.id, false)
      return json({ ok: true })
    }

    if (route === "face/probe") {
      // Guidance while scanning: for the signed-in employee, or on a phone already trusted for Face ID.
      const who = (await currentEmployee()) || (await deviceEmployee())
      if (!who) return fail("Session expirée. Reconnectez-vous.", 401)
      try { return json({ ok: true, ...(await faceProbe(body.image)) }) } catch (e) {
        if (e instanceof FaceError) return fail(e.message, 422)
        throw e
      }
    }

    if (route === "logout") {
      await closeEmployeeSession(!!body.forgetDevice)
      return json({ ok: true })
    }

    const user = await currentEmployee()
    if (!user) return fail("Session expirée. Reconnectez-vous.", 401)

    if (route === "password") {
      if (!verifyPassword(String(body.current || ""), user.password_hash)) {
        await registerFailure(user.id)
        return fail("Mot de passe actuel incorrect.", 401)
      }
      const problem = passwordProblem(body.next)
      if (problem) return fail(problem)
      if (body.next === body.current) return fail("Choisissez un mot de passe différent de l'ancien.")
      await pool.query(`UPDATE public.employee_accounts SET password_hash = $2, must_change = FALSE, failed = 0 WHERE user_id = $1`,
        [user.id, hashPassword(body.next)])
      // every other phone is signed out
      await pool.query(`DELETE FROM public.employee_sessions WHERE user_id = $1`, [user.id])
      await openEmployeeSession(user.id, true)
      return json({ ok: true })
    }

    if (user.must_change) return fail("Choisissez d'abord votre mot de passe personnel.", 403)

    if (route === "identifiant") {
      // The employee changes the identifier he signs in with; his password confirms it is him.
      if (!verifyPassword(String(body.current || ""), user.password_hash)) {
        await registerFailure(user.id)
        return fail("Mot de passe incorrect.", 401)
      }
      const wanted = String(body.login || "").trim().toLowerCase()
      if (!/^[a-z0-9._-]{3,60}$/.test(wanted)) return fail("Identifiant : 3 à 60 caractères, lettres minuscules, chiffres, point ou tiret.")
      if ((await pool.query(`SELECT 1 FROM public.employee_accounts WHERE LOWER(login) = $1 AND user_id <> $2`, [wanted, user.id])).rows.length) return fail("Cet identifiant est déjà utilisé.", 409)
      await pool.query(`UPDATE public.employee_accounts SET login = $2 WHERE user_id = $1`, [user.id, wanted])
      return json({ ok: true, login: wanted })
    }

    if (route === "face") {
      // Turning Face ID on asks for the password again.
      if (!verifyPassword(String(body.password || ""), user.password_hash)) {
        await registerFailure(user.id)
        return fail("Mot de passe incorrect.", 401)
      }
      let vec: number[]
      try { vec = await faceSignatureMany(body.images, body.image) } catch (e) {
        if (e instanceof FaceError) return fail(e.message, 422)
        throw e
      }
      await pool.query(`UPDATE public.employee_accounts SET face_vec = $2, face_at = NOW() WHERE user_id = $1`, [user.id, vec])
      if ((await deviceEmployee())?.id !== user.id) await openEmployeeSession(user.id, true)
      return json({ ok: true })
    }
    if (route === "face/remove") {
      await pool.query(`UPDATE public.employee_accounts SET face_vec = NULL, face_at = NULL WHERE user_id = $1`, [user.id])
      return json({ ok: true })
    }

    if (route === "planning-request") {
      // The employee asks to change one day of his week; the manager validates before anything changes.
      const day = WEEK.find((d) => d.key === body.day)
      const wanted = String(body.shift || "")
      if (!day || !["Repos", "Matin", "Soir"].includes(wanted)) return fail("Choisissez un jour et un poste.")
      const reason = String(body.reason || "").trim().slice(0, 300)
      if (reason.length < 3) return fail("Expliquez votre demande en quelques mots.")
      const me = (await currentPlans(null)).find((p) => p.id === user.id)
      if (!me) return fail("Planning introuvable.", 404)
      if ((me.days[day.key].shift || "") === wanted) return fail(`Vous êtes déjà en « ${wanted} » le ${day.name.toLowerCase()}.`)
      // A validated leave blocks the planning: no work can be asked on that day.
      const onLeave = (await weekLeaves(mondayIso())).get(user.id)?.[day.key]
      if (wanted !== "Repos" && onLeave && !onLeave.pending) return fail(`Vous êtes en ${onLeave.type.toLowerCase()} le ${day.name.toLowerCase()} : aucun poste ne peut être demandé ce jour-là.`)
      const waiting = await pool.query(
        `SELECT COUNT(*)::int AS n FROM public.planning_changes WHERE source = 'employe' AND status = 'En attente' AND (rows->0->>'userId')::int = $1`, [user.id])
      if (waiting.rows[0].n >= 3) return fail("Vous avez déjà 3 demandes en attente.")
      const after = { ...me.days, [day.key]: { shift: wanted, in: null, out: null } }
      const row = { userId: me.id, name: me.name, department: me.department, before: me.days, after, changed: [day.key], reason }
      await pool.query(
        `INSERT INTO public.planning_changes (source, label, rows, created_by) VALUES ('employe', $1, $2, $3)`,
        [`Demande de ${me.name} : ${day.name} en « ${wanted} »`, JSON.stringify([row]), me.name])
      await pool.query(
        `INSERT INTO public.notifications (type, title, message, user_id, user_done, url) VALUES ('schedule', 'Changement de planning demandé', $1, $2, $3, '/planning')`,
        [`${me.name} demande à passer en « ${wanted} » le ${day.name.toLowerCase()} : ${reason}`, user.id, me.name]).catch(() => { })
      return json({ ok: true })
    }

    if (route === "leaves") {
      const type = String(body.type || "")
      if (!(LEAVE_TYPES as readonly string[]).includes(type)) return fail("Type de congé invalide.")
      const start = parseDay(body.start), end = parseDay(body.end)
      if (!start || !end) return fail("Dates invalides.")
      if (end < start) return fail("La date de fin est avant la date de début.")
      const todayD = parseDay(iso(new Date()))!
      if (start < todayD && type !== "Congé maladie") return fail("La date de début est déjà passée.")
      if ((todayD.getTime() - start.getTime()) / 86400000 > 30) return fail("Un congé maladie ne peut pas être déclaré plus de 30 jours après son début. Voyez votre responsable.")
      if ((end.getTime() - start.getTime()) / 86400000 > 60) return fail("Une demande ne peut pas dépasser 60 jours.")
      const reason = String(body.reason || "").trim().slice(0, 500)
      // Sick leave: the medical certificate (photo or PDF) comes with the request.
      let certificate: string | null = null, certificateName: string | null = null
      if (type === "Congé maladie") {
        const file = String(body.certificate || "")
        if (!/^data:(image\/(jpeg|png|webp)|application\/pdf);base64,[A-Za-z0-9+/=]+$/.test(file)) return fail("Ajoutez la photo ou le PDF de votre certificat médical.")
        if (file.length > 5_500_000) return fail("Certificat trop lourd (4 Mo maximum).")
        certificate = file
        certificateName = String(body.certificateName || "certificat").replace(/[^\w.\- ]+/g, "_").slice(0, 150)
      }
      const days = await workingDays(user.id, start, end)
      if (days.length === 0) return fail("Cette période ne contient que vos jours de repos.")
      const overlap = await pool.query(
        `SELECT 1 FROM public.leave_requests WHERE user_id = $1 AND status IN ('En attente', 'Approuvé')
            AND start_date <= $3 AND end_date >= $2 LIMIT 1`, [user.id, iso(start), iso(end)])
      if (overlap.rows.length) return fail("Vous avez déjà une demande sur ces dates.")
      if (type === "Congé annuel") {
        // The balance of the year the leave starts in (a request made in December for January uses next year's days).
        const b = await leaveBalance(user, start.getFullYear())
        if (b.remaining != null && days.length > b.remaining - b.pending)
          return fail(`Solde insuffisant : il vous reste ${Math.max(0, b.remaining - b.pending)} jour(s) disponibles.`)
      }
      const r = await pool.query(
        `INSERT INTO public.leave_requests (user_id, type, start_date, end_date, days, reason, certificate, certificate_name, leave_dates)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::date[])
         RETURNING id, type, start_date, end_date, days, reason, status, decision_note, decided_at, created_at, certificate_name`,
        [user.id, type, iso(start), iso(end), days.length, reason || null, certificate, certificateName, days])
      await pool.query(
        `INSERT INTO public.notifications (type, title, message, user_id, user_done, url)
         VALUES ('system', 'Nouvelle demande de congé', $1, $2, $3, '/conges')`,
        [`${user.username} demande ${days.length} jour(s) de ${type.toLowerCase()} du ${iso(start)} au ${iso(end)}.`, user.id, user.username]).catch(() => { })
      return json({ ok: true, item: publicLeave(r.rows[0]) })
    }

    if (parts[0] === "leaves" && parts[2] === "cancel" && /^\d+$/.test(parts[1] || "")) {
      const r = await pool.query(
        `UPDATE public.leave_requests SET status = 'Annulé', decided_at = NOW()
          WHERE id = $1 AND user_id = $2 AND status = 'En attente' RETURNING id`, [parts[1], user.id])
      if (!r.rows.length) return fail("Cette demande ne peut plus être annulée. Contactez votre responsable.", 409)
      return json({ ok: true })
    }

    return fail("Introuvable.", 404)
  } catch (e) {
    console.error("[espace] POST", route, e)
    return fail("Erreur du serveur.", 500)
  }
}
