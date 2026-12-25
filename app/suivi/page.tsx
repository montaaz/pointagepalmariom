"use client"

/**
 * SUIVI DES NOTIFICATIONS — every notification sent to an employee, day by day:
 * did it leave, did it reach the phone, did the employee see it. Refreshed by itself.
 */
import { matchPerson, usePeopleIndex } from "@/lib/people-search"
import { useCallback, useEffect, useMemo, useState } from "react"
import { Sidebar } from "@/components/sidebar"
import { BellRing, ChevronLeft, ChevronRight, Search, Send, Smartphone, Eye, BellOff, AlertTriangle, Loader2, ShieldAlert, Check } from "lucide-react"

type Row = { id: number; userId: number; name: string; department: string; kind: string; title: string; body: string; at: string; status: "sent" | "none" | "failed"; received: string | null; seen: string | null }
type Filter = "all" | "seen" | "received" | "waiting" | "problem"

const KIND: Record<string, string> = { alerte: "Alerte", planning: "Planning", conge: "Congé", autre: "Autre" }
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Tunis" }).format(new Date())
const shift = (day: string, n: number) => { const d = new Date(`${day}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const long = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })
/** Where the notification stands: 3 = seen, 2 = on the phone, 1 = left the server, 0 = could not leave. */
const step = (r: Row) => (r.status !== "sent" ? 0 : r.seen ? 3 : r.received ? 2 : 1)

export default function SuiviPage() {
  const [day, setDay] = useState(today())
  const [rows, setRows] = useState<Row[] | null>(null)
  const [denied, setDenied] = useState(false)
  const [q, setQ] = useState(""), [filter, setFilter] = useState<Filter>("all"), [kind, setKind] = useState("all")
  const [at, setAt] = useState("")

  const load = useCallback(async (d: string) => {
    const r = await fetch(`/api/admin/espace/notifs?day=${d}`, { cache: "no-store" }).catch(() => null)
    if (!r) return
    if (r.status === 401 || r.status === 403) return setDenied(true)
    const j = await r.json().catch(() => null)
    if (j?.ok) { setRows(j.rows); setAt(new Date().toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", second: "2-digit" })) }
  }, [])
  useEffect(() => {
    setRows(null); load(day)
    // Live: every 8 seconds while the page is in front.
    const t = setInterval(() => { if (document.visibilityState === "visible") load(day) }, 8000)
    return () => clearInterval(t)
  }, [day, load])

  const all = rows || []
  const count = useMemo(() => ({
    total: all.length, sent: all.filter((r) => step(r) >= 1).length, received: all.filter((r) => step(r) >= 2).length,
    seen: all.filter((r) => step(r) === 3).length, problem: all.filter((r) => step(r) === 0).length, waiting: all.filter((r) => step(r) === 1).length,
  }), [all])
  const people = usePeopleIndex()
  const list = useMemo(() => {
    const s = q.trim().toLowerCase()
    return all.filter((r) => (kind === "all" || r.kind === kind)
      && (filter === "all" || (filter === "seen" && step(r) === 3) || (filter === "received" && step(r) === 2) || (filter === "waiting" && step(r) === 1) || (filter === "problem" && step(r) === 0))
      && matchPerson(s, people, r.userId, r.name, r.department, r.title))
  }, [all, q, filter, kind, people])
  const isToday = day === today()

  const cards: { key: Filter; label: string; value: number; hint: string; icon: any; tone: string }[] = [
    { key: "all", label: "Notifications", value: count.total, hint: "du jour", icon: BellRing, tone: "#1f6f54" },
    { key: "seen", label: "Vues", value: count.seen, hint: "l'employé l'a ouverte", icon: Eye, tone: "#15803d" },
    { key: "received", label: "Reçues, pas encore vues", value: count.received - count.seen, hint: "arrivées sur le téléphone", icon: Smartphone, tone: "#1d4ed8" },
    { key: "waiting", label: "En attente", value: count.waiting, hint: "parties, téléphone pas encore joint", icon: Send, tone: "#b45309" },
    { key: "problem", label: "Non envoyées", value: count.problem, hint: "notifications non activées ou refusées", icon: BellOff, tone: "#b91c1c" },
  ]

  return (
    <div className="flex h-screen overflow-hidden flex-col bg-[#f4f8f5] lg:flex-row">
      <Sidebar />
      <main className="flex-1 overflow-y-auto pt-24 lg:pt-0 h-full">
        <div className="mx-auto max-w-[1400px] p-4 sm:p-6 lg:p-8">
          <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-[11px] font-black uppercase tracking-[.25em] text-[#a67c2e]">Notifications</p>
              <h1 className="text-2xl sm:text-3xl font-bold text-[#12332a]">Suivi des notifications</h1>
              <p className="mt-1 text-sm text-[#4d665d]">Pour chaque employé : la notification est-elle partie, arrivée sur son téléphone, et l'a-t-il vue.</p>
            </div>
            <div className="flex items-center gap-2">
              <button onClick={() => setDay(shift(day, -1))} aria-label="Jour précédent" className="grid h-11 w-11 place-items-center rounded-xl border border-[#b9cfc4] bg-white text-[#12332a] hover:bg-[#eef5f1]"><ChevronLeft className="h-5 w-5" /></button>
              <label className="flex h-11 items-center rounded-xl border border-[#b9cfc4] bg-white px-3 text-sm font-bold capitalize text-[#12332a]">
                <span className="hidden sm:inline mr-3">{long(day)}</span>
                <input type="date" value={day} max={today()} onChange={(e) => e.target.value && setDay(e.target.value)} aria-label="Choisir le jour" className="bg-transparent text-sm font-bold outline-none" />
              </label>
              <button onClick={() => setDay(shift(day, 1))} disabled={isToday} aria-label="Jour suivant" className="grid h-11 w-11 place-items-center rounded-xl border border-[#b9cfc4] bg-white text-[#12332a] hover:bg-[#eef5f1] disabled:opacity-40"><ChevronRight className="h-5 w-5" /></button>
              {!isToday && <button onClick={() => setDay(today())} className="h-11 rounded-xl bg-[#1f6f54] px-4 text-sm font-bold text-white">Aujourd'hui</button>}
            </div>
          </div>

          {denied ? (
            <p className="flex items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm font-semibold text-amber-900"><ShieldAlert className="h-5 w-5" />Reconnectez-vous avec un compte administrateur ou manager pour ouvrir cette page.</p>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
                {cards.map((c) => (
                  <button key={c.key} onClick={() => setFilter(c.key)} aria-pressed={filter === c.key}
                    className={`rounded-2xl border bg-white p-4 text-left transition hover:shadow-md ${filter === c.key ? "border-[#1f6f54] ring-2 ring-[#1f6f54]/25" : "border-[#d5e3da]"}`}>
                    <span className="flex items-center justify-between"><span className="text-xs font-bold text-[#4d665d]">{c.label}</span><c.icon className="h-4 w-4" style={{ color: c.tone }} /></span>
                    <b className="mt-1 block text-3xl font-bold tabular-nums" style={{ color: c.tone }}>{c.value}</b>
                    <span className="block text-[11px] leading-tight text-[#6b8378]">{c.hint}</span>
                  </button>
                ))}
              </div>

              <div className="mt-5 flex flex-wrap items-center gap-3">
                <label className="flex h-11 min-w-[220px] flex-1 items-center gap-2 rounded-xl border border-[#b9cfc4] bg-white px-3 text-[#4d665d]"><Search className="h-4 w-4" />
                  <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Chercher un employé, une équipe, un titre" aria-label="Chercher" className="w-full bg-transparent text-sm text-[#12332a] outline-none" /></label>
                <div className="flex gap-1 rounded-xl bg-[#e6f3ec] p-1" role="group" aria-label="Type de notification">
                  {["all", "alerte", "planning", "conge", "autre"].map((k) => <button key={k} onClick={() => setKind(k)} aria-pressed={kind === k} className={`h-9 rounded-lg px-3 text-xs font-bold ${kind === k ? "bg-[#1f6f54] text-white" : "text-[#4d665d]"}`}>{k === "all" ? "Tout" : KIND[k]}</button>)}
                </div>
                <span className="flex items-center gap-2 text-xs font-semibold text-[#4d665d]">{isToday && <i className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />}{isToday ? "En direct" : "Journée passée"}{at && ` · mis à jour à ${at}`}</span>
              </div>

              <div className="mt-4 overflow-hidden rounded-2xl border border-[#d5e3da] bg-white">
                {rows === null ? (
                  <p className="flex items-center justify-center gap-3 p-12 text-[#4d665d]"><Loader2 className="h-5 w-5 animate-spin" />Chargement…</p>
                ) : !list.length ? (
                  <p className="p-12 text-center text-sm text-[#4d665d]">{all.length ? "Aucune notification ne correspond à ce filtre." : "Aucune notification envoyée aux employés ce jour-là."}</p>
                ) : (
                  <ul className="divide-y divide-[#e3ede7]">
                    {list.map((r) => {
                      const s = step(r)
                      return (
                        <li key={r.id} className="grid gap-3 p-4 lg:grid-cols-[minmax(190px,1.1fr)_minmax(0,2fr)_auto] lg:items-center">
                          <div className="flex items-center gap-3 min-w-0">
                            <span className="grid h-10 w-10 flex-none place-items-center rounded-xl bg-[#1f6f54] font-bold text-white">{r.name.charAt(0).toUpperCase()}</span>
                            <div className="min-w-0"><b className="block truncate text-sm text-[#12332a]">{r.name}</b><span className="block truncate text-xs text-[#6b8378]">{r.department || "Sans équipe"}</span></div>
                          </div>
                          <div className="min-w-0">
                            <p className="flex flex-wrap items-center gap-2 text-sm font-bold text-[#12332a]"><span className="rounded-md bg-[#e6f3ec] px-2 py-0.5 text-[10px] font-black uppercase tracking-wider text-[#1f6f54]">{KIND[r.kind] || "Autre"}</span>{r.title}</p>
                            <p className="mt-0.5 text-xs leading-relaxed text-[#4d665d]">{r.body}</p>
                          </div>
                          {s === 0 ? (
                            <span className="inline-flex items-center gap-2 rounded-xl bg-red-50 px-3 py-2 text-xs font-bold text-red-700">
                              {r.status === "none" ? <BellOff className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
                              <span>{r.at} · Non envoyée<br /><span className="font-semibold">{r.status === "none" ? "notifications non activées sur son téléphone" : "le téléphone a refusé l'envoi"}</span></span>
                            </span>
                          ) : (
                            <ol className="flex items-center gap-1 text-[11px] font-bold" aria-label="Avancement">
                              {[{ n: 1, label: "Envoyée", time: r.at, icon: Send }, { n: 2, label: "Reçue", time: r.received, icon: Smartphone }, { n: 3, label: "Vue", time: r.seen, icon: Eye }].map((x, i) => (
                                <li key={x.n} className="flex items-center gap-1">
                                  {i > 0 && <span className={`h-0.5 w-4 rounded ${s >= x.n ? "bg-emerald-500" : "bg-[#d5e3da]"}`} />}
                                  <span className={`flex items-center gap-1.5 rounded-xl px-2.5 py-2 ${s >= x.n ? "bg-emerald-50 text-emerald-800" : "bg-[#f1f5f3] text-[#8aa093]"}`}>
                                    {s >= x.n ? <Check className="h-3.5 w-3.5" /> : <x.icon className="h-3.5 w-3.5" />}
                                    <span>{x.label}<br /><span className="font-semibold tabular-nums">{s >= x.n ? x.time || "" : "—"}</span></span>
                                  </span>
                                </li>
                              ))}
                            </ol>
                          )}
                        </li>
                      )
                    })}
                  </ul>
                )}
              </div>
              <p className="mt-3 text-xs leading-relaxed text-[#6b8378]">« Reçue » : le téléphone confirme que la notification est arrivée (il faut qu'il ait Internet). « Vue » : l'employé a touché la notification ou ouvert son espace. Un téléphone qui n'a pas ouvert l'application depuis la mise à jour confirme seulement après sa prochaine ouverture.</p>
            </>
          )}
        </div>
      </main>
    </div>
  )
}
