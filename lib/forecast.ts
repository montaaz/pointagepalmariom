/**
 * PRÉVISION DE PAIE — what each employee should be paid at the end of the month,
 * read from the planning: the days already worked, the days still planned, the paid
 * rest days of each week, validated leave, absences. Every rule is a setting, and each
 * employee can get a correction (salary, first day counted, amount added or removed).
 *
 * It follows the payroll already in the application: day value = monthly salary ÷ divisor
 * (the employee's own « nbmonth » when set), then advances and infractions are removed.
 * Bonuses, extras and « doublages » are not in the net: the application pays them at once.
 */
import { db, iso, monthView } from "./espace"
import { weekPlan, mondayIso, addDays, WEEK } from "./planning"

const pool = db()
const KEY = "paie_prevision"

export interface PayRules {
  /** Rest days paid in a week. */
  restPerWeek: number
  /** A week with no day worked, planned or on leave gives no paid rest. */
  restNeedsWork: boolean
  /** "mois": the days of the month (the application's own payroll rule); "fixe": always the same number. */
  divisor: "mois" | "fixe"
  fixedDays: number
  sickPaid: boolean
  justifiedPaid: boolean
  /** Remove the time of lateness from the pay. */
  lateDeduct: boolean
  hoursPerDay: number
  /** Minutes of lateness forgiven in the month. */
  lateGrace: number
  /** A coming week with no planning yet: "estime" counts 7 − restPerWeek working days, "zero" counts nothing. */
  unplanned: "estime" | "zero"
}
export const DEFAULT_RULES: PayRules = { restPerWeek: 2, restNeedsWork: true, divisor: "mois", fixedDays: 26, sickPaid: true, justifiedPaid: false, lateDeduct: false, hoursPerDay: 8, lateGrace: 0, unplanned: "estime" }

const num = (v: any, min: number, max: number, d: number) => { const n = Number(v); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d }
export const cleanRules = (r: any): PayRules => ({
  restPerWeek: Math.round(num(r?.restPerWeek, 0, 7, DEFAULT_RULES.restPerWeek)),
  restNeedsWork: r?.restNeedsWork === undefined ? DEFAULT_RULES.restNeedsWork : !!r.restNeedsWork,
  divisor: r?.divisor === "fixe" ? "fixe" : "mois",
  fixedDays: Math.round(num(r?.fixedDays, 1, 31, DEFAULT_RULES.fixedDays)),
  sickPaid: r?.sickPaid === undefined ? DEFAULT_RULES.sickPaid : !!r.sickPaid,
  justifiedPaid: !!r?.justifiedPaid,
  lateDeduct: !!r?.lateDeduct,
  hoursPerDay: num(r?.hoursPerDay, 1, 24, DEFAULT_RULES.hoursPerDay),
  lateGrace: Math.round(num(r?.lateGrace, 0, 100000, 0)),
  unplanned: r?.unplanned === "zero" ? "zero" : "estime",
})

let ready: Promise<void> | null = null
const ensure = () => (ready ||= pool.query(`
  CREATE TABLE IF NOT EXISTS public.pay_forecast_adjust (
    user_id    INTEGER NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    month      VARCHAR(7) NOT NULL,
    start_day  DATE,
    amount     NUMERIC(12,3) NOT NULL DEFAULT 0,
    note       TEXT,
    updated_by VARCHAR(255),
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, month)
  )`).then(() => pool.query(`ALTER TABLE public.pay_forecast_adjust ADD COLUMN IF NOT EXISTS days JSONB NOT NULL DEFAULT '{}'::jsonb, ADD COLUMN IF NOT EXISTS extra_days NUMERIC(5,1) NOT NULL DEFAULT 0`)).then(() => pool.query(`CREATE INDEX IF NOT EXISTS idx_planning_changes_week ON public.planning_changes (week_start) WHERE week_start IS NOT NULL`)).then(() => pool.query(`CREATE INDEX IF NOT EXISTS idx_leave_requests_user_dates ON public.leave_requests (user_id, start_date, end_date)`)).then(() => pool.query(`CREATE INDEX IF NOT EXISTS idx_pay_forecast_adjust_month ON public.pay_forecast_adjust (month)`)).then(() => undefined))

export async function getRules(): Promise<PayRules> {
  const r = await pool.query(`SELECT value FROM public.app_settings WHERE key = $1`, [KEY]).catch(() => ({ rows: [] as any[] }))
  try { return cleanRules(r.rows[0] ? JSON.parse(r.rows[0].value) : {}) } catch { return { ...DEFAULT_RULES } }
}
export async function saveRules(input: any) {
  const rules = cleanRules(input)
  await pool.query(
    `INSERT INTO public.app_settings (key, value, updated_at) VALUES ($1, $2, NOW())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`, [KEY, JSON.stringify(rules)])
  return rules
}

/** One correction per employee and per month. An empty correction removes the line. */
export async function saveAdjust(userId: number, month: string, input: { start?: string | null; amount?: any; note?: string }, by: string) {
  await ensure()
  const start = input.start && /^\d{4}-\d{2}-\d{2}$/.test(input.start) && input.start.slice(0, 7) === month ? input.start : null
  const amount = Math.round(num(input.amount, -1e6, 1e6, 0) * 1000) / 1000
  const note = String(input.note || "").trim().slice(0, 300)
  await pool.query(
    `INSERT INTO public.pay_forecast_adjust (user_id, month, start_day, amount, note, updated_by, updated_at) VALUES ($1, $2, $3, $4, $5, $6, NOW())
     ON CONFLICT (user_id, month) DO UPDATE SET start_day = EXCLUDED.start_day, amount = EXCLUDED.amount, note = EXCLUDED.note, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
    [userId, month, start, amount, note || null, by])
}

/**
 * Days corrected by hand in the calendar: T work, R rest, A absence, C leave, S sick leave, M suspension (mise à pied, not paid); null gives the day back
 * to the automatic reading. It changes the forecast only, never the pointage itself.
 */
export async function saveDays(userId: number, month: string, input: Record<string, string | null>, by: string) {
  await ensure()
  const [y, m] = month.split("-").map(Number), n = new Date(y, m, 0).getDate()
  const cur = await pool.query(`SELECT days FROM public.pay_forecast_adjust WHERE user_id = $1 AND month = $2`, [userId, month])
  const days: Record<string, string> = { ...(cur.rows[0]?.days || {}) }
  for (const [date, code] of Object.entries(input || {})) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date.slice(0, 7) !== month || Number(date.slice(8)) < 1 || Number(date.slice(8)) > n) continue
    if (code && "TRACSM".includes(code) && code.length === 1) days[date] = code; else delete days[date]
  }
  await pool.query(
    `INSERT INTO public.pay_forecast_adjust (user_id, month, days, updated_by, updated_at) VALUES ($1, $2, $3::jsonb, $4, NOW())
     ON CONFLICT (user_id, month) DO UPDATE SET days = EXCLUDED.days, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
    [userId, month, JSON.stringify(days), by])
  return Object.keys(days).length
}

/** Days added (or removed, with a minus) to the forecast of one employee for one month, typed in the report. */
export async function saveExtraDays(userId: number, month: string, value: any, by: string) {
  await ensure()
  const n = Math.round(num(String(value ?? "").replace(",", "."), -31, 31, 0) * 2) / 2
  await pool.query(
    `INSERT INTO public.pay_forecast_adjust (user_id, month, extra_days, updated_by, updated_at) VALUES ($1, $2, $3, $4, NOW())
     ON CONFLICT (user_id, month) DO UPDATE SET extra_days = EXCLUDED.extra_days, updated_by = EXCLUDED.updated_by, updated_at = NOW()`, [userId, month, n, by])
  return n
}

/**
 * Day codes sent to the page:
 * T worked · P planned (not worked yet) · R paid rest · r rest not paid · C leave · S sick leave · N unpaid leave
 * E estimated (week without planning yet) · J justified absence · A absence · - not counted (before the first day, or no record)
 */
/**
 * A short fingerprint of everything the forecast reads. The pages ask for it every few seconds:
 * when it changes they fetch the data again, otherwise nothing is recomputed (see the cache below).
 */
export async function dataVersion(month: string) {
  await ensure()
  const [y, m] = month.split("-").map(Number), table = `paiecurrent_${y}_${String(m).padStart(2, "0")}`
  const has = (await pool.query(`SELECT to_regclass($1) AS t`, [`public.${table}`])).rows[0].t
  const r = await pool.query(`SELECT md5(concat_ws('|',
      (SELECT concat(count(*), max(updated_at)) FROM public.pay_forecast_adjust WHERE month = $1),
      (SELECT concat(value, updated_at) FROM public.app_settings WHERE key = $2),
      (SELECT concat(count(*), max(id), md5(coalesce(string_agg(concat(status, applied_at), ',' ORDER BY id), ''))) FROM public.planning_changes),
      (SELECT concat(count(*), max(id), md5(coalesce(string_agg(concat(status, start_date, end_date, type, paid), ',' ORDER BY id), ''))) FROM public.leave_requests),
      (SELECT concat(count(*), max(id), md5(coalesce(string_agg(concat(id, type, date), ',' ORDER BY id), ''))) FROM public.absents WHERE date >= ($1 || '-01')::date AND date < (($1 || '-01')::date + interval '1 month')),
      (SELECT md5(coalesce(string_agg(concat(id, base_salary, nbmonth, "département", username), ',' ORDER BY id), '')) FROM public.users),
      (SELECT md5(coalesce(string_agg(s::text, ',' ORDER BY s.user_id), '')) FROM public.user_schedules s)
      ${has ? `, (SELECT concat(count(*), sum(present), sum(retard), sum(acompte), sum(infraction), sum(salaire_net), count(clock_in), count(clock_out), count(*) FILTER (WHERE paid), md5(coalesce(string_agg(remarque, ',' ORDER BY id), ''))) FROM public."${table}")` : ""}
    )) AS v`, [month, KEY])
  return `${r.rows[0].v}-${iso(new Date())}`
}
const cache = new Map<string, any>()

/** The forecast, recomputed only when something changed since the last call. */
export async function liveForecast(month: string, departments: string[] | null) {
  const version = await dataVersion(month), key = `${month}|${departments ? [...departments].sort().join(",") : "*"}|${version}`
  let hit = cache.get(key)
  if (!hit) {
    hit = forecast(month, departments)
    cache.set(key, hit)
    hit.catch(() => cache.delete(key))
    while (cache.size > 24) cache.delete(cache.keys().next().value as string)
  }
  return { ...(await hit), version }
}

type Code = "T" | "P" | "E" | "R" | "r" | "C" | "S" | "N" | "J" | "A" | "M" | "-"
const round3 = (n: number) => Math.round(n * 1000) / 1000
const mondayOfIso = (day: string) => { const [y, m, d] = day.split("-").map(Number); return mondayIso(new Date(y, m - 1, d)) }

export async function forecast(month: string, departments: string[] | null) {
  await ensure()
  const rules = await getRules()
  const [y, m] = month.split("-").map(Number)
  const first = iso(new Date(y, m - 1, 1)), last = iso(new Date(y, m, 0)), daysInMonth = new Date(y, m, 0).getDate()
  const today = iso(new Date()), thisMonday = mondayIso()

  const users = (await pool.query(
    `SELECT u.id, u.username, u."département" AS departement, u.base_salary, u.nbmonth, to_char(u.created_at, 'YYYY-MM-DD') AS created
       FROM public.users u WHERE ($1::text[] IS NULL OR u."département" = ANY($1::text[])) ORDER BY u."département", u.username`, [departments])).rows
  const adjust = new Map<number, any>((await pool.query(
    `SELECT user_id, to_char(start_day, 'YYYY-MM-DD') AS start, amount, note, days, extra_days, updated_by FROM public.pay_forecast_adjust WHERE month = $1`, [month])).rows.map((a: any) => [Number(a.user_id), a]))
  const table = `paiecurrent_${y}_${String(m).padStart(2, "0")}`
  const money = new Map<number, { advances: number; infractions: number; paid: boolean }>()
  const has = await pool.query(`SELECT to_regclass($1) AS t`, [`public.${table}`])
  if (has.rows[0].t) {
    const r = await pool.query(`SELECT user_id, COALESCE(SUM(acompte), 0) AS a, COALESCE(SUM(infraction), 0) AS i, BOOL_OR(COALESCE(paid, FALSE)) AS p FROM public."${table}" GROUP BY user_id`)
    for (const x of r.rows) money.set(Number(x.user_id), { advances: Number(x.a), infractions: Number(x.i), paid: !!x.p })
  }
  // The planning of every week that is not over yet: the current week and the ones to come.
  const plans = new Map<string, Map<number, any>>()
  const weeksToRead: string[] = []
  for (let w = mondayOfIso(first); w <= last; w = addDays(w, 7)) if (w >= thisMonday) weeksToRead.push(w)
  await Promise.all(weeksToRead.map(async (w) => { plans.set(w, new Map((await weekPlan(w, departments)).rows.map((r) => [r.userId, r]))) }))
  // A first week that began in the previous month: the rest days already taken there count against the
  // week's paid rest, so a week cut in two by the month change never pays more rest than a whole one.
  const restBefore = new Map<number, number>()
  const firstMonday = mondayOfIso(first)
  if (firstMonday < first) {
    if (firstMonday >= thisMonday) {
      const keys = ["lun", "mar", "mer", "jeu", "ven", "sam", "dim"]
      for (const [uid, row] of plans.get(firstMonday) || []) {
        let n = 0
        keys.forEach((k, i) => { if (addDays(firstMonday, i) < first && String(row?.days?.[k]?.shift || "").toLowerCase() === "repos") n++ })
        restBefore.set(uid, n)
      }
    } else {
      const prev = `paiecurrent_${firstMonday.slice(0, 4)}_${firstMonday.slice(5, 7)}`
      const r = await pool.query(
        `SELECT user_id, COUNT(*)::int AS n FROM public."${prev}" WHERE date >= $1 AND date < $2 AND LOWER(COALESCE(remarque, '')) = 'repos' GROUP BY user_id`,
        [firstMonday, first]).catch(() => ({ rows: [] as any[] }))
      for (const x of r.rows) restBefore.set(Number(x.user_id), Number(x.n))
    }
  }
  // Every employee's month is read in parallel, eight at a time (the pool holds ten connections).
  const views = new Map<number, any>()
  for (let i = 0; i < users.length; i += 8) await Promise.all(users.slice(i, i + 8).map(async (u: any) => { views.set(u.id, await monthView({ id: u.id }, month)) }))

  const rows = []
  for (const u of users) {
    const view = views.get(u.id)
    const adj = adjust.get(u.id)
    // Someone who joined during the month is counted from that day, unless a first day is set by hand.
    // The record's creation date is only when the employee was typed into the app: when the time clock
    // already has real days before it (clock-ins, leave), the employee was already there: the whole month counts.
    const created = u.created && u.created.slice(0, 7) === month ? u.created : null
    const firstReal = (view.days as any[]).find((d) => ["present", "late", "leave", "sick", "justified"].includes(d.status))?.date as string | undefined
    const joined = created && firstReal && firstReal < created ? null : created
    const start: string | null = adj?.start || joined
    const days: { date: string; code: Code; label: string; manual?: boolean }[] = []
    for (const d of view.days as any[]) {
      let code: Code, label = d.label || ""
      const hand = adj?.days?.[d.date] as string | undefined
      if (hand) { days.push({ date: d.date, code: hand as Code, label: "Corrigé à la main", manual: true }); continue }
      if (start && d.date < start) { code = "-"; label = "Avant le premier jour compté" }
      else if (d.date > today) {
        const wk = mondayOfIso(d.date), row = plans.get(wk)?.get(u.id)
        const idx = (new Date(`${d.date}T12:00:00`).getDay() + 6) % 7, key = WEEK[idx].key
        const off = row?.leave?.[key], v = row?.days?.[key]
        const hasPlan = WEEK.some((k) => row?.days?.[k.key]?.shift)
        // A leave counts on working days only: a rest day inside a leave stays a rest day, as it will once the day is past.
        if (off && !off.pending && (off.counted || !(v?.shift && /^repos$/i.test(v.shift)))) {
          const unpaid = off.paid === false || (off.paid == null && /sans solde/i.test(off.type))
          code = unpaid ? "N" : /maladie/i.test(off.type) ? "S" : "C"; label = off.type
        }
        else if (v?.shift && !/^repos$/i.test(v.shift)) { code = "P"; label = v.in && v.out ? `Planifié ${v.in} – ${v.out}` : `Planifié (${v.shift})` }
        else if (!hasPlan && rules.unplanned === "estime") {
          if (idx < 7 - rules.restPerWeek) { code = "E"; label = "Estimé : planning pas encore saisi" } else { code = "R"; label = "Repos (estimé)" }
        }
        else { code = "R"; label = v?.shift ? "Repos" : "Pas de planning" }
      }
      else if (d.status === "present" || d.status === "late") code = "T"
      else if (d.status === "pending" || d.status === "planned") { code = "P"; label = "Planifié aujourd'hui" }
      else if (d.status === "leave") code = d.unpaid ? "N" : "C"
      else if (d.status === "sick") code = d.unpaid ? "N" : "S"
      else if (d.status === "justified") code = "J"
      else if (d.status === "absent") code = "A"
      else if (d.status === "rest") code = "R"
      else { code = "-"; label = "Aucune donnée ce jour-là" }
      days.push({ date: d.date, code, label })
    }
    // Paid rest, week by week: at most « restPerWeek », the first ones of the week, and only in a week that counts.
    const weeks = new Map<string, typeof days>()
    for (const d of days) { const w = mondayOfIso(d.date); weeks.set(w, [...(weeks.get(w) || []), d]) }
    for (const [wk, list] of weeks) {
      const earns = list.some((d) => "TPECS".includes(d.code) || (rules.justifiedPaid && d.code === "J"))
      const allowed = rules.restNeedsWork && list.length === 7 && !earns ? 0 : rules.restPerWeek
      let given = wk === firstMonday && wk < first ? Math.min(rules.restPerWeek, restBefore.get(u.id) || 0) : 0
      for (const d of list) if (d.code === "R") { if (given < allowed) given++; else { d.code = "r"; d.label = allowed ? `Repos non payé (plus de ${rules.restPerWeek} dans la semaine)` : "Repos non payé (semaine sans travail)" } }
    }
    const count = (codes: string, until?: string) => days.filter((d) => codes.includes(d.code) && (!until || d.date <= until)).length
    const paidCodes = `TPERC${rules.sickPaid ? "S" : ""}${rules.justifiedPaid ? "J" : ""}`
    const salary = Number(u.base_salary || 0)
    const divisor = Number(u.nbmonth) > 0 ? Number(u.nbmonth) : rules.divisor === "fixe" ? rules.fixedDays : daysInMonth
    const dayValue = salary / divisor
    // With a divisor shorter than the month (26 days for example), the pay is the divisor MINUS the unpaid days:
    // otherwise an absence would cost nothing as long as enough paid days remain.
    const paidCount = count(paidCodes), unpaidCount = days.length - paidCount
    const baseDays = divisor < daysInMonth ? Math.max(0, divisor - unpaidCount) : paidCount
    const extraDays = Number(adj?.extra_days || 0), autoDays = Math.min(divisor, baseDays)
    const paidDays = Math.max(0, Math.min(divisor, baseDays + extraDays)), earnedDays = Math.min(divisor, count(paidCodes.replace("P", "").replace("E", ""), today) + days.filter((d) => d.manual && d.date > today && paidCodes.includes(d.code)).length)
    const lateMinutes = Number(view.totals.lateMinutes || 0)
    const lateCut = rules.lateDeduct ? (Math.max(0, lateMinutes - rules.lateGrace) / 60) * (dayValue / rules.hoursPerDay) : 0
    const cash = money.get(u.id) || { advances: 0, infractions: 0, paid: false }
    const extra = Number(adj?.amount || 0)
    const gross = dayValue * paidDays
    const net = Math.max(0, gross - lateCut - cash.advances - cash.infractions + extra)
    const t = { worked: count("T"), planned: count("P"), estimated: count("E"), restPaid: count("R"), restUnpaid: count("r"), leave: count("C"), sick: count("S"), unpaidLeave: count("N"), justified: count("J"), absent: count("A"), suspended: count("M"), skipped: count("-") }
    const notes: string[] = []
    if (extraDays) notes.push(`${Math.abs(extraDays)} jour${Math.abs(extraDays) > 1 ? "s" : ""} ${extraDays > 0 ? "ajouté" : "retiré"}${Math.abs(extraDays) > 1 ? "s" : ""} à la main dans le rapport.`)
    if (!salary) notes.push("Salaire non renseigné : aucun montant ne peut être calculé.")
    if (t.estimated) notes.push(`${t.estimated} jour${t.estimated > 1 ? "s" : ""} estimé${t.estimated > 1 ? "s" : ""} : le planning de ces semaines n'est pas encore saisi (${7 - rules.restPerWeek} jours de travail comptés par semaine).`)
    if (salary && !t.worked && !t.planned && !t.estimated && !t.leave && !t.sick) notes.push("Aucun jour travaillé ni planifié ce mois : vérifiez son planning.")
    if (t.absent) notes.push(`${t.absent} absence${t.absent > 1 ? "s" : ""} non justifiée${t.absent > 1 ? "s" : ""} : ${round3(t.absent * dayValue).toFixed(3).replace(".", ",")} DT en moins.`)
    if (t.restUnpaid) notes.push(`${t.restUnpaid} jour${t.restUnpaid > 1 ? "s" : ""} de repos non payé${t.restUnpaid > 1 ? "s" : ""} (au-delà de ${rules.restPerWeek} par semaine, ou semaine sans travail).`)
    if (t.justified && !rules.justifiedPaid) notes.push(`${t.justified} absence${t.justified > 1 ? "s" : ""} justifiée${t.justified > 1 ? "s" : ""}, non payée${t.justified > 1 ? "s" : ""} selon la règle actuelle.`)
    if (t.suspended) notes.push(`${t.suspended} jour${t.suspended > 1 ? "s" : ""} de mise à pied, non payé${t.suspended > 1 ? "s" : ""} : ${round3(t.suspended * dayValue).toFixed(3).replace(".", ",")} DT en moins.`)
    if (t.sick && !rules.sickPaid) notes.push(`${t.sick} jour${t.sick > 1 ? "s" : ""} de maladie non payé${t.sick > 1 ? "s" : ""} selon la règle actuelle.`)
    if (start && start > first) notes.push(`Compté à partir du ${start.split("-").reverse().join("/")}${adj?.start ? "" : " (date de création de l'employé)"}.`)
    if (t.skipped && !(start && start > first)) notes.push(`${t.skipped} jour${t.skipped > 1 ? "s" : ""} sans donnée de pointage, non compté${t.skipped > 1 ? "s" : ""}.`)
    if (Number(u.nbmonth) > 0) notes.push(`Diviseur propre à cet employé : ${divisor} jours (fiche employé).`)
    rows.push({
      id: u.id, name: u.username, department: u.departement || "", salary, divisor, dayValue: round3(dayValue),
      ...t, paidDays, autoDays, extraDays, earnedDays, lateMinutes, lateCut: round3(lateCut), advances: round3(cash.advances), infractions: round3(cash.infractions),
      gross: round3(gross), earned: round3(dayValue * earnedDays), loss: round3(Math.max(0, salary - gross)), adjust: round3(extra), note: adj?.note || "",
      manualDays: Object.keys(adj?.days || {}).length, totals: view.totals, start: adj?.start || null, autoStart: adj?.start ? null : joined, net: round3(net), paid: cash.paid, notes, days,
    })
  }
  return { month, first, last, today, daysInMonth, rules, rows }
}
