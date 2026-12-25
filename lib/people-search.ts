"use client"

/**
 * One way to search an employee everywhere: by name, team, e-mail, telephone, pointeuse (ZKT) ID or employee ID.
 * Lists that only carry the employee's id get the other fields from a small index loaded once per page visit.
 */
import { useEffect, useState } from "react"

export type Person = { zk: string; phone: string; email: string }
export type PeopleIndex = Map<string, Person>

let cache: Promise<PeopleIndex> | null = null
const load = () => (cache ||= fetch("/api/admin/espace/people-index", { credentials: "include" })
  .then((r) => (r.ok ? r.json() : null))
  .then((d) => new Map<string, Person>((d?.people || []).map((p: any) => [String(p.id), { zk: p.zk == null ? "" : String(p.zk), phone: p.phone || "", email: p.email || "" }])))
  .catch(() => { cache = null; return new Map<string, Person>() }))

export function usePeopleIndex(): PeopleIndex {
  const [idx, setIdx] = useState<PeopleIndex>(() => new Map())
  useEffect(() => { let on = true; load().then((m) => { if (on) setIdx(m) }); return () => { on = false } }, [])
  return idx
}

const plain = (s: any) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim()
const digits = (s: any) => String(s ?? "").replace(/\D/g, "")

/**
 * true when the employee matches what was typed.
 * - words: found in the name or any text given (team, reason…), or in the e-mail;
 * - a number: the pointeuse ID or the employee ID starting with it, or the telephone containing it (3 digits or more).
 */
export function matchPerson(query: any, idx: PeopleIndex | null, userId: any, ...texts: any[]): boolean {
  const q = plain(query)
  if (!q) return true
  const p = userId != null && idx ? idx.get(String(userId)) : undefined
  if (texts.some((t) => plain(t).includes(q))) return true
  if (p?.email && plain(p.email).includes(q)) return true
  const n = digits(q)
  if (n && n.length === q.replace(/\s/g, "").length) {
    if (userId != null && String(userId).startsWith(n)) return true
    if (p?.zk && p.zk.startsWith(n)) return true
    if (n.length >= 3 && p?.phone && digits(p.phone).includes(n)) return true
  }
  return false
}
