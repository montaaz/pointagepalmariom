/**
 * PLANNING — weekly planning imported from Excel, and the monthly report file.
 *
 * The Excel sheet has one line per employee and one column per day:
 *   Matricule | Employé | Équipe | Lundi | Mardi | … | Dimanche
 * A cell is "Repos", a shift name ("Matin", "Soir") or hours ("08:00-16:00").
 * An empty cell means "no change". An import never touches the planning
 * directly: it becomes a change waiting for validation (see planning_changes).
 */
import ExcelJS from "exceljs"
import { db, DAY_KEYS, DAY_NAMES, iso } from "./espace"

const pool = db()
/** Monday first, as on the client's sheet. */
export const WEEK = [1, 2, 3, 4, 5, 6, 0].map((i) => ({ key: DAY_KEYS[i] as string, name: DAY_NAMES[i] }))

export interface DayValue { shift: string; in: string | null; out: string | null }
export interface PlanRow {
  userId: number; name: string; department: string
  before: Record<string, DayValue>; after: Record<string, DayValue>; changed: string[]
  /** true: the line gives the whole week (client's weekly grid), every day is written. */
  full?: boolean
}
/** What was understood from a weekly grid (the client's own Excel layout). */
export interface GridInfo {
  team: string; week: string | null; weekLabel: string; scheduled: boolean
  blocks: { title: string; hours: string; people: number }[]
  ignored: string[]; unknown: string[]; notes: string[]
  /** Days of the file that are NOT imported because the person is on validated leave. */
  leave: string[]
}
/** A day of leave seen from the planning: validated (the person cannot work) or still waiting for an answer. */
export interface LeaveDay { type: string; from: string; to: string; pending: boolean; paid?: boolean | null; /** the request lists its exact days: this is one of them, whatever the planning says */ counted?: boolean; /** set by hand (planning or monthly report), not a leave request */ hand?: boolean }

const plain = (v: any) => String(v ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase()
const show = (d: DayValue) => (d.in && d.out ? `${d.in}-${d.out}` : d.shift || "")
export const showDay = show

const cellText = (v: any): string => {
  if (v == null) return ""
  if (v instanceof Date) return `${String(v.getUTCHours()).padStart(2, "0")}:${String(v.getUTCMinutes()).padStart(2, "0")}`
  if (typeof v === "object") return String(v.text ?? v.result ?? (v.richText || []).map((r: any) => r.text).join("") ?? "")
  return String(v)
}

/** "8h-16h", "08:00 - 16:00", "8h30 à 17h" → hours; "Repos", "Matin"… → shift; "" → null (no change). */
export function parseCell(raw: string): DayValue | null | { error: string } {
  const t = plain(raw)
  if (!t) return null
  if (["repos", "r", "off", "conge", "x", "-"].includes(t)) return { shift: "Repos", in: null, out: null }
  if (["matin", "m"].includes(t)) return { shift: "Matin", in: null, out: null }
  if (["soir", "s", "apres-midi", "apres midi"].includes(t)) return { shift: "Soir", in: null, out: null }
  if (["doublage", "d", "journee"].includes(t)) return { shift: "Doublage", in: null, out: null }
  const m = t.match(/^(\d{1,2})\s*(?:[:h]\s*(\d{2})?)?\s*(?:-|–|a|au|>|\/)\s*(\d{1,2})\s*(?:[:h]\s*(\d{2})?)?$/)
  if (m) {
    const h1 = Number(m[1]), m1 = Number(m[2] || 0), h2 = Number(m[3]), m2 = Number(m[4] || 0)
    if (h1 > 23 || h2 > 24 || m1 > 59 || m2 > 59) return { error: `Heures invalides : « ${raw} »` }
    const f = (h: number, mi: number) => `${String(h % 24).padStart(2, "0")}:${String(mi).padStart(2, "0")}`
    return { shift: h1 < 12 ? "Matin" : "Soir", in: f(h1, m1), out: f(h2, m2) }
  }
  return { error: `Valeur non comprise : « ${raw} »` }
}

export async function currentPlans(departments: string[] | null) {
  const r = await pool.query(
    `SELECT s.*, u.id AS uid, u.username AS uname, u."département" AS departement, u.zktime_id
       FROM public.users u LEFT JOIN public.user_schedules s ON s.user_id = u.id
      WHERE ($1::text[] IS NULL OR u."département" = ANY($1::text[]))
      ORDER BY u."département", u.username`, [departments])
  return r.rows.map((u: any) => ({ id: Number(u.uid), name: u.uname as string, department: (u.departement || "") as string, matricule: u.zktime_id, days: daysOf(u) }))
}

/** The seven days of a planning line (user_schedules, or its copy kept for a past week). */
function daysOf(u: any) {
  const days: Record<string, DayValue> = {}
  for (const { key } of WEEK) {
    const dIn = u[`${key}_in`] || (u.is_fixed && plain(u[key]) !== "repos" ? u.fixed_in : null)
    const dOut = u[`${key}_out`] || (u.is_fixed && plain(u[key]) !== "repos" ? u.fixed_out : null)
    days[key] = { shift: u[key] || "", in: dIn || null, out: dOut || null }
  }
  return days
}

/** The oldest week whose planning was kept: past weeks can be read back to it. */
export async function firstKeptWeek() {
  const r = await pool.query(`SELECT to_char(MIN(week_start), 'YYYY-MM-DD') AS w FROM public.week_schedules`).catch(() => ({ rows: [] as any[] }))
  const w = r.rows[0]?.w as string | undefined, now = mondayIso()
  return w && w < now ? w : now
}

/** A past week, as it was planned then: the copy kept that week, with the changes saved for it. The same source as the lateness calculation. */
async function pastPlans(week: string, departments: string[] | null) {
  const r = await pool.query(
    `SELECT u.id AS uid, u.username AS uname, u."département" AS departement, u.zktime_id, w.schedule
       FROM public.users u LEFT JOIN public.week_schedules w ON w.user_id = u.id AND w.week_start = $2::date
      WHERE ($1::text[] IS NULL OR u."département" = ANY($1::text[]))
      ORDER BY u."département", u.username`, [departments, week])
  return r.rows.map((u: any) => ({ id: Number(u.uid), name: u.uname as string, department: (u.departement || "") as string, matricule: u.zktime_id, days: daysOf(u.schedule || {}) }))
}

// ---------------------------------------------------------------------------
// The client's weekly grid: several blocks on one sheet, each with a title
// ("Du 14/12/2026 Au 20/12/2026 (07:30 au 19:30)"), a header line
// (Nom et Prénom | Lundi … Dimanche) and one line per person with ✔ / ✖.
// ---------------------------------------------------------------------------
const mark = (v: string) => plain(v).replace(/\uFE0F/g, "")
const WORK = ["✔", "✓", "☑", "✅", "oui", "o", "p", "1", "present", "travail"]
const REST = ["✖", "✗", "✘", "❌", "x", "non", "0", "repos", "r", "off", "-"]
const fmt = (h: number, m: number) => `${String(h % 24).padStart(2, "0")}:${String(m).padStart(2, "0")}`
const frDate = (d: string) => d.split("-").reverse().join("/")
const mondayOf = (y: number, m: number, d: number) => {
  const x = new Date(y, m - 1, d); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return iso(x)
}
type Hours = { in: string; out: string }
const hoursIn = (text: string): Hours | null => {
  const inside = (text.match(/\(([^)]*)\)/) || [])[1] || text.replace(/\d{1,2}[\/.-]\d{1,2}[\/.-]\d{4}/g, " ")
  const m = inside.match(/(\d{1,2})\s*[:h]\s*(\d{2})?\s*(?:au|a|à|-|–)\s*(\d{1,2})\s*[:h]\s*(\d{2})?/i)
  if (!m) return null
  const h1 = Number(m[1]), h2 = Number(m[3]), m1 = Number(m[2] || 0), m2 = Number(m[4] || 0)
  return h1 > 23 || h2 > 24 || m1 > 59 || m2 > 59 ? null : { in: fmt(h1, m1), out: fmt(h2, m2) }
}
const dayOfHeader = (t: string) => WEEK.find((d) => t === plain(d.name) || t === d.key || t.startsWith(plain(d.name)))

interface Block {
  team: string; sheet: string; title: string; week: string | null; hours: Hours | null; problems: string[]
  lines: { row: number; name: string; tag: string; cells: Record<string, string> }[]
}

function gridBlocks(wb: ExcelJS.Workbook): Block[] {
  const blocks: Block[] = []
  for (const ws of wb.worksheets) {
    const team = ws.name.split(/\s+(?:du|de|semaine)\b|\d/i)[0].trim()
    let ctx: { title: string; week: string | null; hours: Hours | null; problems: string[] } = { title: "", week: null, hours: null, problems: [] }
    const at = (r: number) => `Feuille « ${ws.name} », ligne ${r}`
    let block: Block | null = null, cols: Record<string, number> = {}, nameCol = 1, titled = false
    for (let r = 1; r <= ws.rowCount; r++) {
      const texts: [number, string][] = []
      ws.getRow(r).eachCell((c, i) => { const t = cellText(c.value).trim(); if (t) texts.push([i, t]) })
      if (!texts.length) continue
      const found: Record<string, number> = {}
      let nameAt = 0
      for (const [i, t] of texts) {
        const p = plain(t), day = dayOfHeader(p)
        if (day) found[day.key] = i
        else if (p.startsWith("nom") || p.startsWith("employe") || p === "agent") nameAt = i
      }
      const daysFound = WEEK.filter((d) => found[d.key])
      if (daysFound.length >= 2) {
        // a header line: a new block starts (with the hours of its title, if it had one)
        if (!titled) ctx = { ...ctx, hours: null, title: ctx.title && block ? "" : ctx.title, problems: [] }
        cols = found; nameCol = nameAt || Math.max(1, Math.min(...Object.values(found)) - 1)
        const problems = [...ctx.problems]
        const missing = WEEK.filter((d) => !found[d.key]).map((d) => d.name)
        if (missing.length) problems.push(`${at(r)} : l'en-tête doit contenir les sept jours, de Lundi à Dimanche (il manque : ${missing.join(", ")}).`)
        else if (WEEK.some((d, i) => found[d.key] !== found[WEEK[0].key] + i)) problems.push(`${at(r)} : les jours doivent se suivre dans l'ordre, de Lundi à Dimanche, une colonne par jour.`)
        if (!nameAt) problems.push(`${at(r)} : la première colonne de l'en-tête doit s'appeler « Nom et Prénom ».`)
        else if (found[WEEK[0].key] && nameAt !== found[WEEK[0].key] - 1) problems.push(`${at(r)} : la colonne « Nom et Prénom » doit être juste avant « Lundi ».`)
        block = { team, sheet: ws.name, title: ctx.title, week: ctx.week, hours: ctx.hours, problems, lines: [] }
        blocks.push(block); titled = false
        continue
      }
      const distinct = [...new Set(texts.map(([, t]) => t))]
      const dates = [...distinct[0].matchAll(/(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})/g)]
      if (distinct.length === 1 && (dates.length || hoursIn(distinct[0]) || /planning|semaine/i.test(distinct[0]))) {
        const t = distinct[0].trim(), hours = hoursIn(t)
        if (dates.length) {
          const problems: string[] = []
          const d0 = new Date(Number(dates[0][3]), Number(dates[0][2]) - 1, Number(dates[0][1]))
          const week = mondayOf(Number(dates[0][3]), Number(dates[0][2]), Number(dates[0][1]))
          if (isNaN(d0.getTime()) || Number(dates[0][2]) > 12 || Number(dates[0][1]) > 31) problems.push(`${at(r)} : la date « ${dates[0][0]} » n'existe pas.`)
          else if (iso(d0) !== week) problems.push(`${at(r)} : la semaine doit commencer un lundi (« ${dates[0][0]} » est un ${DAY_NAMES[d0.getDay()].toLowerCase()}).`)
          else if (dates.length < 2) problems.push(`${at(r)} : le titre doit donner le lundi et le dimanche, comme « Du ${frDate(week)} Au ${frDate(iso(new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() + 6)))} (07:30 au 19:30) ».`)
          else {
            const d1 = new Date(Number(dates[1][3]), Number(dates[1][2]) - 1, Number(dates[1][1]))
            const sunday = iso(new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() + 6))
            if (iso(d1) !== sunday) problems.push(`${at(r)} : la semaine va du lundi au dimanche ; la date de fin devrait être ${frDate(sunday)}, pas « ${dates[1][0]} ».`)
          }
          ctx = { title: t, week, hours, problems }
        }
        else if (hours) ctx = { title: t, week: ctx.week, hours, problems: [] }
        else ctx = { title: t, week: null, hours: null, problems: [] }      // a standing planning, no week given
        titled = true; block = null
        continue
      }
      if (!block) continue
      const raw = cellText(ws.getRow(r).getCell(nameCol).value).trim()
      if (!raw || /^total/i.test(raw)) continue
      const tagMatch = raw.match(/\(([^)]*)\)\s*$/)
      const cells: Record<string, string> = {}
      for (const d of WEEK) if (cols[d.key]) cells[d.key] = cellText(ws.getRow(r).getCell(cols[d.key]).value).trim()
      if (!Object.values(cells).some(Boolean)) continue
      block.lines.push({ row: r, name: raw.replace(/\s*\([^)]*\)\s*$/, "").replace(/\s+/g, " ").trim(), tag: tagMatch ? plain(tagMatch[1]) : "", cells })
    }
  }
  return blocks.filter((b) => b.lines.length || b.problems.length)
}

/** true when the file is a weekly grid (several blocks, or ✔ / ✖ cells) and not the application's own sheet. */
const isGrid = (blocks: Block[]) =>
  blocks.length > 1 || blocks.some((b) => b.week || b.hours || b.lines.some((l) => Object.values(l.cells).some((c) => /[✔✓✖✗✘☑✅❌]/.test(c))))

async function readGrid(blocks: Block[], departments: string[] | null, wantedWeek?: string) {
  const errors: string[] = [], notes: string[] = [], ignored: string[] = []
  const weeks = [...new Set(blocks.map((b) => b.week).filter(Boolean) as string[])].sort()
  const week = wantedWeek && weeks.includes(wantedWeek) ? wantedWeek : weeks[weeks.length - 1] || null
  for (const w of weeks) if (w !== week) {
    const n = blocks.filter((b) => b.week === w).reduce((a, b) => a + b.lines.length, 0)
    ignored.push(`Semaine du ${frDate(w)} : ${n} ligne(s) non importée(s) (une autre semaine que celle choisie).`)
  }
  const used = blocks.filter((b) => b.week === week || b.week === null)
  for (const b of used) errors.push(...b.problems)
  if (!week) errors.push("La semaine n'est indiquée nulle part : le titre du premier bloc doit être écrit comme « Du 14/12/2026 Au 20/12/2026 (07:30 au 19:30) ».")
  const withHours = used.filter((b) => b.hours).map((b) => b.hours as Hours)
  const jour = withHours.find((h) => h.in < "12:00") || null, nuit = withHours.find((h) => h.in >= "12:00") || null
  const value = (h: Hours | null): DayValue => h ? { shift: h.in < "12:00" ? "Matin" : "Soir", in: h.in, out: h.out } : { shift: "Matin", in: null, out: null }

  const people = await currentPlans(null)
  const byPerson = new Map<string, { name: string; team: string; row: number; days: Record<string, DayValue> }>()
  for (const b of used) {
    const own = b.hours || (b.title && !b.week ? null : null)
    for (const l of b.lines) {
      const key = plain(l.name)
      const entry = byPerson.get(key) || { name: l.name, team: b.team, row: l.row, days: {} as Record<string, DayValue> }
      const usual = own || (l.tag === "nuit" ? nuit : l.tag === "jour" ? jour : null)
      if (!own && (l.tag === "jour" || l.tag === "nuit") && !usual) errors.push(`Feuille « ${b.sheet} », ligne ${l.row} : ${l.name} est noté(e) (${l.tag === "jour" ? "Jour" : "Nuit"}), mais aucun bloc ${l.tag === "jour" ? "de jour" : "de nuit"} de la feuille ne donne ses horaires.`)
      for (const d of WEEK) {
        const raw = l.cells[d.key] || "", t = mark(raw)
        const where = `Feuille « ${b.sheet} », ligne ${l.row}, ${d.name}`
        if (l.cells[d.key] === undefined) continue          // the column itself is missing: already reported with the header
        if (!t) { errors.push(`${where} : case vide. Mettez ✔ (travaille) ou ✖ (repos).`); continue }
        let v: DayValue | null = null
        if (WORK.includes(t)) {
          if (!usual) {
            errors.push(l.tag && l.tag !== "jour" && l.tag !== "nuit"
              ? `${where} : ${l.name} est « ${l.tag} » ; écrivez « Jour » ou « Nuit » dans la case au lieu de ✔.`
              : `${where} : impossible de savoir à quelles heures ${l.name} travaille. Ajoutez les horaires dans le titre du bloc, par exemple « (07:30 au 19:30) », ou écrivez (Jour) / (Nuit) après le nom.`)
            continue
          }
          v = value(usual)
        }
        else if (REST.includes(t)) v = { shift: "Repos", in: null, out: null }
        else if (t === "jour" || t === "j" || t === "nuit" || t === "n") {
          const h = t.startsWith("j") ? jour : nuit
          if (!h) { errors.push(`${where} : « ${raw} » demande un bloc ${t.startsWith("j") ? "de jour" : "de nuit"} avec ses horaires dans le titre, sur la même feuille.`); continue }
          v = value(h)
        }
        else { errors.push(`${where} : « ${raw} » n'est pas compris. Valeurs acceptées : ✔, ✖, Jour, Nuit.`); continue }
        const had = entry.days[d.key]
        if (had && had.shift !== "Repos" && v.shift !== "Repos" && show(had) !== show(v)) {
          errors.push(`${where} : ${l.name} est déjà prévu(e) sur un autre poste ce jour-là (${show(had)}). Une personne ne peut avoir qu'un poste par jour.`)
          continue
        }
        if (!had || had.shift === "Repos") entry.days[d.key] = v
      }
      byPerson.set(key, entry)
    }
  }

  const rows: PlanRow[] = [], unknown: string[] = [], leave: string[] = []
  const leaves = week ? await weekLeaves(week) : new Map<number, Record<string, LeaveDay>>()
  let unchanged = 0
  for (const [key, e] of byPerson) {
    const match = people.filter((p) => plain(p.name).replace(/\s+/g, " ") === key)
    if (match.length === 0) { unknown.push(e.name); continue }
    if (match.length > 1) { errors.push(`Ligne ${e.row} : plusieurs employés s'appellent « ${e.name} ». Ajoutez une colonne Matricule.`); continue }
    const who = match[0]
    if (departments && !departments.includes(who.department)) { errors.push(`Ligne ${e.row} : ${who.name} n'est pas dans votre équipe.`); continue }
    if (e.team && who.department && plain(who.department) !== plain(e.team)) notes.push(`${who.name} est enregistré(e) dans l'équipe « ${who.department} », pas « ${e.team} » : vérifiez que c'est bien la même personne.`)
    const after: Record<string, DayValue> = {}, changed: string[] = []
    // A person on validated leave cannot be planned: those days stay at rest, and the page says so before anything is applied.
    const mine = leaves.get(who.id) || {}, blocked: string[] = [], waiting: string[] = []
    for (const d of WEEK) {
      after[d.key] = e.days[d.key] || who.days[d.key]
      const off = mine[d.key]
      if (off && after[d.key] && after[d.key].shift !== "Repos") {
        if (off.pending) waiting.push(d.name.toLowerCase())
        else { after[d.key] = { shift: "Repos", in: null, out: null }; blocked.push(`${d.name.toLowerCase()} ${frDate(addDays(week as string, WEEK.indexOf(d))).slice(0, 5)}`) }
      }
      if (show(after[d.key] || { shift: "", in: null, out: null }) !== show(who.days[d.key])) changed.push(d.key)
    }
    const first = Object.values(mine).find((l) => !l.pending), ask = Object.values(mine).find((l) => l.pending)
    if (blocked.length && first) leave.push(`${who.name} est en congé validé (${leaveText(first)}) : ${blocked.join(", ")} ${blocked.length > 1 ? "ne sont pas importés" : "n'est pas importé"} et ${blocked.length > 1 ? "restent" : "reste"} en repos.`)
    if (waiting.length && ask) notes.push(`${who.name} a une demande de congé en attente (${leaveText(ask)}) et le fichier le fait travailler ${waiting.join(", ")} : répondez à la demande dans « Congés & Accès ».`)
    if (!changed.length) unchanged++
    rows.push({ userId: who.id, name: who.name, department: who.department, before: who.days, after, changed, full: true })
  }
  if (used.some((b) => b.lines.some((l) => l.tag)) && (jour || nuit)) notes.push(`Postes « Jour » / « Nuit » : horaires repris des blocs de la feuille (${[jour && `Jour ${jour.in}-${jour.out}`, nuit && `Nuit ${nuit.in}-${nuit.out}`].filter(Boolean).join(", ")}).`)
  const team = [...new Set(used.map((b) => b.team).filter(Boolean))].join(", ")
  const grid: GridInfo = {
    team, week, weekLabel: week ? `Semaine du ${frDate(week)}` : "Planning permanent (aucune semaine indiquée)",
    scheduled: !!week && week > iso(new Date()),
    blocks: used.map((b) => ({ title: b.title || "(sans titre)", hours: b.hours ? `${b.hours.in} - ${b.hours.out}` : "", people: b.lines.length })),
    ignored, unknown, notes, leave,
  }
  if (!rows.length && !unknown.length && !errors.length) errors.push("Aucune ligne d'employé trouvée.")
  return { rows, errors: [...new Set(errors)].slice(0, 60), unchanged, grid }
}

/** Creates the people of a weekly grid who are not employees yet (name and team only). */
export async function createMissing(names: string[], team: string) {
  let n = 0
  for (const name of names.slice(0, 300)) {
    const clean = name.replace(/\s+/g, " ").trim().slice(0, 255)
    if (!clean) continue
    const r = await pool.query(
      `INSERT INTO public.users (username, role, status, "département")
       SELECT $1::varchar, 'user', 'Active', $2::varchar WHERE NOT EXISTS (SELECT 1 FROM public.users WHERE LOWER(username) = LOWER($1::varchar)) RETURNING id`, [clean, team])
    n += r.rowCount || 0
  }
  return n
}

/** Applies the imported weeks whose Monday has come (a week imported in advance waits until then). */
export async function applyDueWeeks() {
  const due = await pool.query(
    `SELECT id, rows FROM public.planning_changes
      WHERE status = 'Validé' AND week_start IS NOT NULL AND applied_at IS NULL AND week_start <= $1::date
      ORDER BY week_start, id`, [iso(new Date())]).catch(() => ({ rows: [] as any[] }))
  for (const c of due.rows) {
    const got = await pool.query(`UPDATE public.planning_changes SET applied_at = NOW() WHERE id = $1 AND applied_at IS NULL RETURNING id`, [c.id])
    if (got.rows.length) {
      // If writing the week fails half-way, it is given back so the next call applies it again (the writes are idempotent).
      try { await applyPlanning(c.rows) }
      catch (e) { await pool.query(`UPDATE public.planning_changes SET applied_at = NULL WHERE id = $1`, [c.id]).catch(() => { }); throw e }
    }
  }
  return due.rows.length
}

/** The week(s) imported in advance for this employee: [{ weekStart, days }], oldest first. */
export async function upcomingWeeks(userId: number) {
  const r = await pool.query(
    `SELECT c.week_start, r.value AS row FROM public.planning_changes c, jsonb_array_elements(c.rows) r
      WHERE c.status = 'Validé' AND c.week_start IS NOT NULL AND c.applied_at IS NULL AND (r.value->>'userId')::int = $1
      ORDER BY c.week_start, c.id`, [userId]).catch(() => ({ rows: [] as any[] }))
  return r.rows.map((x: any) => ({ weekStart: iso(new Date(x.week_start)), days: x.row.after as Record<string, DayValue> }))
}

// ---------------------------------------------------------------------------
// The week grid of the planning page: read a week, save the cells edited on
// screen, and write the week as an Excel file in the client's own layout.
// ---------------------------------------------------------------------------
export const mondayIso = (d = new Date()) => mondayOf(d.getFullYear(), d.getMonth() + 1, d.getDate())
export const addDays = (day: string, n: number) => { const [y, m, d] = day.split("-").map(Number); return iso(new Date(y, m - 1, d + n)) }
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/
export interface WeekRow { userId: number; name: string; department: string; days: Record<string, DayValue>; planned: boolean; leave: Record<string, LeaveDay> }

/** Leave of one week, per employee and per day. A validated leave wins over a request still waiting. */
export async function weekLeaves(week: string) {
  const r = await pool.query(
    `SELECT user_id, type, status, paid, to_char(start_date, 'YYYY-MM-DD') AS a, to_char(end_date, 'YYYY-MM-DD') AS b, to_jsonb(l)->'leave_dates' AS dates
       FROM public.leave_requests l
      WHERE status IN ('Approuvé', 'En attente') AND start_date <= $2::date AND end_date >= $1::date
      ORDER BY (status = 'Approuvé'), id`, [week, addDays(week, 6)]).catch(() => ({ rows: [] as any[] }))
  const out = new Map<number, Record<string, LeaveDay>>()
  for (const l of r.rows) WEEK.forEach((d, i) => {
    const day = addDays(week, i)
    if (day < l.a || day > l.b) return
    // Only the days the leave really counts are marked: a rest day inside the period stays a rest day.
    const exact = Array.isArray(l.dates) && l.dates.length > 0
    if (exact && !l.dates.includes(day)) return
    const mine = out.get(Number(l.user_id)) || {}
    mine[d.key] = { type: l.type, from: l.a, to: l.b, pending: l.status !== "Approuvé", paid: l.paid, counted: exact }
    out.set(Number(l.user_id), mine)
  })
  // Days put on leave / sick leave by hand (planning grid or « Rapport mensuel ») count like a validated leave.
  const months = [...new Set([week.slice(0, 7), addDays(week, 6).slice(0, 7)])]
  const hand = await pool.query(`SELECT user_id, days FROM public.pay_forecast_adjust WHERE month = ANY($1) AND days IS NOT NULL`, [months]).catch(() => ({ rows: [] as any[] }))
  for (const h of hand.rows) WEEK.forEach((d, i) => {
    const day = addDays(week, i), code = h.days?.[day]
    if (code !== "C" && code !== "S") return
    const mine = out.get(Number(h.user_id)) || {}
    mine[d.key] = { type: code === "S" ? "Congé maladie" : "Congé", from: day, to: day, pending: false, paid: true, hand: true }
    out.set(Number(h.user_id), mine)
  })
  return out
}
const leaveText = (l: LeaveDay) => `${l.type.toLowerCase()} du ${frDate(l.from)} au ${frDate(l.to)}`

/** The planning of one week: the usual planning, replaced by what was imported or edited for that week and not applied yet. */
export async function weekPlan(week: string, departments: string[] | null) {
  const past = week < mondayIso()
  const people = past ? await pastPlans(week, departments) : await currentPlans(departments), leaves = await weekLeaves(week)
  const r = await pool.query(
    `SELECT r.value AS row FROM public.planning_changes c, jsonb_array_elements(c.rows) r
      WHERE c.status = 'Validé' AND c.week_start = $1 AND ($2::boolean OR c.applied_at IS NULL) ORDER BY c.id`, [week, past]).catch(() => ({ rows: [] as any[] }))
  const over = new Map<number, Record<string, DayValue>>()
  for (const x of r.rows) over.set(Number(x.row.userId), { ...(over.get(Number(x.row.userId)) || {}), ...(x.row.after || {}) })
  const rows: WeekRow[] = people.map((p) => ({ userId: p.id, name: p.name, department: p.department, days: { ...p.days, ...(over.get(p.id) || {}) }, planned: over.has(p.id), leave: leaves.get(p.id) || {} }))
  // The usual hours of the day and night posts, read from the planning itself.
  const count = new Map<string, number>()
  for (const row of rows) for (const d of WEEK) { const v = row.days[d.key]; if (v?.in && v?.out) count.set(`${v.in}-${v.out}`, (count.get(`${v.in}-${v.out}`) || 0) + 1) }
  const best = (night: boolean) => {
    const top = [...count.entries()].filter(([k]) => (k.slice(0, 5) >= "12:00") === night).sort((a, b) => b[1] - a[1])[0]
    return top ? { in: top[0].slice(0, 5), out: top[0].slice(6) } : null
  }
  return { rows, presets: { jour: best(false), nuit: best(true) } }
}

/** Saves the cells edited in the grid. Applied at once for the current week, on its Monday for a week to come. */
export async function saveWeek(week: string, edits: any[], admin: { username: string; departments: string[] | null }) {
  const today = mondayIso()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(week) || mondayOf(Number(week.slice(0, 4)), Number(week.slice(5, 7)), Number(week.slice(8, 10))) !== week) return { error: "Semaine invalide." }
  if (week < today) return { error: "Une semaine passée ne se modifie plus." }
  if (week > addDays(today, 7 * 12)) return { error: "Cette semaine est trop éloignée." }
  if (!Array.isArray(edits) || !edits.length || edits.length > 600) return { error: "Aucune modification à enregistrer." }
  const { rows: current } = await weekPlan(week, admin.departments)
  const byId = new Map(current.map((r) => [r.userId, r]))
  const out: PlanRow[] = []
  for (const e of edits) {
    const who = byId.get(Number(e?.userId))
    if (!who) return { error: "Un employé de cette grille n'est pas dans vos équipes. Rechargez la page." }
    const after: Record<string, DayValue> = { ...who.days }, changed: string[] = []
    for (const d of WEEK) {
      const v = e?.days?.[d.key]
      if (v === undefined) continue
      const shift = String(v?.shift || ""), tin = v?.in || null, tout = v?.out || null
      if (!["Repos", "Matin", "Soir", "Doublage"].includes(shift)) return { error: `${who.name}, ${d.name} : valeur non comprise.` }
      if (shift === "Repos" ? tin || tout : (tin || tout) && !(TIME.test(String(tin)) && TIME.test(String(tout)) && tin !== tout)) return { error: `${who.name}, ${d.name} : heures invalides. Écrivez par exemple 07:30 et 19:30.` }
      const next: DayValue = { shift, in: tin, out: tout }
      const off = who.leave[d.key]
      if (off && !off.pending && shift !== "Repos") return { error: `${who.name} est en congé validé (${leaveText(off)}) : impossible de le faire travailler ${d.name.toLowerCase()} ${frDate(addDays(week, WEEK.indexOf(d))).slice(0, 5)}. Rien n'a été enregistré.` }
      if (show(next) !== show(who.days[d.key])) { after[d.key] = next; changed.push(d.key) }
    }
    if (changed.length) out.push({ userId: who.userId, name: who.name, department: who.department, before: who.days, after, changed, full: true })
  }
  if (!out.length) return { error: "Aucune modification à enregistrer." }
  const later = week > today
  const cells = out.reduce((a, r) => a + r.changed.length, 0)
  const ins = await pool.query(
    `INSERT INTO public.planning_changes (source, label, rows, status, created_by, decided_by, decided_at, week_start, applied_at)
     VALUES ('grille', $1, $2, 'Validé', $3, $3, NOW(), $4, $5) RETURNING id`,
    [`Semaine du ${frDate(week)} · ${cells} case(s) modifiée(s) dans la grille`, JSON.stringify(out), admin.username, week, later ? null : new Date()])
  if (!later) await applyPlanning(out)
  return { id: ins.rows[0].id as number, people: out.length, cells, scheduled: later }
}

/**
 * The week as an Excel file in the client's own layout: one sheet per team, one block per post
 * (title « Du … Au … (07:30 au 19:30) », header « Nom et Prénom | Lundi … Dimanche », ✔ / ✖).
 * The same file can be changed in Excel and imported again.
 */
export async function weekWorkbook(week: string, departments: string[] | null, team?: string) {
  const legacy: Record<string, [string, string]> = { MATIN: ["07:00", "16:00"], SOIR: ["16:00", "23:00"], DOUBLAGE: ["07:00", "23:00"] }
  // A day that only names a shift gets the application's own hours for that shift, so the file stays complete.
  const rows = (await weekPlan(week, departments)).rows.map((r) => ({ ...r, days: Object.fromEntries(WEEK.map((d) => {
    const v = r.days[d.key], h = v && !v.in ? legacy[String(v.shift || "").toUpperCase()] : null
    if (r.leave[d.key] && !r.leave[d.key].pending) return [d.key, { shift: "Repos", in: null, out: null }]   // on validated leave: ✖ in the file
    return [d.key, h ? { ...v, in: h[0], out: h[1] } : v]
  })) as Record<string, DayValue> }))
  const wb = new ExcelJS.Workbook()
  const teams = [...new Set(rows.map((r) => r.department || "Équipe"))].filter((t) => !team || t === team).sort()
  const green = { type: "pattern" as const, pattern: "solid" as const, fgColor: { argb: "FF1F6F54" } }
  const thin = { style: "thin" as const, color: { argb: "FFB9CFC4" } }
  const border = { top: thin, left: thin, bottom: thin, right: thin }
  const sunday = addDays(week, 6)
  for (const t of teams) {
    const list = rows.filter((r) => (r.department || "Équipe") === t)
    const ws = wb.addWorksheet(`${t} du ${frDate(week).slice(0, 5).replace("/", "-")} Au ${frDate(sunday).slice(0, 5).replace("/", "-")}`.replace(/[\\/*?:[\]]/g, " ").slice(0, 31))
    ws.columns = [{ width: 30 }, ...WEEK.map(() => ({ width: 13 }))]
    const posts = new Map<string, { in: string; out: string }>()
    for (const r of list) for (const d of WEEK) { const v = r.days[d.key]; if (v?.in && v?.out) posts.set(`${v.in}-${v.out}`, { in: v.in, out: v.out }) }
    const ordered = [...posts.values()].sort((a, b) => a.in.localeCompare(b.in))
    let first = true
    const block = (title: string, people: WeekRow[], works: (v: DayValue) => boolean) => {
      if (!first) ws.addRow([])
      const head = ws.addRow([title]); ws.mergeCells(head.number, 1, head.number, 8)
      head.getCell(1).font = { bold: true, size: 12, color: { argb: "FFFFFFFF" } }; head.getCell(1).fill = green; head.getCell(1).alignment = { horizontal: "center" }; head.height = 22
      const h = ws.addRow(["Nom et Prénom", ...WEEK.map((d) => d.name)])
      h.eachCell((c) => { c.font = { bold: true }; c.border = border; c.alignment = { horizontal: "center" }; c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE8F1EC" } } })
      const from = h.number + 1
      for (const p of people) {
        const row = ws.addRow([p.name, ...WEEK.map((d) => (works(p.days[d.key]) ? "✔" : "✖"))])
        row.eachCell((c, i) => { c.border = border; if (i > 1) { c.alignment = { horizontal: "center" }; c.font = { bold: true, color: { argb: c.value === "✔" ? "FF1F6F54" : "FFC0392B" } } } })
      }
      const to = ws.rowCount
      const total = ws.addRow(["", ...WEEK.map((_, i) => ({ formula: `COUNTIF(${String.fromCharCode(66 + i)}${from}:${String.fromCharCode(66 + i)}${to},"✔")`, result: people.filter((p) => works(p.days[WEEK[i].key])).length }))])
      total.eachCell((c, i) => { if (i > 1) { c.font = { bold: true }; c.alignment = { horizontal: "center" } } })
      first = false
    }
    const same = (v: DayValue, h: { in: string; out: string }) => !!v && v.in === h.in && v.out === h.out
    const placed = new Set<number>()
    ordered.forEach((h, n) => {
      const people = list.filter((p) => WEEK.some((d) => same(p.days[d.key], h)))
      people.forEach((p) => placed.add(p.userId))
      block(`${n === 0 ? `Du ${frDate(week)} Au ${frDate(sunday)} ` : `Du ${frDate(week)} Au ${frDate(sunday)} `}(${h.in} au ${h.out})`, people, (v) => same(v, h))
    })
    // People who rest the whole week, or whose days carry no hours yet: listed in the first post, all ✖, so nobody is lost.
    const rest = list.filter((p) => !placed.has(p.userId))
    if (rest.length && ordered.length === 0) block(`Du ${frDate(week)} Au ${frDate(sunday)} (07:30 au 19:30)`, rest, () => false)
    else if (rest.length) block(`Du ${frDate(week)} Au ${frDate(sunday)} (${ordered[0].in} au ${ordered[0].out})`, rest, () => false)
  }
  if (!wb.worksheets.length) wb.addWorksheet("Planning")
  return Buffer.from(await wb.xlsx.writeBuffer())
}

/** Reads an uploaded sheet and returns what would change. Nothing is saved here. */
export async function readPlanning(file: Buffer, departments: string[] | null, week?: string): Promise<{ rows: PlanRow[]; errors: string[]; unchanged: number; grid?: GridInfo }> {
  const wb = new ExcelJS.Workbook()
  try { await wb.xlsx.load(file as any) } catch { return { rows: [] as PlanRow[], errors: ["Fichier illisible. Envoyez un fichier Excel .xlsx."], unchanged: 0 } }
  const ws = wb.worksheets[0]
  if (!ws) return { rows: [], errors: ["Le fichier ne contient aucune feuille."], unchanged: 0 }
  const blocks = gridBlocks(wb)
  if (isGrid(blocks)) return readGrid(blocks, departments, week)

  return { rows: [], errors: [blocks.length
    ? "Ce fichier n'a pas la structure attendue : il manque le titre de la semaine au-dessus du tableau, écrit comme « Du 14/12/2026 Au 20/12/2026 (07:30 au 19:30) », et les cases doivent contenir ✔ ou ✖."
    : "Ce fichier n'a pas la structure attendue : aucun tableau « Nom et Prénom | Lundi | Mardi | … | Dimanche » n'a été trouvé."], unchanged: 0 }
}

/** Writes validated changes into the planning the whole application uses. */
export async function applyPlanning(rows: PlanRow[]) {
  for (const row of rows) {
    const sets: string[] = [], vals: any[] = [row.userId]
    let hasHours = false
    for (const key of row.full ? WEEK.map((d) => d.key) : row.changed) {
      const d = row.after[key]
      if (!d || !(DAY_KEYS as readonly string[]).includes(key)) continue
      vals.push(d.shift, d.in, d.out)
      sets.push(`${key} = $${vals.length - 2}`, `${key}_in = $${vals.length - 1}`, `${key}_out = $${vals.length}`)
      if (d.in) hasHours = true
    }
    if (!sets.length) continue
    await pool.query(
      `INSERT INTO public.user_schedules (user_id, username) SELECT id, username FROM public.users WHERE id = $1 ON CONFLICT (user_id) DO NOTHING`, [row.userId])
    // Precise hours are read by the lateness calculation only on a "fixed" planning.
    if (hasHours) sets.push("is_fixed = TRUE", "is_coupure = FALSE")
    await pool.query(`UPDATE public.user_schedules SET ${sets.join(", ")} WHERE user_id = $1`, vals)
    if (hasHours) await pool.query(`UPDATE public.users SET is_fixed = TRUE, is_coupure = FALSE WHERE id = $1`, [row.userId])
    if (hasHours) {
      // The other working days keep their shift name: give them the application's own
      // hours for that shift (Matin 07:00-16:00, Soir 16:00-23:00) so lateness stays right.
      for (const key of DAY_KEYS) {
        await pool.query(
          `UPDATE public.user_schedules SET
             ${key}_in  = CASE UPPER(${key}) WHEN 'SOIR' THEN '16:00' ELSE '07:00' END,
             ${key}_out = CASE UPPER(${key}) WHEN 'MATIN' THEN '16:00' ELSE '23:00' END
           WHERE user_id = $1 AND COALESCE(${key}_in, '') = '' AND UPPER(COALESCE(${key}, '')) IN ('MATIN', 'SOIR', 'DOUBLAGE')`, [row.userId])
      }
    }
  }
}

/** The monthly report as an Excel file. */
export async function reportWorkbook(month: string, rows: any[]) {
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet(`Rapport ${month}`)
  ws.addRow(["ID pointeuse", "Employé", "Équipe", "Jours travaillés", "Absences", "Absences justifiées", "Retards (nombre)", "Heures de retard", "Congé (jours)", "Maladie (jours)", "Mise à pied (jours)", "Heures de présence", "Jours saisis à la main", "Jours en plus", "Prévision (jours payés)"])
  ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } }
  ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1F6F54" } }
  ws.columns = [{ width: 13 }, { width: 28 }, { width: 22 }, ...Array(12).fill({ width: 18 })]
  // Hours are written exactly, as an Excel duration shown « 12 h 42 » (no rounding; the cells can still be added up).
  for (const r of rows) ws.addRow([r.zk ?? "", r.name, r.department, r.present, r.absent, r.justified, r.late, Number(r.lateMinutes || 0) / 1440, r.leave, r.sick, r.suspended || 0, Number(r.workedMinutes || 0) / 1440, r.manual || 0, r.extraDays || 0, r.paidDays ?? ""])
  for (const c of [8, 12]) ws.getColumn(c).numFmt = '[h]" h "mm'
  ws.views = [{ state: "frozen", ySplit: 1 }]
  return Buffer.from(await wb.xlsx.writeBuffer())
}
