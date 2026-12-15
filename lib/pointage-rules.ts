import { db } from "./espace"

const pool = db()

/**
 * The rules of the attendance calculation that the administrator can switch on or off
 * and adjust in Paramètres → Règles de pointage. Stored in app_settings.
 */
export interface PointageRules {
  /** Automatic fine when a lateness goes over a number of minutes. */
  fine: { on: boolean; afterMinutes: number; amount: number }
  /** Minutes of lateness that are forgiven (not counted at all). */
  tolerance: { on: boolean; minutes: number }
  /** Automatic "unjustified absence" when nobody punched some minutes after the start. */
  autoAbsence: { on: boolean; afterMinutes: number }
  /** Night posts: the exit of the next morning is attached to the night. */
  night: { on: boolean; marginHours: number }
  /** Special two-service rule of the team named Chef_Cuisine. */
  chef: { on: boolean }
  /** The old modes (Normal, Coupure) offered in the Calendrier page. */
  legacyModes: { on: boolean }
}

export const DEFAULT_POINTAGE_RULES: PointageRules = {
  fine: { on: true, afterMinutes: 10, amount: 30 },
  tolerance: { on: false, minutes: 5 },
  autoAbsence: { on: true, afterMinutes: 30 },
  night: { on: true, marginHours: 4 },
  chef: { on: false },
  legacyModes: { on: false },
}

const KEY = "pointage_regles"
const num = (v: any, min: number, max: number, d: number) => { const n = Number(v); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d }
const bool = (v: any, d: boolean) => typeof v === "boolean" ? v : d

export function cleanPointageRules(x: any): PointageRules {
  const D = DEFAULT_POINTAGE_RULES, i = x && typeof x === "object" ? x : {}
  return {
    fine: { on: bool(i.fine?.on, D.fine.on), afterMinutes: Math.round(num(i.fine?.afterMinutes, 0, 600, D.fine.afterMinutes)), amount: Math.round(num(i.fine?.amount, 0, 10000, D.fine.amount) * 1000) / 1000 },
    tolerance: { on: bool(i.tolerance?.on, D.tolerance.on), minutes: Math.round(num(i.tolerance?.minutes, 0, 120, D.tolerance.minutes)) },
    autoAbsence: { on: bool(i.autoAbsence?.on, D.autoAbsence.on), afterMinutes: Math.round(num(i.autoAbsence?.afterMinutes, 0, 720, D.autoAbsence.afterMinutes)) },
    night: { on: bool(i.night?.on, D.night.on), marginHours: Math.round(num(i.night?.marginHours, 0.5, 8, D.night.marginHours) * 2) / 2 },
    chef: { on: false }, // the « Chef_Cuisine » rule is retired: that team follows its planning like the others
    legacyModes: { on: false }, // retired: the Calendrier takes its hours from the planning only
  }
}

export async function getPointageRules(): Promise<PointageRules> {
  const r = await pool.query(`SELECT value FROM public.app_settings WHERE key = $1`, [KEY]).catch(() => ({ rows: [] as any[] }))
  try { return cleanPointageRules(r.rows[0] ? JSON.parse(r.rows[0].value) : {}) } catch { return cleanPointageRules({}) }
}

export async function savePointageRules(input: any) {
  const rules = cleanPointageRules(input)
  await pool.query(
    `INSERT INTO public.app_settings (key, value, updated_at) VALUES ($1, $2, NOW())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`, [KEY, JSON.stringify(rules)])
  return rules
}
