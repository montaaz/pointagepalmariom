/**
 * ESPACE EMPLOYÉ — server side.
 *
 * Employee accounts (identifiant + mot de passe, Face ID), sessions, leave
 * requests. Everything here is checked on the server: the employee's identity
 * always comes from the signed-in session, never from a value sent by the page.
 *
 * Passwords are stored hashed (scrypt). Face ID stores a 128-number signature
 * computed by the face service (face-service/), never the photo.
 */
import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto"
import { cookies, headers } from "next/headers"
import createPool from "./db"

const pool = createPool()
export const db = () => pool

export const EMP_COOKIE = "pe_session"
export const DEVICE_COOKIE = "pe_device"
export const ADMIN_COOKIE = "pa_session"
const SESSION_HOURS = 12
const DEVICE_DAYS = 365
const MAX_FAILS = 5
const LOCK_MINUTES = 15

export const LEAVE_TYPES = ["Congé annuel", "Congé maladie", "Congé exceptionnel", "Congé sans solde"] as const
export const DEFAULT_LEAVE_DAYS_KEY = "conge_jours_par_an"
/** Days of leave earned at the end of each month, for employees who have a « solde congé ». */
export const MONTHLY_LEAVE_KEY = "conge_par_mois"
export const DEFAULT_MONTHLY_LEAVE = 1.5

// ------------------------------------------------------------------ schema
let initPromise: Promise<void> | null = null
export const ensureEspaceTables = () => {
  if (initPromise) return initPromise
  initPromise = (async () => {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS public.app_settings (
        key VARCHAR(100) PRIMARY KEY, value TEXT NOT NULL, updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS public.employee_accounts (
        user_id       INTEGER PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
        login         VARCHAR(120) NOT NULL,
        password_hash TEXT NOT NULL,
        must_change   BOOLEAN NOT NULL DEFAULT TRUE,
        face_vec      REAL[],
        face_at       TIMESTAMP,
        failed        INTEGER NOT NULL DEFAULT 0,
        locked_until  TIMESTAMP,
        last_login    TIMESTAMP,
        created_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_employee_accounts_login ON public.employee_accounts (LOWER(login));
      CREATE TABLE IF NOT EXISTS public.employee_sessions (
        id         SERIAL PRIMARY KEY,
        token_hash CHAR(64) NOT NULL UNIQUE,
        user_id    INTEGER NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
        kind       VARCHAR(10) NOT NULL DEFAULT 'session',
        expires_at TIMESTAMP NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_employee_sessions_user ON public.employee_sessions (user_id);
      CREATE TABLE IF NOT EXISTS public.admin_sessions (
        id         SERIAL PRIMARY KEY,
        token_hash CHAR(64) NOT NULL UNIQUE,
        username   VARCHAR(255) NOT NULL,
        role       VARCHAR(50) NOT NULL,
        expires_at TIMESTAMP NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE IF NOT EXISTS public.leave_requests (
        id            SERIAL PRIMARY KEY,
        user_id       INTEGER NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
        type          VARCHAR(40) NOT NULL,
        start_date    DATE NOT NULL,
        end_date      DATE NOT NULL,
        days          NUMERIC(5,1) NOT NULL,
        reason        TEXT,
        status        VARCHAR(20) NOT NULL DEFAULT 'En attente',
        paid          BOOLEAN,
        decided_by    VARCHAR(255),
        decided_at    TIMESTAMP,
        decision_note TEXT,
        absent_ids    INTEGER[] NOT NULL DEFAULT '{}',
        created_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        CHECK (end_date >= start_date)
      );
      CREATE INDEX IF NOT EXISTS idx_leave_requests_user ON public.leave_requests (user_id, start_date DESC);
      CREATE INDEX IF NOT EXISTS idx_leave_requests_status ON public.leave_requests (status, created_at DESC);
      ALTER TABLE public.users ADD COLUMN IF NOT EXISTS conge_jours INTEGER;
      ALTER TABLE public.users ADD COLUMN IF NOT EXISTS solde_conge NUMERIC(7,2);
      ALTER TABLE public.users ADD COLUMN IF NOT EXISTS solde_conge_at DATE;
      ALTER TABLE public.users ADD COLUMN IF NOT EXISTS solde_conge_ts TIMESTAMPTZ;
      CREATE TABLE IF NOT EXISTS public.solde_credits (
        user_id INTEGER NOT NULL, date DATE NOT NULL, created_by TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (user_id, date));
      ALTER TABLE public.leave_requests ADD COLUMN IF NOT EXISTS certificate TEXT;
      ALTER TABLE public.leave_requests ADD COLUMN IF NOT EXISTS certificate_name VARCHAR(160);
      ALTER TABLE public.leave_requests ADD COLUMN IF NOT EXISTS leave_dates DATE[];
      ALTER TABLE public.logins ADD COLUMN IF NOT EXISTS departments TEXT[];
      CREATE TABLE IF NOT EXISTS public.planning_changes (
        id          SERIAL PRIMARY KEY,
        source      VARCHAR(20) NOT NULL DEFAULT 'excel',
        label       VARCHAR(200),
        rows        JSONB NOT NULL,
        status      VARCHAR(20) NOT NULL DEFAULT 'En attente',
        created_by  VARCHAR(255) NOT NULL,
        created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        decided_by  VARCHAR(255),
        decided_at  TIMESTAMP,
        note        TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_planning_changes_status ON public.planning_changes (status, created_at DESC);
      ALTER TABLE public.planning_changes ADD COLUMN IF NOT EXISTS week_start DATE;
      ALTER TABLE public.planning_changes ADD COLUMN IF NOT EXISTS applied_at TIMESTAMP;
    `)
    // Admin / manager passwords used to be stored in clear text: hash every one that still is.
    const clear = await pool.query(`SELECT id, password FROM public.logins WHERE password NOT LIKE 'scrypt$%'`)
    for (const row of clear.rows) {
      await pool.query(`UPDATE public.logins SET password = $2 WHERE id = $1 AND password = $3`, [row.id, hashPassword(row.password), row.password])
    }
  })().catch((e) => { initPromise = null; throw e })
  // Leaves decided before « leave_dates » existed get their exact days once, in the background.
  initPromise.then(() => fillLeaveDates()).catch(() => { })
  return initPromise
}

/**
 * The exact days a leave counts (its working days) are kept with the request in « leave_dates »: the planning,
 * the reports and the daily status all read the same list, so a rest day inside the period is never shown as leave.
 * Requests saved before that column existed are completed here.
 */
export async function fillLeaveDates() {
  const r = await pool.query(`SELECT id, user_id, start_date, end_date FROM public.leave_requests WHERE leave_dates IS NULL AND status IN ('Approuvé', 'En attente')`).catch(() => ({ rows: [] as any[] }))
  for (const l of r.rows) {
    try {
      const days = await workingDays(Number(l.user_id), new Date(l.start_date), new Date(l.end_date))
      await pool.query(`UPDATE public.leave_requests SET leave_dates = $2::date[] WHERE id = $1 AND leave_dates IS NULL`, [l.id, days])
    } catch (e) { console.error("[leave_dates]", l.id, e) }
  }
}

// --------------------------------------------------------------- passwords
export const hashPassword = (password: string) => {
  const salt = randomBytes(16)
  const hash = scryptSync(password, salt, 64)
  return `scrypt$${salt.toString("hex")}$${hash.toString("hex")}`
}
export const verifyPassword = (password: string, stored: string) => {
  const [algo, saltHex, hashHex] = (stored || "").split("$")
  if (algo !== "scrypt" || !saltHex || !hashHex) return false
  const expected = Buffer.from(hashHex, "hex")
  const got = scryptSync(password, Buffer.from(saltHex, "hex"), expected.length)
  return timingSafeEqual(got, expected)
}
/** Readable temporary password, without look-alike characters. */
export const tempPassword = () => {
  const abc = "ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789"
  const b = randomBytes(10)
  return Array.from(b, (x) => abc[x % abc.length]).join("")
}
export const passwordProblem = (p: string) =>
  typeof p !== "string" || p.length < 8 ? "Le mot de passe doit contenir au moins 8 caractères."
    : p.length > 200 ? "Mot de passe trop long."
      : !/[0-9]/.test(p) || !/[A-Za-zÀ-ÿ]/.test(p) ? "Le mot de passe doit contenir des lettres et des chiffres."
        : null

// ---------------------------------------------------------------- sessions
const sha = (s: string) => createHash("sha256").update(s).digest("hex")
// Cookie « Secure » dès que la requête arrive en https (nginx envoie X-Forwarded-Proto).
// En http (adresse IP du réseau / Tailscale), ESPACE_INSECURE_COOKIES=1 garde la connexion possible.
async function cookieOpts(maxAgeSeconds: number) {
  const proto = ((await headers()).get("x-forwarded-proto") || "").split(",")[0].trim()
  const secure = process.env.NODE_ENV === "production" && (proto === "https" || process.env.ESPACE_INSECURE_COOKIES !== "1")
  return { httpOnly: true, sameSite: "lax" as const, secure, path: "/", maxAge: maxAgeSeconds }
}

export async function openEmployeeSession(userId: number, trustDevice: boolean) {
  const jar = await cookies()
  const token = randomBytes(32).toString("hex")
  await pool.query(
    `INSERT INTO public.employee_sessions (token_hash, user_id, kind, expires_at) VALUES ($1, $2, 'session', NOW() + ($3 || ' hours')::interval)`,
    [sha(token), userId, String(SESSION_HOURS)])
  jar.set(EMP_COOKIE, token, await cookieOpts(SESSION_HOURS * 3600))
  if (trustDevice) {
    const dev = randomBytes(32).toString("hex")
    await pool.query(
      `INSERT INTO public.employee_sessions (token_hash, user_id, kind, expires_at) VALUES ($1, $2, 'device', NOW() + ($3 || ' days')::interval)`,
      [sha(dev), userId, String(DEVICE_DAYS)])
    jar.set(DEVICE_COOKIE, dev, await cookieOpts(DEVICE_DAYS * 86400))
  }
  await pool.query(`UPDATE public.employee_accounts SET last_login = NOW(), failed = 0, locked_until = NULL WHERE user_id = $1`, [userId])
  pool.query(`DELETE FROM public.employee_sessions WHERE expires_at < NOW()`).catch(() => { })
}

async function userFromCookie(name: string, kind: "session" | "device") {
  const jar = await cookies()
  const token = jar.get(name)?.value
  if (!token || !/^[0-9a-f]{64}$/.test(token)) return null
  await ensureEspaceTables()
  const res = await pool.query(
    `SELECT u.id, u.username, u."département" AS departement, u.role, u.is_blocked, u.conge_jours,
            a.login, a.must_change, (a.face_vec IS NOT NULL) AS has_face, a.face_vec, a.password_hash,
            a.failed, a.locked_until
       FROM public.employee_sessions s
       JOIN public.users u ON u.id = s.user_id
       JOIN public.employee_accounts a ON a.user_id = u.id
      WHERE s.token_hash = $1 AND s.kind = $2 AND s.expires_at > NOW()`,
    [sha(token), kind])
  const row = res.rows[0]
  if (!row || row.is_blocked) return null
  return row
}
/** The signed-in employee, or null. */
export const currentEmployee = () => userFromCookie(EMP_COOKIE, "session")
/** The employee this phone was trusted for (set after a password sign-in), or null. */
export const deviceEmployee = () => userFromCookie(DEVICE_COOKIE, "device")

export async function closeEmployeeSession(forgetDevice: boolean) {
  const jar = await cookies()
  for (const name of forgetDevice ? [EMP_COOKIE, DEVICE_COOKIE] : [EMP_COOKIE]) {
    const token = jar.get(name)?.value
    if (token) await pool.query(`DELETE FROM public.employee_sessions WHERE token_hash = $1`, [sha(token)])
    jar.delete(name)
  }
}

/** Counts a failed attempt; locks the account for a while after too many. */
export async function registerFailure(userId: number) {
  await pool.query(
    `UPDATE public.employee_accounts
        SET failed = failed + 1,
            locked_until = CASE WHEN failed + 1 >= $2 THEN NOW() + ($3 || ' minutes')::interval ELSE locked_until END
      WHERE user_id = $1`, [userId, MAX_FAILS, String(LOCK_MINUTES)])
}
export const isLocked = (row: any) => row?.locked_until && new Date(row.locked_until) > new Date()

// ------------------------------------------------------------------- admin
export async function openAdminSession(username: string, role: string) {
  await ensureEspaceTables()
  const jar = await cookies()
  const token = randomBytes(32).toString("hex")
  await pool.query(
    `INSERT INTO public.admin_sessions (token_hash, username, role, expires_at) VALUES ($1, $2, $3, NOW() + INTERVAL '12 hours')`,
    [sha(token), username, role])
  jar.set(ADMIN_COOKIE, token, await cookieOpts(12 * 3600))
  pool.query(`DELETE FROM public.admin_sessions WHERE expires_at < NOW()`).catch(() => { })
}
export async function closeAdminSession() {
  const jar = await cookies()
  const token = jar.get(ADMIN_COOKIE)?.value
  if (token) await pool.query(`DELETE FROM public.admin_sessions WHERE token_hash = $1`, [sha(token)]).catch(() => { })
  jar.delete(ADMIN_COOKIE)
}
// Sign-in attempts per account and per address (kept in memory; reset on restart).
const attempts = new Map<string, { n: number; until: number }>()
const WINDOW_MS = 15 * 60 * 1000
/** true when this key (account or address) has failed too often and must wait. */
export const throttled = (key: string) => {
  const a = attempts.get(key)
  if (!a) return false
  if (a.until < Date.now()) { attempts.delete(key); return false }
  // 8 wrong passwords on one account, or 30 from one address (several people may share it).
  return a.n >= (key.startsWith("a:") ? 30 : 8)
}
const noteFailure = (key: string) => {
  const a = attempts.get(key)
  if (!a || a.until < Date.now()) attempts.set(key, { n: 1, until: Date.now() + WINDOW_MS })
  else a.n += 1
  if (attempts.size > 5000) for (const [k, v] of attempts) if (v.until < Date.now()) attempts.delete(k)
}
export const clientAddress = (req: Request) =>
  (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || req.headers.get("x-real-ip") || "local"

/**
 * Checks an admin / manager sign-in against the logins table (hashed passwords).
 * Returns the account, "blocked", "wait" (too many failures) or null.
 */
export async function verifyLogin(username: string, password: string, address: string) {
  await ensureEspaceTables()
  const u = String(username || "").slice(0, 255), p = String(password || "").slice(0, 200)
  const keys = [`u:${u.toLowerCase()}`, `a:${address}`]
  if (keys.some(throttled)) return "wait" as const
  const res = await pool.query(`SELECT * FROM public.logins WHERE username = $1`, [u])
  const row = res.rows[0]
  if (!row || !u || !p) { hashPassword(p || "x"); keys.forEach(noteFailure); return null }
  if (!verifyPassword(p, row.password)) { keys.forEach(noteFailure); return null }
  if ((row.full_name || "").toLowerCase() === "block") return "blocked" as const
  attempts.delete(keys[0])
  return row
}

/** Any signed-in account of the logins table (admin, manager or user), not blocked; or null. */
export async function currentStaff(): Promise<{ id: number; username: string; role: string } | null> {
  const jar = await cookies()
  const token = jar.get(ADMIN_COOKIE)?.value
  if (!token || !/^[0-9a-f]{64}$/.test(token)) return null
  await ensureEspaceTables()
  const res = await pool.query(
    `SELECT l.id, l.username, l.role, l.full_name FROM public.admin_sessions s
       JOIN public.logins l ON l.username = s.username
      WHERE s.token_hash = $1 AND s.expires_at > NOW()`, [sha(token)])
  const row = res.rows[0]
  if (!row || (row.full_name || "").toLowerCase() === "block") return null
  return { id: row.id, username: row.username, role: row.role }
}
/** Signs every device of this account out (after a password change, a block or a deletion). */
export const closeSessionsOf = (username: string) =>
  pool.query(`DELETE FROM public.admin_sessions WHERE username = $1`, [username])

/** The signed-in admin / manager (from the logins table), or null. */
export async function currentAdmin(): Promise<{ username: string; role: string; departments: string[] | null } | null> {
  const jar = await cookies()
  const token = jar.get(ADMIN_COOKIE)?.value
  if (!token || !/^[0-9a-f]{64}$/.test(token)) return null
  await ensureEspaceTables()
  const res = await pool.query(
    `SELECT s.username, l.role, l.full_name, l.departments FROM public.admin_sessions s
       JOIN public.logins l ON l.username = s.username
      WHERE s.token_hash = $1 AND s.expires_at > NOW()`, [sha(token)])
  const row = res.rows[0]
  if (!row || (row.full_name || "").toLowerCase() === "block") return null
  if (row.role !== "admin" && row.role !== "manager") return null
  // A manager sees only the teams given to him — none until the admin gives him one.
  // An admin sees everyone, unless « Gestion Accès » limits him to some teams.
  const given = (row.departments as string[] | null) || []
  const departments = row.role === "admin" ? (given.length ? given : null) : given
  return { username: row.username, role: row.role, departments }
}
/** true when this account may see / act on an employee of that department. */
export const inScope = (admin: { departments: string[] | null }, department: string | null) =>
  !admin.departments || admin.departments.includes(department || "")

/** Refuses a write that comes from another website. */
export const sameOrigin = (req: Request) => {
  const origin = req.headers.get("origin")
  if (!origin) return req.headers.get("sec-fetch-site") !== "cross-site"
  try {
    const host = req.headers.get("x-forwarded-host") || req.headers.get("host")
    return new URL(origin).host === host
  } catch { return false }
}

// -------------------------------------------------------------------- face
const FACE_URL = process.env.FACE_SERVICE_URL || "http://127.0.0.1:8090"
export const FACE_THRESHOLD = Number(process.env.FACE_THRESHOLD || 0.42)

export class FaceError extends Error { }

/** Sends one photo to the face service and returns the face signature. */
export async function faceSignature(imageDataUrl: string): Promise<number[]> {
  if (typeof imageDataUrl !== "string" || imageDataUrl.length < 2000) throw new FaceError("Photo manquante.")
  if (imageDataUrl.length > 4_000_000) throw new FaceError("Photo trop lourde.")
  let res: Response
  try {
    res = await fetch(`${FACE_URL}/embed`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-face-key": process.env.FACE_SERVICE_KEY || "" },
      body: JSON.stringify({ image: imageDataUrl }),
      signal: AbortSignal.timeout(15000),
    })
  } catch {
    throw new FaceError("Le service Face ID ne répond pas. Utilisez votre mot de passe.")
  }
  const data: any = await res.json().catch(() => null)
  if (!res.ok || !data?.ok) throw new FaceError(data?.message || "Visage non reconnu sur la photo.")
  return data.vector as number[]
}
/** Live guidance during a scan: where the face is and how the head is turned (nothing is kept). */
export async function faceProbe(imageDataUrl: string) {
  if (typeof imageDataUrl !== "string" || imageDataUrl.length < 1000 || imageDataUrl.length > 1_500_000) throw new FaceError("Image invalide.")
  let res: Response
  try {
    res = await fetch(`${FACE_URL}/probe`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-face-key": process.env.FACE_SERVICE_KEY || "" },
      body: JSON.stringify({ image: imageDataUrl }),
      signal: AbortSignal.timeout(6000),
    })
  } catch {
    throw new FaceError("Le service Face ID ne répond pas.")
  }
  const data: any = await res.json().catch(() => null)
  if (!res.ok || !data?.ok) throw new FaceError(data?.message || "Analyse impossible.")
  return { face: !!data.face, message: data.message || "", yaw: Number(data.yaw) || 0, pitch: Number(data.pitch) || 0, cx: Number(data.cx) || 0, cy: Number(data.cy) || 0, size: Number(data.size) || 0, dark: !!data.dark }
}

/**
 * Enrolment from several angles: the first photo (facing) is the reference, the
 * others must show the same person; their signatures are averaged into one,
 * which recognises the face better when it is a little turned.
 */
export async function faceSignatureMany(images: unknown, fallback?: unknown): Promise<number[]> {
  const list = (Array.isArray(images) ? images : []).filter((x) => typeof x === "string").slice(0, 6) as string[]
  if (!list.length) return faceSignature(String(fallback || ""))
  const ref = await faceSignature(list[0])
  const vecs = [ref]
  for (const img of list.slice(1)) {
    let v: number[]
    try { v = await faceSignature(img) } catch { continue } // a blurred angle is simply left out
    const sim = cosine(ref, v)
    if (sim < 0.2) throw new FaceError("Le visage a changé pendant le scan. Recommencez, seul devant la caméra.")
    if (sim >= 0.45) vecs.push(v)
  }
  const sum = new Array(ref.length).fill(0)
  for (const v of vecs) for (let i = 0; i < v.length; i++) sum[i] += v[i]
  const norm = Math.sqrt(sum.reduce((a, x) => a + x * x, 0)) || 1
  return sum.map((x) => Math.round((x / norm) * 1e6) / 1e6)
}

export const cosine = (a: number[], b: number[]) => {
  if (!a || !b || a.length !== b.length) return -1
  let dot = 0, na = 0, nb = 0
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i] }
  return dot / (Math.sqrt(na) * Math.sqrt(nb) || 1)
}

// ------------------------------------------------------------------- dates
export const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
export const parseDay = (s: any): Date | null => {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null
  const [y, m, d] = s.split("-").map(Number)
  const dt = new Date(y, m - 1, d)
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d ? dt : null
}
export const DAY_KEYS = ["dim", "lun", "mar", "mer", "jeu", "ven", "sam"] as const
export const DAY_NAMES = ["Dimanche", "Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi"]

export interface DayPlan { key: string; name: string; shift: string; rest: boolean; slots: string[] }

/** The weekly plan of one employee, in a shape a phone screen can show. */
export async function weekPlan(userId: number): Promise<DayPlan[]> {
  const res = await pool.query(`SELECT * FROM public.user_schedules WHERE user_id = $1`, [userId])
  const s = res.rows[0]
  return DAY_KEYS.map((key, i) => {
    const shift = (s?.[key] || "").trim()
    const rest = !s ? false : shift.toLowerCase() === "repos"
    const slots: string[] = []
    if (s && !rest) {
      const dIn = s[`${key}_in`], dOut = s[`${key}_out`]
      if (dIn && dOut) slots.push(`${dIn} – ${dOut}`)
      else if (s.is_coupure && s.p1_in && s.p1_out) {
        slots.push(`${s.p1_in} – ${s.p1_out}`)
        if (s.p2_in && s.p2_out) slots.push(`${s.p2_in} – ${s.p2_out}`)
      } else if (s.is_fixed && s.fixed_in && s.fixed_out) slots.push(`${s.fixed_in} – ${s.fixed_out}`)
    }
    return { key, name: DAY_NAMES[i], shift: s ? (shift || "—") : "Non défini", rest, slots }
  })
}

/**
 * Working days between two dates for this employee (rest days are not counted).
 * Each day is read in the planning of ITS OWN week: a week to come already saved in the planning grid,
 * or a past week as it was kept. Only a week with nothing of its own falls back on the planning in place today.
 */
export async function workingDays(userId: number, start: Date, end: Date) {
  const plan = await weekPlan(userId)
  const mondayOf = (d: Date) => { const m = new Date(d); m.setDate(m.getDate() - ((m.getDay() + 6) % 7)); return iso(m) }
  const thisWeek = mondayOf(new Date())
  const weeks = new Map<string, Record<string, string> | null>()
  const shiftsOf = async (week: string) => {
    if (week === thisWeek) return null
    const out: Record<string, string> = {}
    let found = false
    if (week < thisWeek) {
      const k = await pool.query(`SELECT schedule FROM public.week_schedules WHERE week_start = $1::date AND user_id = $2`, [week, userId]).catch(() => ({ rows: [] as any[] }))
      if (k.rows[0]?.schedule) { found = true; for (const key of DAY_KEYS) out[key] = String(k.rows[0].schedule[key] || "") }
    }
    const c = await pool.query(
      `SELECT r.value->'after' AS after FROM public.planning_changes c, jsonb_array_elements(c.rows) r
        WHERE c.status = 'Validé' AND c.week_start = $1::date AND (r.value->>'userId')::int = $2 AND ($3::boolean OR c.applied_at IS NULL) ORDER BY c.id`,
      [week, userId, week < thisWeek]).catch(() => ({ rows: [] as any[] }))
    for (const x of c.rows) for (const key of DAY_KEYS) if (x.after?.[key]) { found = true; out[key] = String(x.after[key].shift || "") }
    return found ? out : null
  }
  const days: string[] = []
  for (const d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
    const week = mondayOf(d)
    if (!weeks.has(week)) weeks.set(week, await shiftsOf(week))
    const own = weeks.get(week), key = DAY_KEYS[d.getDay()]
    const rest = own && key in own ? own[key].trim().toLowerCase() === "repos" : plan[d.getDay()].rest
    if (!rest) days.push(iso(d))
  }
  // The leave days were themselves put on « Repos » in the planning of that week: the usual planning decides, a leave never counts zero day for that.
  if (!days.length) for (const d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) if (!plan[d.getDay()].rest) days.push(iso(d))
  return days
}

export async function leaveEntitlement(user: { conge_jours: number | null }) {
  if (user.conge_jours != null) return Number(user.conge_jours)
  const res = await pool.query(`SELECT value FROM public.app_settings WHERE key = $1`, [DEFAULT_LEAVE_DAYS_KEY])
  const n = Number(res.rows[0]?.value)
  return Number.isFinite(n) && res.rows[0] ? n : null
}

export async function monthlyLeave() {
  const res = await pool.query(`SELECT value FROM public.app_settings WHERE key = $1`, [MONTHLY_LEAVE_KEY]).catch(() => ({ rows: [] as any[] }))
  const n = Number(res.rows[0]?.value)
  return res.rows[0] && Number.isFinite(n) && n >= 0 ? n : DEFAULT_MONTHLY_LEAVE
}

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`

/**
 * « Solde congé » : the balance the admin entered on a given day, plus the monthly days earned
 * for every month that has ended since (the month it was entered in included, once it is over),
 * minus the annual leave taken from that day on.
 */
export async function soldeBalance(userId: number) {
  await ensureEspaceTables()
  const u = (await pool.query(`SELECT solde_conge, solde_conge_at FROM public.users WHERE id = $1`, [userId])).rows[0]
  if (!u || u.solde_conge == null) return null
  const at = u.solde_conge_at ? new Date(u.solde_conge_at) : new Date()
  const now = new Date()
  const closedMonths = Math.max(0, (now.getFullYear() * 12 + now.getMonth()) - (at.getFullYear() * 12 + at.getMonth()))
  const perMonth = await monthlyLeave()
  const res = await pool.query(
    `SELECT status, COALESCE(SUM(days), 0) AS d FROM public.leave_requests
      WHERE user_id = $1 AND type = 'Congé annuel' AND start_date::date >= $2::date
        AND status IN ('Approuvé', 'En attente') GROUP BY status`, [userId, ymd(at)])
  const taken = Number(res.rows.find((r: any) => r.status === "Approuvé")?.d || 0)
  const pending = Number(res.rows.find((r: any) => r.status === "En attente")?.d || 0)
  const base = Number(u.solde_conge)
  // Days the admin added to the balance from the monthly report (a worked rest day, a holiday...), since the balance was last set.
  const credits = Number((await pool.query(
    `SELECT COUNT(*) AS n FROM public.solde_credits c JOIN public.users u ON u.id = c.user_id
      WHERE c.user_id = $1 AND c.created_at >= COALESCE(u.solde_conge_ts, u.solde_conge_at::timestamptz)`, [userId])).rows[0]?.n || 0)
  const entitlement = Math.round((base + closedMonths * perMonth + credits) * 100) / 100
  return {
    year: now.getFullYear(), entitlement, taken, pending, remaining: Math.round((entitlement - taken) * 100) / 100,
    solde: true, base, since: ymd(at), perMonth, closedMonths, credits,
  }
}

/** Adds (or takes back) days to the « solde congé » of one employee: one day of balance per date. */
export async function setCredits(userId: number, dates: string[], on: boolean, by: string) {
  await ensureEspaceTables()
  const list = dates.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).slice(0, 62)
  if (!list.length) return 0
  if (!on) return (await pool.query(`DELETE FROM public.solde_credits WHERE user_id = $1 AND date = ANY($2::date[])`, [userId, list])).rowCount || 0
  // No balance yet: it starts at 0 today, so the added days have something to be added to.
  await pool.query(`UPDATE public.users SET solde_conge = 0, solde_conge_at = CURRENT_DATE, solde_conge_ts = NOW() WHERE id = $1 AND solde_conge IS NULL`, [userId])
  return (await pool.query(
    `INSERT INTO public.solde_credits (user_id, date, created_by) SELECT $1, d::date, $3 FROM unnest($2::text[]) d ON CONFLICT DO NOTHING`, [userId, list, by])).rowCount || 0
}

/** For the monthly report: the days of that month added to each balance, and what each balance is now. */
export async function monthSoldes(month: string, userIds: number[]) {
  await ensureEspaceTables()
  const c = await pool.query(
    `SELECT user_id, to_char(date, 'YYYY-MM-DD') AS d FROM public.solde_credits WHERE to_char(date, 'YYYY-MM') = $1 ORDER BY date`, [month])
  const credits = new Map<number, string[]>()
  for (const r of c.rows) credits.set(Number(r.user_id), [...(credits.get(Number(r.user_id)) || []), r.d])
  const soldes = new Map<number, number>()
  const set = (await pool.query(`SELECT id FROM public.users WHERE solde_conge IS NOT NULL AND id = ANY($1::int[])`, [userIds])).rows
  await Promise.all(set.map(async (u: any) => { const b = await soldeBalance(Number(u.id)); if (b) soldes.set(Number(u.id), b.remaining) }))
  return { credits, soldes }
}

/** Sets (or clears, with null) the « solde congé » of employees, counted from today. */
export async function setSolde(userIds: number[], days: number | null) {
  await ensureEspaceTables()
  await pool.query(
    `UPDATE public.users SET solde_conge = $2, solde_conge_ts = NOW(), solde_conge_at = CASE WHEN $2::numeric IS NULL THEN NULL ELSE CURRENT_DATE END
      WHERE id = ANY($1::int[])`, [userIds, days])
}

export const validSolde = (v: any): number | null | undefined => {
  if (v === null || v === "") return null
  const n = Number(String(v).replace(",", "."))
  if (!Number.isFinite(n) || n < -365 || n > 365) return undefined
  return Math.round(n * 100) / 100
}

/** Annual leave: entitlement, days taken and days waiting, for the current year. */
export async function leaveBalance(user: { id: number; conge_jours: number | null }, year = new Date().getFullYear()) {
  const solde = await soldeBalance(user.id)
  if (solde) return solde
  // A leave that crosses the new year is shared between the two years, in proportion to its calendar days.
  const res = await pool.query(
    `SELECT status, COALESCE(SUM(ROUND(days::numeric
              * (LEAST(end_date::date, make_date($2::int, 12, 31)) - GREATEST(start_date::date, make_date($2::int, 1, 1)) + 1)
              / GREATEST(end_date::date - start_date::date + 1, 1))), 0) AS d
       FROM public.leave_requests
      WHERE user_id = $1 AND type = 'Congé annuel'
        AND start_date::date <= make_date($2::int, 12, 31) AND end_date::date >= make_date($2::int, 1, 1)
        AND status IN ('Approuvé', 'En attente') GROUP BY status`, [user.id, year])
  const taken = Number(res.rows.find((r: any) => r.status === "Approuvé")?.d || 0)
  const pending = Number(res.rows.find((r: any) => r.status === "En attente")?.d || 0)
  const entitlement = await leaveEntitlement(user)
  return { year, entitlement, taken, pending, remaining: entitlement == null ? null : entitlement - taken, solde: false as const }
}

export const publicLeave = (r: any) => ({
  id: r.id, hasCertificate: !!r.certificate_name, type: r.type, start: iso(new Date(r.start_date)), end: iso(new Date(r.end_date)),
  days: Number(r.days), reason: r.reason || "", status: r.status,
  note: r.decision_note || "", decidedAt: r.decided_at, createdAt: r.created_at,
})

// ------------------------------------------------------------- month view
const hhmm = (v: any) => (typeof v === "string" && /^\d{1,2}:\d{2}/.test(v) ? v.slice(0, 5) : null)
const minutesBetween = (a: string | null, b: string | null) => {
  if (!a || !b) return 0
  const [h1, m1] = a.split(":").map(Number), [h2, m2] = b.split(":").map(Number)
  let d = h2 * 60 + m2 - (h1 * 60 + m1)
  if (d < 0) d += 24 * 60 // shift that ends after midnight
  return d
}
export async function tableExists(name: string) {
  const r = await pool.query(`SELECT to_regclass($1) AS t`, [`public."${name}"`])
  return !!r.rows[0].t
}

/**
 * One employee, one month: the status of each day and the totals
 * (days worked, lates, absences, leave, sick leave). Used by the employee's
 * phone and by the monthly report, so both always show the same numbers.
 */
export async function monthView(user: { id: number }, month: string) {
  const [y, m] = month.split("-").map(Number)
  const first = new Date(y, m - 1, 1), last = new Date(y, m, 0)
  const today = iso(new Date())
  const table = `paiecurrent_${y}_${String(m).padStart(2, "0")}`
  const rows = (await tableExists(table))
    ? (await pool.query(
      `SELECT date, present, retard, remarque, updated, clock_in, clock_out, p1_in, p1_out, p2_in, p2_out
         FROM public."${table}" WHERE user_id = $1`, [user.id])).rows
    : []
  const byDay = new Map<string, any>(rows.map((r: any) => [iso(new Date(r.date)), r]))
  const leaves = (await pool.query(
    `SELECT type, start_date, end_date, paid, to_jsonb(l)->'leave_dates' AS dates FROM public.leave_requests l
      WHERE user_id = $1 AND status = 'Approuvé' AND start_date <= $3 AND end_date >= $2`,
    [user.id, iso(first), iso(last)])).rows
  const absents = (await pool.query(
    `SELECT date, type, reason FROM public.absents WHERE user_id = $1 AND date >= $2 AND date < ($3::date + 1)`,
    [user.id, iso(first), iso(last)])).rows
  const absentBy = new Map<string, any>(absents.map((a: any) => [iso(new Date(a.date)), a]))
  const plan = await weekPlan(user.id)
  // Days before the employee was added to the application are not absences: nothing is known about them.
  const created: string = (await pool.query(`SELECT to_char(created_at, 'YYYY-MM-DD') AS d FROM public.users WHERE id = $1`, [user.id])).rows[0]?.d || ""
  // The creation date is only when the employee was typed into the app: when the time clock already
  // has worked days before it, the employee was there, and every day of the month counts (rest, absences…).
  const clockedBefore = !!created && rows.some((r: any) => iso(new Date(r.date)) < created && Number(r.present || 0) > 0 && (hhmm(r.clock_in) || hhmm(r.p1_in)))
  const joined = clockedBefore ? "" : created

  // Days set by hand in the calendar of the pay forecast (T work, R rest, A absence, C leave, S sick): they count here too.
  const hand: Record<string, string> = (await tableExists("pay_forecast_adjust"))
    ? ((await pool.query(`SELECT days FROM public.pay_forecast_adjust WHERE user_id = $1 AND month = $2`, [user.id, month]).catch(() => ({ rows: [] as any[] }))).rows[0]?.days || {})
    : {}

  // The planning table holds the CURRENT week only. A day of an earlier week is a rest day
  // when the calculation of that day wrote « Repos », not when this week's planning says so.
  const now = new Date()
  const thisMonday = iso(new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7)))
  const days: any[] = []
  const t = { present: 0, late: 0, lateMinutes: 0, absent: 0, justified: 0, rest: 0, leave: 0, sick: 0, suspended: 0, workedMinutes: 0, manual: 0 }
  for (const d = new Date(first); d <= last; d.setDate(d.getDate() + 1)) {
    const key = iso(d), r = byDay.get(key), p = plan[d.getDay()]
    const restDay = key >= thisMonday ? p.rest : (r?.remarque || "").toLowerCase() === "repos"
    // A leave that knows its exact days counts on those days only; an older one counts on every day of its period that is not a rest day.
    const leave = leaves.find((l: any) => Array.isArray(l.dates) && l.dates.length ? l.dates.includes(key) : !restDay && iso(new Date(l.start_date)) <= key && key <= iso(new Date(l.end_date)))
    const cin = hhmm(r?.clock_in) || hhmm(r?.p1_in), cout = hhmm(r?.clock_out) || hhmm(r?.p2_out) || hhmm(r?.p1_out)
    const present = Number(r?.present || 0), late = Number(r?.retard || 0)
    let status: string, label = ""
    const h = hand[key]
    if (h) {
      t.manual += 1
      // A day typed by the manager counts as he typed it, whatever the date.
      if (h === "T") { status = late > 0 && cin ? "late" : "present"; label = "Présent (saisi à la main)" }
      else if (h === "R") { status = "rest"; label = "Repos (saisi à la main)" }
      else if (h === "C") { status = "leave"; label = "Congé (saisi à la main)" }
      else if (h === "S") { status = "sick"; label = "Congé maladie (saisi à la main)" }
      else if (h === "M") { status = "absent"; label = "Mise à pied" }
      else { status = "absent"; label = "Absent (saisi à la main)" }
    }
    else if (joined && key < joined && !cin && !(present > 0)) { status = "none"; label = "Avant son arrivée dans l'application" }
    else if (leave) { status = leave.type === "Congé maladie" ? "sick" : "leave"; label = leave.type }
    else if (cin && (present > 0 || key === today)) {
      status = late > 0 ? "late" : "present"
      label = late > 0 ? `Retard ${late} min` : "Présent"
    }
    else if (restDay || (r?.remarque || "").toLowerCase() === "repos") { status = "rest"; label = "Repos" }
    else if (key > today) { status = "planned"; label = p.slots.join(" · ") || p.shift }
    else if (key === today) { status = "pending"; label = "Pas encore pointé" }
    else if (!r) { status = "none"; label = "" }
    else {
      const a = absentBy.get(key)
      const justified = (a?.type || "").toLowerCase().startsWith("justifi")
      if (!justified && present > 0 && r?.updated) {
        // Declared present by a manager on the payslip, without any punch.
        status = late > 0 ? "late" : "present"; label = "Présent (corrigé à la main)"
      } else {
        status = justified || present > 0 ? "justified" : "absent"
        label = status === "justified" ? "Absence justifiée" : "Absent"
      }
    }
    let worked = 0
    if (status === "present" || status === "late") {
      worked = hhmm(r?.p1_in) && hhmm(r?.p2_in)
        ? minutesBetween(hhmm(r.p1_in), hhmm(r.p1_out)) + minutesBetween(hhmm(r.p2_in), hhmm(r.p2_out))
        : minutesBetween(cin, cout)
      t.present += h === "T" ? Math.max(1, present) : present > 0 ? present : 0
      if (late > 0 && status === "late") { t.late += 1; t.lateMinutes += late }
      t.workedMinutes += worked
    } else if (status === "absent") { if (h === "M") t.suspended += 1; else t.absent += 1 } // a « mise à pied » is counted apart
    else if (status === "justified") t.justified += 1
    else if (status === "rest" && (key <= today || h)) t.rest += 1
    else if (status === "leave") t.leave += 1
    else if (status === "sick") t.sick += 1
    // Paid or not: the choice made when the leave was approved wins over the name of the leave.
    const unpaid = !h && !!leave && (leave.paid === false || (leave.paid == null && /sans solde/i.test(leave.type)))
    days.push({ date: key, status, label, manual: !!h, unpaid, in: status === "leave" || status === "sick" ? null : cin, out: status === "pending" || status === "leave" || status === "sick" ? null : cout, late, worked })
  }
  return { month, days, totals: t }
}
