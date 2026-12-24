/**
 * Work time of a day read from ALL its fingerprints, not only the first and the last.
 *
 * - Fingerprints closer than 3 minutes are one passage (the finger put twice).
 * - An even number of passages, four or more, alternates entry / exit: the time worked is the sum of
 *   each entry → exit (06:42 → 16:39, then 23:39 → 23:46), the time outside is not counted.
 * - Two passages, or an odd number (one fingerprint is missing, nobody can say which): first → last.
 *
 * Times are "HH:mm", in the order they were punched; a time smaller than the one before is the next day.
 */
export type PunchSession = { in: string; out: string; mins: number }

const toMin = (t: string) => { const m = /^(\d{1,2}):(\d{2})/.exec(String(t || "").trim()); return m ? Number(m[1]) * 60 + Number(m[2]) : null }

export function parsePunches(v: any): string[] {
  const list = Array.isArray(v) ? v : typeof v === "string" ? v.split(",") : []
  return list.map((x: any) => String(x || "").trim().slice(0, 5)).filter((x: string) => toMin(x) !== null)
}

/** Passages of the day: fingerprints less than 3 minutes after the one kept before are dropped. */
export function passages(times: string[]): { time: string; at: number }[] {
  const out: { time: string; at: number }[] = []
  let prev = -Infinity, shift = 0
  for (const t of parsePunches(times)) {
    let at = (toMin(t) as number) + shift
    if (at < prev - 0.5 && prev !== -Infinity) { shift += 1440; at += 1440 }
    if (out.length && at - out[out.length - 1].at < 3) { prev = at; continue }
    out.push({ time: t, at }); prev = at
  }
  return out
}

export function punchSessions(times: string[]): { sessions: PunchSession[]; paired: boolean; count: number } {
  const p = passages(times)
  if (p.length < 2) return { sessions: [], paired: false, count: p.length }
  if (p.length >= 4 && p.length % 2 === 0) {
    const sessions: PunchSession[] = []
    for (let i = 0; i < p.length; i += 2) sessions.push({ in: p[i].time, out: p[i + 1].time, mins: p[i + 1].at - p[i].at })
    return { sessions, paired: true, count: p.length }
  }
  const a = p[0], b = p[p.length - 1]
  return { sessions: [{ in: a.time, out: b.time, mins: b.at - a.at }], paired: false, count: p.length }
}

/**
 * What a day with three fingerprints or more shows: entrée 1 → sortie 1, entrée 2 → sortie 2…
 * With an odd number the last one is an entry without its exit yet (out "" and mins -1).
 * null for one or two fingerprints, or more than eight.
 */
export function passList(times: any): PunchSession[] | null {
  const p = passages(parsePunches(times))
  if (p.length < 3 || p.length > 8) return null
  const list: PunchSession[] = []
  for (let i = 0; i < p.length; i += 2) list.push(p[i + 1] ? { in: p[i].time, out: p[i + 1].time, mins: p[i + 1].at - p[i].at } : { in: p[i].time, out: "", mins: -1 })
  return list
}

/** Minutes worked from the fingerprints when they pair up (4, 6…); null when first → last is all that can be said. */
export function pairedMinutes(times: any): number | null {
  const r = punchSessions(parsePunches(times))
  return r.paired ? r.sessions.reduce((s, x) => s + x.mins, 0) : null
}

export const fmtMins = (m: number) => `${Math.floor(m / 60)}h ${Math.round(m % 60)}m`
