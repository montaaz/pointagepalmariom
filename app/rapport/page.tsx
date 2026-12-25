"use client"

/** RAPPORT MENSUEL — one line per employee: days worked, absences, hours late, leave, sick leave. */
import { matchPerson, usePeopleIndex } from "@/lib/people-search"
import { NiceSelect } from "@/components/ui/nice-select"
import { useEffect, useMemo, useState } from "react"
import { Sidebar } from "@/components/sidebar"
import Forecast from "./Forecast"
import { useForecast } from "@/lib/use-forecast"
import { ChevronLeft, ChevronRight, Download, Printer, Loader2, Search, ShieldAlert } from "lucide-react"

const MONTHS = ["Janvier", "Février", "Mars", "Avril", "Mai", "Juin", "Juillet", "Août", "Septembre", "Octobre", "Novembre", "Décembre"]
const hm = (min: number) => `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, "0")}`
const btn = "inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition active:scale-[.98] disabled:opacity-40"

export default function RapportPage() {
  const now = new Date()
  const [month, setMonth] = useState(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`)
  const [team, setTeam] = useState("all"), [q, setQ] = useState("")
  const [tab, setTab] = useState<"pointage" | "paie">("pointage")
  // One live source for the whole page: pointage totals + forecast, refreshed by itself when anything changes.
  const live = useForecast(month, tab === "pointage")
  const denied = live.denied
  const data = useMemo(() => live.data ? { rows: live.data.rows.map((r: any) => ({ id: r.id, name: r.name, department: r.department, ...r.totals })) } : null, [live.data])
  const fc = useMemo<Record<number, any>>(() => Object.fromEntries((live.data?.rows || []).map((x: any) => [x.id, x])), [live.data])
  const [plus, setPlus] = useState<Record<number, string>>({}), [saving, setSaving] = useState<number | null>(null), [warn, setWarn] = useState("")
  useEffect(() => { setPlus({}) }, [month])
  const savePlus = async (id: number) => {
    const v = plus[id]; if (v === undefined) return
    const n = v.trim() === "" ? 0 : Number(v.replace(",", "."))
    if (Number.isNaN(n)) { setWarn("Tapez un nombre de jours, par exemple 2 ou 0,5."); return }
    if (n === Number(fc[id]?.extraDays || 0)) { setPlus(({ [id]: _, ...rest }) => rest); return }
    setSaving(id); setWarn("")
    const d = await fetch("/api/admin/espace/forecast/extra", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ userId: id, month, days: n }) }).then((r) => r.json()).catch(() => null)
    if (!d?.ok) setWarn(d?.message || "Enregistrement impossible."); else { await live.refresh(); setPlus(({ [id]: _, ...rest }) => rest) }
    setSaving(null)
  }
  useEffect(() => { if (window.location.hash === "#paie") setTab("paie") }, [])
  const go = (t: "pointage" | "paie") => { setTab(t); history.replaceState(null, "", t === "paie" ? "#paie" : window.location.pathname) }
  const [y, m] = month.split("-").map(Number)
  const move = (d: number) => { const t = new Date(y, m - 1 + d, 1); setMonth(`${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}`) }
  const isCurrent = y === now.getFullYear() && m === now.getMonth() + 1
  const teams = useMemo(() => Array.from(new Set((data?.rows || []).map((r: any) => r.department))).filter(Boolean) as string[], [data])
  const people = usePeopleIndex()
  const rows = useMemo(() => (data?.rows || []).filter((r: any) => (team === "all" || r.department === team) && matchPerson(q, people, r.id, r.name, r.department)), [data, team, q, people])
  const sum = (k: string) => rows.reduce((a: number, r: any) => a + Number(r[k] || 0), 0)

  return (
    <div className="flex h-screen overflow-hidden flex-col bg-[#f4f8f5] lg:flex-row print:block print:h-auto print:bg-white">
      <Sidebar />
      <main className="flex-1 overflow-y-auto pt-24 lg:pt-0 h-full print:overflow-visible print:pt-0">
        <div className="mx-auto max-w-[1400px] p-4 sm:p-6 lg:p-8 print:p-0">
          <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-[11px] font-black uppercase tracking-[.25em] text-[#a67c2e]">Pointage</p>
              <h1 className="text-2xl sm:text-3xl font-bold text-[#12332a]">{tab === "paie" ? "Prévision de paie" : "Rapport mensuel"} · {MONTHS[m - 1]} {y}</h1>
              <p className="mt-1 text-sm text-[#4d665d] print:hidden">{tab === "paie" ? "Ce que chaque employé devrait toucher à la fin du mois, d'après le pointage et le planning." : "Total par employé : jours travaillés, absences, heures de retard, congés validés, maladie et mise à pied."}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2 print:hidden">
              <div className="inline-flex items-center rounded-xl border border-[#b9cfc4] bg-white">
                <button onClick={() => move(-1)} aria-label="Mois précédent" className="p-2.5"><ChevronLeft className="h-4 w-4" /></button>
                <span className="min-w-36 text-center text-sm font-bold text-[#12332a]">{MONTHS[m - 1]} {y}</span>
                <button onClick={() => move(1)} disabled={isCurrent && tab !== "paie"} aria-label="Mois suivant" className="p-2.5 disabled:opacity-30"><ChevronRight className="h-4 w-4" /></button>
              </div>
              {tab === "pointage" && <a href={`/api/admin/espace/report.xlsx?m=${month}`} className={`${btn} bg-[#1f6f54] text-white`}><Download className="h-4 w-4" />Excel</a>}
              <button onClick={() => window.print()} className={`${btn} border border-[#b9cfc4] bg-white text-[#12332a]`}><Printer className="h-4 w-4" />Imprimer</button>
            </div>
          </div>

          <div className="mb-5 inline-flex rounded-2xl border border-[#b9cfc4] bg-white p-1 print:hidden" role="tablist">
            {([["pointage", "Pointage"], ["paie", "Prévision de paie"]] as const).map(([k, l]) => (
              <button key={k} role="tab" aria-selected={tab === k} onClick={() => go(k)} style={{ padding: "9px 18px", borderRadius: 12, fontSize: 14, fontWeight: 800, background: tab === k ? "#12332a" : "transparent", color: tab === k ? "#fff" : "#4d665d" }}>{l}</button>
            ))}
          </div>

          {tab === "paie" ? <Forecast month={month} /> : denied ? (
            <div className="mx-auto max-w-lg rounded-3xl border border-[#b9cfc4] bg-white p-8 text-center shadow-md">
              <ShieldAlert className="mx-auto mb-3 h-10 w-10 text-[#a67c2e]" />
              <h2 className="text-xl font-bold text-[#12332a]">Reconnexion nécessaire</h2>
              <p className="mt-2 text-sm text-[#4d665d]">Déconnectez-vous puis reconnectez-vous pour ouvrir cette page.</p>
            </div>
          ) : !data ? <div className="flex justify-center p-20"><Loader2 className="h-8 w-8 animate-spin text-[#1f6f54]" /></div> : (
            <>
              <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-5 print:hidden">
                {[["Jours travaillés", sum("present"), "text-emerald-700"], ["Absences", sum("absent"), "text-rose-700"], ["Heures de retard", hm(sum("lateMinutes")), "text-amber-700"], ["Jours de congé", sum("leave"), "text-violet-700"], ["Jours de maladie", sum("sick"), "text-sky-700"]].map(([l, v, c]: any) => (
                  <div key={l} className="rounded-2xl border border-[#b9cfc4] bg-white p-4 shadow-sm"><p className={`text-2xl font-bold ${c}`}>{v}</p><p className="text-xs text-[#4d665d]">{l}</p></div>
                ))}
              </div>
              <div className="mb-4 flex flex-wrap gap-3 print:hidden">
                <div className="relative min-w-52 flex-1"><Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#1f6f54]/60" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Rechercher un employé…" className="h-11 w-full rounded-xl border border-[#b9cfc4] bg-white pl-10 pr-3 text-sm outline-none" /></div>
                <NiceSelect value={team} onChange={(e) => setTeam(e.target.value)} className="h-11 rounded-xl border border-[#b9cfc4] bg-white px-3 text-sm font-semibold text-[#12332a]"><option value="all">Toutes les équipes</option>{teams.map((t) => <option key={t}>{t}</option>)}</NiceSelect>
              </div>
              {warn && <p style={{ margin: "0 0 12px", padding: "10px 14px", borderRadius: 12, background: "#fef1f0", border: "1px solid #f3b9b3", color: "#8f1d14", fontSize: 13.5 }}>{warn}</p>}
              <p className="print:hidden" style={{ margin: "0 2px 10px", fontSize: 13, color: "#4d665d" }}><b style={{ color: "#0a6a45" }}>Prévision</b> = jours payés prévus à la fin du mois (pointage + planning + repos payés). Dans « Jours en plus », tapez le nombre de jours à ajouter pour un employé (ou un nombre négatif pour en retirer), puis Entrée. Les jours marqués dans le calendrier de l'onglet « Prévision de paie » sont comptés ici (travail, absence, congé, maladie, mise à pied).</p>
              <div className="overflow-x-auto rounded-2xl border border-[#b9cfc4] bg-white shadow-sm print:border-0 print:shadow-none">
                <table className="w-full min-w-[1100px] text-sm print:min-w-0 print:text-xs">
                  <thead><tr className="border-b border-[#dbe7e0] text-left text-[11px] uppercase tracking-wider text-[#6b8279]">
                    <th className="p-3.5" style={{ whiteSpace: "nowrap" }}>ID pointeuse</th><th className="p-3.5">Employé</th><th className="p-3.5">Équipe</th><th className="p-3.5 text-right">Jours travaillés</th><th className="p-3.5 text-right">Absences</th><th className="p-3.5 text-right">Justifiées</th><th className="p-3.5 text-right">Retards</th><th className="p-3.5 text-right">Heures de retard</th><th className="p-3.5 text-right">Congé</th><th className="p-3.5 text-right">Maladie</th><th className="p-3.5 text-right">Mise à pied</th><th className="p-3.5 text-center print:hidden" style={{ background: "#eaf7f0", color: "#0a6a45" }}>Jours en plus</th><th className="p-3.5 text-right" style={{ background: "#eaf7f0", color: "#0a6a45" }}>Prévision</th>
                  </tr></thead>
                  <tbody>
                    {rows.map((r: any) => (
                      <tr key={r.id} className="border-b border-[#eef4f0] last:border-0">
                        <td className="p-3.5 font-mono font-bold text-[#1f6f54]">{people.get(String(r.id))?.zk || "—"}</td><td className="p-3.5 font-bold text-[#12332a]">{r.name}</td><td className="p-3.5 text-[#4d665d]">{r.department}</td>
                        <td className="p-3.5 text-right font-bold text-emerald-700" style={{ whiteSpace: "nowrap" }}>{r.manual > 0 && <span title={`${r.manual} jour${r.manual > 1 ? "s" : ""} saisi${r.manual > 1 ? "s" : ""} à la main dans le calendrier`} style={{ marginRight: 8, fontSize: 11, fontWeight: 800, color: "#7a5200", background: "#fff3dc", borderRadius: 999, padding: "2px 8px" }}>{r.manual} j corrigé{r.manual > 1 ? "s" : ""}</span>}{r.present}</td>
                        <td className={`p-3.5 text-right font-bold ${r.absent ? "text-rose-700" : "text-[#9fb3aa]"}`}>{r.absent}</td>
                        <td className="p-3.5 text-right text-[#4d665d]">{r.justified}</td>
                        <td className="p-3.5 text-right text-[#4d665d]">{r.late}</td>
                        <td className={`p-3.5 text-right font-bold ${r.lateMinutes ? "text-amber-700" : "text-[#9fb3aa]"}`}>{hm(r.lateMinutes)}</td>
                        <td className="p-3.5 text-right text-violet-700">{r.leave}</td><td className="p-3.5 text-right text-sky-700">{r.sick}</td><td className={`p-3.5 text-right font-bold ${r.suspended ? "text-slate-800" : "text-[#9fb3aa]"}`}>{r.suspended || 0}</td>
                        <td className="p-2 text-center print:hidden" style={{ background: "#f4fbf7" }}>
                          {fc[r.id] ? <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontWeight: 800, color: "#0a6a45" }}>+<input inputMode="decimal" aria-label={`Jours en plus pour ${r.name}`} disabled={saving === r.id} value={plus[r.id] ?? (fc[r.id].extraDays ? String(fc[r.id].extraDays).replace(".", ",") : "")} placeholder="0" onChange={(e) => setPlus({ ...plus, [r.id]: e.target.value })} onBlur={() => savePlus(r.id)} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur() }} style={{ width: 62, height: 36, borderRadius: 10, border: `1.5px solid ${fc[r.id].extraDays ? "#12a86a" : "#b9cfc4"}`, background: "#fff", textAlign: "center", fontWeight: 800, fontSize: 14, color: "#12332a", outline: "none" }} /></span> : <span className="text-[#9fb3aa]">…</span>}
                        </td>
                        <td className="p-3.5 text-right" style={{ background: "#f4fbf7", whiteSpace: "nowrap" }}>{fc[r.id] ? <><b style={{ fontSize: 16, color: "#0a6a45" }}>{String(fc[r.id].paidDays).replace(".", ",")}</b> <span style={{ fontSize: 12, color: "#6b8279" }}>j payés</span></> : "…"}</td>
                      </tr>
                    ))}
                    {rows.length === 0 && <tr><td colSpan={13} className="p-10 text-center text-[#6b8279]">Aucun employé.</td></tr>}
                  </tbody>
                  {rows.length > 0 && <tfoot><tr className="border-t-2 border-[#b9cfc4] bg-[#f4f8f5] font-bold text-[#12332a]">
                    <td className="p-3.5" colSpan={3}>Total · {rows.length} employé{rows.length > 1 ? "s" : ""}</td><td className="p-3.5 text-right">{sum("present")}</td><td className="p-3.5 text-right">{sum("absent")}</td><td className="p-3.5 text-right">{sum("justified")}</td><td className="p-3.5 text-right">{sum("late")}</td><td className="p-3.5 text-right">{hm(sum("lateMinutes"))}</td><td className="p-3.5 text-right">{sum("leave")}</td><td className="p-3.5 text-right">{sum("sick")}</td><td className="p-3.5 text-right">{sum("suspended")}</td><td className="p-3.5 text-center print:hidden">{(() => { const n = rows.reduce((a: number, r: any) => a + Number(fc[r.id]?.extraDays || 0), 0); return n ? `+ ${String(n).replace(".", ",")}` : "" })()}</td><td className="p-3.5 text-right">{String(rows.reduce((a: number, r: any) => a + Number(fc[r.id]?.paidDays || 0), 0)).replace(".", ",")}</td>
                  </tr></tfoot>}
                </table>
              </div>
            </>
          )}
        </div>
      </main>
    </div>
  )
}
