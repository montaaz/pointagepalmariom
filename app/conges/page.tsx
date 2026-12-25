"use client"

/**
 * CONGÉS & ACCÈS — manager side of the employee space.
 * Tab 1: leave requests (approve / refuse / cancel an approved one).
 * Tab 2: employee access (identifiant, temporary password, Face ID, leave days).
 */
import { matchPerson, usePeopleIndex } from "@/lib/people-search"
import { askConfirm } from "@/components/nice-dialogs"
import { FaceCamera } from "@/components/face-camera"
import { NiceSelect } from "@/components/ui/nice-select"
import { useCallback, useEffect, useMemo, useState } from "react"
import { Sidebar } from "@/components/sidebar"
import {
  Palmtree, KeyRound, ScanFace, Check, X, Search, Loader2, Copy, ShieldAlert, RefreshCw, Trash2, Smartphone, Clock3, FileText,
  Pencil, Eye, EyeOff,
} from "lucide-react"

const call = async (path: string, body?: any) => {
  const res = await fetch(`/api/admin/espace/${path}`, body === undefined ? { cache: "no-store" } : {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  })
  const data = await res.json().catch(() => ({ ok: false, message: "Erreur du serveur." }))
  return { status: res.status, ...data }
}
const fr = (s: string) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" }) }
const CHIP: Record<string, string> = {
  "En attente": "bg-[#fbf6e6] text-[#8a6a14] border-[#ead9a0]",
  "Approuvé": "bg-emerald-50 text-emerald-700 border-emerald-200",
  "Refusé": "bg-rose-50 text-rose-700 border-rose-200",
  "Annulé": "bg-slate-50 text-slate-500 border-slate-200",
}
const nf = (n: number) => Number(n).toLocaleString("fr-FR", { maximumFractionDigits: 2 })
/** Every date of a period, « YYYY-MM-DD », at most 92 days. */
const periodDays = (a: string, b: string) => {
  const out: string[] = [], [y, m, d] = a.split("-").map(Number)
  for (let i = 0; i < 92; i++) { const t = new Date(y, m - 1, d + i), s = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`; if (s > b) break; out.push(s) }
  return out
}
const dayChip = (s: string) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" }) }
const btn = "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl px-4 py-2.5 text-sm font-bold transition active:scale-[.98] disabled:opacity-50"

export default function CongesPage() {
  const [data, setData] = useState<any>(null), [denied, setDenied] = useState(false)
  const people = usePeopleIndex()
  const [tab, setTab] = useState<"leaves" | "access" | "accounts">("leaves")
  const [accounts, setAccounts] = useState<any>(null)
  const loadAccounts = useCallback(async () => { const r = await call("accounts"); if (r.ok) setAccounts(r) }, [])
  useEffect(() => { if (tab === "accounts") loadAccounts() }, [tab, loadAccounts])
  const toggleTeam = async (a: any, d: string) => {
    const next = a.departments.includes(d) ? a.departments.filter((x: string) => x !== d) : [...a.departments, d]
    const r = await call("accounts/scope", { id: a.id, departments: next })
    if (!r.ok) alert(r.message); loadAccounts()
  }
  const openCert = async (id: number) => {
    const r = await call(`leaves/${id}/certificate`)
    if (!r.ok) { alert(r.message); return }
    const blob = await (await fetch(r.file)).blob()
    window.open(URL.createObjectURL(blob), "_blank")
  }
  const [filter, setFilter] = useState("En attente"), [q, setQ] = useState("")
  const [decide, setDecide] = useState<any>(null), [note, setNote] = useState(""), [paid, setPaid] = useState(true), [dates, setDates] = useState<string[]>([])
  const [busy, setBusy] = useState(false), [error, setError] = useState("")
  const [secret, setSecret] = useState<any>(null), [copied, setCopied] = useState(false)
  // « Accès » window of one employee: where to connect, the identifier and a password the admin can write.
  const [acc, setAcc] = useState<any>(null), [accLogin, setAccLogin] = useState(""), [accPass, setAccPass] = useState(""), [accShow, setAccShow] = useState(false), [accErr, setAccErr] = useState("")
  const openAcc = (e: any) => { setAcc(e); setAccLogin(e.login || ""); setAccPass(""); setAccShow(false); setAccErr("") }
  const [defDays, setDefDays] = useState(""), [perMonth, setPerMonth] = useState("")
  const [picked, setPicked] = useState<number[]>([])
  const [soldeFor, setSoldeFor] = useState<any[] | null>(null), [soldeVal, setSoldeVal] = useState(""), [soldeErr, setSoldeErr] = useState("")
  const openSolde = (list: any[]) => {
    setSoldeErr("")
    setSoldeVal(list.length === 1 && list[0].remaining != null ? String(list[0].remaining).replace(".", ",") : "")
    setSoldeFor(list)
  }
  const saveSolde = async (clear = false) => {
    if (!soldeFor) return
    const v = soldeVal.trim().replace(",", ".")
    if (!clear && (v === "" || !Number.isFinite(Number(v)))) { setSoldeErr("Écrivez un nombre de jours, par exemple 12 ou 12,5."); return }
    setBusy(true); setSoldeErr("")
    const r = await call("solde", { userIds: soldeFor.map((e) => e.id), days: clear ? null : Number(v) })
    setBusy(false)
    if (!r.ok) { setSoldeErr(r.message || "Erreur."); return }
    setNotice(clear ? `Solde congé retiré (${r.count} employé${r.count > 1 ? "s" : ""}).` : `Solde congé de ${nf(Number(v))} j enregistré pour ${r.count} employé${r.count > 1 ? "s" : ""}.`)
    setSoldeFor(null); setPicked([]); load()
  }
  const [scan, setScan] = useState<{ id: number; name: string } | null>(null), [scanBusy, setScanBusy] = useState(false), [scanError, setScanError] = useState("")
  const [notice, setNotice] = useState("")
  const [scanDone, setScanDone] = useState(false)
  const enrollFace = async (image: string, images?: string[]) => {
    if (!scan) return
    setScanBusy(true); setScanError("")
    const r = await call("face/enroll", { userId: scan.id, image, images })
    setScanBusy(false)
    if (!r.ok) { setScanError(r.message || "Erreur."); return }
    setScanDone(true)
    setTimeout(() => { setScanDone(false); setNotice(`Face ID enregistré pour ${scan.name}.`); setScan(null); setSecret(null); load() }, 1500)
  }
  const probeFace = async (image: string) => { const r = await call("face/probe", { image }); return r.ok ? r : null }

  const load = useCallback(async () => {
    const r = await call("overview")
    if (r.status === 401) { setDenied(true); return }
    if (r.ok) { setData(r); setDefDays(r.defaultDays == null ? "" : String(r.defaultDays)); setPerMonth(r.perMonth == null ? "" : String(r.perMonth).replace(".", ",")); setDenied(false) }
  }, [])
  useEffect(() => { load() }, [load])

  const leaves = useMemo(() => (data?.leaves || []).filter((l: any) =>
    (filter === "Toutes" || l.status === filter) && matchPerson(q, people, l.userId, l.name, l.department)), [data, filter, q, people])
  const employees = useMemo(() => (data?.employees || []).filter((e: any) =>
    matchPerson(q, people, e.id, e.name, e.department, e.login)), [data, q, people])
  const pending = (data?.leaves || []).filter((l: any) => l.status === "En attente").length

  const submitDecision = async () => {
    setBusy(true); setError("")
    const r = decide.action === "revoke"
      ? await call(`leaves/${decide.leave.id}/revoke`, { note })
      : await call(`leaves/${decide.leave.id}/decide`, { decision: decide.action, note, paid, ...(decide.action === "approve" ? { dates } : {}) })
    setBusy(false)
    if (r.ok) { setDecide(null); setNote(""); load() } else setError(r.message || "Erreur.")
  }
  const act = async (path: string, body: any, ask?: string) => {
    if (ask && !await askConfirm(ask)) return
    const r = await call(path, body)
    if (!r.ok) { alert(r.message || "Erreur."); return }
    if (r.password) { setCopied(false); setSecret(r) }
    load()
  }
  const saveAcc = async () => {
    if (!acc) return
    const login = accLogin.trim().toLowerCase()
    if (acc.login && login === acc.login && !accPass) { setAcc(null); return }
    setBusy(true); setAccErr("")
    const r = await call("access/update", { userId: acc.id, login, password: accPass })
    setBusy(false)
    if (!r.ok) { setAccErr(r.message || "Erreur."); return }
    setAcc(null); load()
    if (r.password) { setCopied(false); setSecret(r) } else setNotice(`Identifiant de ${acc.name} : ${r.login}`)
  }
  return (
    <div className="flex h-screen overflow-hidden flex-col bg-[#f4f8f5] lg:flex-row">
      <Sidebar />
      <main className="flex-1 overflow-y-auto pt-24 lg:pt-0 h-full">
        <div className="mx-auto max-w-[1400px] p-4 sm:p-6 lg:p-8">
          <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-[11px] font-black uppercase tracking-[.25em] text-[#a67c2e]">Espace employé</p>
              <h1 className="text-2xl sm:text-3xl font-bold text-[#12332a]">Congés & Accès</h1>
              <p className="mt-1 text-sm text-[#4d665d]">Les employés ouvrent leur espace à l'adresse <b className="text-[#1f6f54]">/espace</b> de cette application.</p>
            </div>
            <button onClick={load} className={`${btn} border border-[#b9cfc4] bg-white text-[#12332a]`}><RefreshCw className="h-4 w-4" />Actualiser</button>
          </div>

          {denied ? (
            <div className="mx-auto max-w-lg rounded-3xl border border-[#b9cfc4] bg-white p-8 text-center shadow-md">
              <ShieldAlert className="mx-auto mb-3 h-10 w-10 text-[#a67c2e]" />
              <h2 className="text-xl font-bold text-[#12332a]">Reconnexion nécessaire</h2>
              <p className="mt-2 text-sm text-[#4d665d]">Cette page est protégée. Déconnectez-vous puis reconnectez-vous avec votre compte administrateur ou gérant pour l'ouvrir.</p>
            </div>
          ) : !data ? (
            <div className="flex justify-center p-20"><Loader2 className="h-8 w-8 animate-spin text-[#1f6f54]" /></div>
          ) : (
            <>
              <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
                {[
                  { Icon: Clock3, v: pending, l: "Demandes en attente", c: "bg-[#fbf6e6] text-[#8a6a14]" },
                  { Icon: Palmtree, v: data.leaves.filter((l: any) => l.status === "Approuvé").length, l: "Congés approuvés", c: "bg-emerald-50 text-emerald-700" },
                  { Icon: Smartphone, v: `${data.employees.filter((e: any) => e.login).length} / ${data.employees.length}`, l: "Employés avec accès", c: "bg-[#e9f1ec] text-[#1f6f54]" },
                  { Icon: ScanFace, v: data.employees.filter((e: any) => e.hasFace).length, l: "Face ID activés", c: "bg-violet-50 text-violet-700" },
                ].map(({ Icon, v, l, c }, i) => (
                  <div key={i} className="rounded-2xl border border-[#b9cfc4] bg-white p-4 shadow-sm">
                    <span className={`mb-3 flex h-10 w-10 items-center justify-center rounded-xl ${c}`}><Icon className="h-5 w-5" /></span>
                    <p className="text-2xl font-bold text-[#12332a]">{v}</p><p className="text-xs text-[#4d665d]">{l}</p>
                  </div>
                ))}
              </div>

              <div className="mb-4 flex flex-wrap items-center gap-3">
                <div className="inline-flex rounded-2xl border border-[#b9cfc4] bg-white p-1">
                  {([["leaves", "Demandes de congé"], ["access", "Accès employés"], ...(data.admin.role === "admin" ? [["accounts", "Comptes & équipes"]] : [])] as [typeof tab, string][]).map(([id, label]) => (
                    <button key={id} onClick={() => setTab(id)} className={`rounded-xl px-4 py-2 text-sm font-bold ${tab === id ? "bg-[#1f6f54] text-white" : "text-[#4d665d]"}`}>
                      {label}{id === "leaves" && pending > 0 && <span className="ml-2 rounded-full bg-[#c9a227] px-2 py-0.5 text-[11px] text-white">{pending}</span>}
                    </button>
                  ))}
                </div>
                <div className="relative min-w-52 flex-1">
                  <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#1f6f54]/60" />
                  <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Rechercher un employé…" className="h-11 w-full rounded-xl border border-[#b9cfc4] bg-white pl-10 pr-3 text-sm outline-none focus:ring-2 focus:ring-[#1f6f54]/20" />
                </div>
                {tab === "leaves" && (
                  <NiceSelect value={filter} onChange={(e) => setFilter(e.target.value)} className="h-11 rounded-xl border border-[#b9cfc4] bg-white px-3 text-sm font-semibold text-[#12332a]">
                    {["En attente", "Approuvé", "Refusé", "Annulé", "Toutes"].map((s) => <option key={s}>{s}</option>)}
                  </NiceSelect>
                )}
              </div>

              {tab === "leaves" ? (
                <div className="grid gap-3 xl:grid-cols-2">
                  {leaves.length === 0 && <p className="rounded-2xl border border-dashed border-[#b9cfc4] bg-white p-10 text-center text-sm text-[#4d665d] xl:col-span-2">Aucune demande {filter !== "Toutes" ? `« ${filter.toLowerCase()} »` : ""}.</p>}
                  {leaves.map((l: any) => (
                    <div key={l.id} className="rounded-2xl border border-[#b9cfc4] bg-white p-5 shadow-sm">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0"><p className="truncate font-bold text-[#12332a]">{l.name}</p><p className="text-xs text-[#4d665d]">{l.department}</p></div>
                        <span className={`shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-bold ${CHIP[l.status]}`}>{l.status}</span>
                      </div>
                      <p className="mt-3 text-sm text-[#12332a]"><b>{l.type}</b> · {l.days} jour{l.days > 1 ? "s" : ""}{l.status === "Approuvé" && l.paid === false ? " · non payé" : ""}{l.dates?.length > 0 && l.dates.length < periodDays(l.start, l.end).length ? <span className="text-[#4d665d]"> · {l.dates.map(dayChip).join(", ")}</span> : null}</p>
                      <p className="text-sm text-[#4d665d]">{l.start === l.end ? fr(l.start) : `Du ${fr(l.start)} au ${fr(l.end)}`}</p>
                      {l.reason && <p className="mt-2 rounded-xl bg-[#f4f8f5] p-2.5 text-sm text-[#4d665d]">« {l.reason} »</p>}
                      {l.hasCertificate
                        ? <button onClick={() => openCert(l.id)} className="mt-2 inline-flex items-center gap-1.5 rounded-xl border border-[#b9cfc4] px-3 py-1.5 text-sm font-bold text-[#1f6f54]"><FileText className="h-4 w-4" />Voir le certificat médical</button>
                        : l.type === "Congé maladie" && <p className="mt-2 text-sm font-semibold text-rose-600">Aucun certificat joint</p>}
                      {l.note && <p className="mt-2 text-sm text-[#4d665d]"><b>Réponse :</b> {l.note}</p>}
                      {l.decidedBy && <p className="mt-2 text-xs text-[#8aa398]">Traité par {l.decidedBy}</p>}
                      {l.status === "En attente" && (
                        <div className="mt-4 flex gap-2">
                          <button onClick={() => { setDecide({ leave: l, action: "approve" }); setDates(l.dates?.length ? l.dates : periodDays(l.start, l.end)); setPaid(l.type !== "Congé sans solde"); setNote(""); setError("") }} className={`${btn} flex-1 bg-[#1f6f54] text-white`}><Check className="h-4 w-4" />Approuver</button>
                          <button onClick={() => { setDecide({ leave: l, action: "refuse" }); setNote(""); setError("") }} className={`${btn} flex-1 border border-rose-200 bg-white text-rose-600`}><X className="h-4 w-4" />Refuser</button>
                        </div>
                      )}
                      {l.status === "Approuvé" && <button onClick={() => { setDecide({ leave: l, action: "revoke" }); setNote(""); setError("") }} className="mt-3 text-sm font-semibold text-rose-600">Annuler ce congé</button>}
                    </div>
                  ))}
                </div>
              ) : tab === "accounts" ? (
                <div className="space-y-3">
                  <p className="rounded-2xl border border-[#b9cfc4] bg-white p-4 text-sm text-[#4d665d]">Choisissez les équipes que chaque compte peut voir et gérer (congés, planning Excel, rapport mensuel). Sans équipe cochée, le compte voit tout le personnel. Un administrateur voit toujours tout. Les comptes se créent dans <b>Gestion Accès</b>.</p>
                  {!accounts ? <div className="flex justify-center p-10"><Loader2 className="h-6 w-6 animate-spin text-[#1f6f54]" /></div> : accounts.accounts.map((a: any) => (
                    <div key={a.id} className="rounded-2xl border border-[#b9cfc4] bg-white p-5 shadow-sm">
                      <div className="mb-3 flex items-center gap-3">
                        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#12332a] font-bold uppercase text-white">{a.username[0]}</span>
                        <div><p className="font-bold text-[#12332a]">{a.username}{a.blocked && <span className="ml-2 text-xs text-rose-600">bloqué</span>}</p><p className="text-xs text-[#4d665d]">{a.role === "admin" && !a.departments.length ? "Administrateur · accès total" : a.departments.length ? `${a.role === "admin" ? "Administrateur" : "Responsable"} · ${a.departments.length} équipe(s)` : "Responsable · aucune équipe"}</p></div>
                      </div>
                      {<div className="flex flex-wrap gap-2">{accounts.departments.map((d: string) => (
                        <button key={d} onClick={() => toggleTeam(a, d)} className={`rounded-full border px-3 py-1.5 text-sm font-semibold transition ${a.departments.includes(d) ? "border-[#1f6f54] bg-[#1f6f54] text-white" : "border-[#b9cfc4] bg-white text-[#4d665d]"}`}>{d}</button>
                      ))}</div>}
                    </div>
                  ))}
                </div>
              ) : (
                <>
                  {notice && <p className="mb-3 flex items-center gap-2 rounded-2xl bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-700" role="status"><Check className="h-4 w-4" />{notice}</p>}
                  <div className="mb-3 flex flex-wrap items-center gap-2 rounded-2xl border border-[#b9cfc4] bg-white p-4 text-sm">
                    <span className="font-semibold text-[#12332a]">Congé acquis par mois clôturé :</span>
                    <input value={perMonth} onChange={(e) => setPerMonth(e.target.value.replace(/[^0-9,.]/g, ""))} placeholder="1,5" inputMode="decimal" className="h-10 w-20 rounded-xl border border-[#b9cfc4] bg-[#f4f8f5] px-3 outline-none" />
                    <span className="text-[#4d665d]">jour(s)</span>
                    <span className="mx-1 hidden h-6 w-px bg-[#dbe7e0] sm:block" />
                    <span className="font-semibold text-[#12332a]">Congé annuel par défaut :</span>
                    <input value={defDays} onChange={(e) => setDefDays(e.target.value.replace(/[^0-9]/g, ""))} placeholder="non défini" inputMode="numeric" className="h-10 w-20 rounded-xl border border-[#b9cfc4] bg-[#f4f8f5] px-3 outline-none" />
                    <button disabled={defDays === "" || data.admin.role !== "admin"} onClick={() => act("settings", { defaultDays: Number(defDays), perMonth })} className={`${btn} bg-[#1f6f54] text-white`}>Enregistrer</button>
                    <span className="w-full text-xs text-[#6b8279]">Chaque mois terminé ajoute ce nombre de jours au solde congé. Le congé annuel par défaut ne sert qu'aux employés sans solde congé.</span>
                  </div>
                  {picked.length > 0 && (
                    <div className="sticky top-2 z-20 mb-3 flex flex-wrap items-center gap-2 rounded-2xl border border-[#1f6f54]/30 bg-[#12332a] p-3 pl-4 text-sm text-white shadow-lg">
                      <span className="font-bold">{picked.length} employé{picked.length > 1 ? "s" : ""} sélectionné{picked.length > 1 ? "s" : ""}</span>
                      <span className="flex-1" />
                      <button onClick={() => openSolde((data.employees as any[]).filter((e) => picked.includes(e.id)))} className={`${btn} bg-[#e6cf7a] text-[#12332a]`}><Palmtree className="h-4 w-4" />Définir le solde congé</button>
                      <button onClick={() => setPicked([])} className={`${btn} border border-white/30 text-white`}><X className="h-4 w-4" />Annuler</button>
                    </div>
                  )}
                  <div className="overflow-x-auto rounded-2xl border border-[#b9cfc4] bg-white shadow-sm">
                    <table className="w-full min-w-[1020px] text-sm">
                      <thead><tr className="border-b border-[#dbe7e0] text-left text-[11px] uppercase tracking-wider text-[#6b8279]">
                        <th className="w-10 py-4 pl-4"><input type="checkbox" aria-label="Tout sélectionner" className="h-4 w-4 accent-[#1f6f54]" checked={employees.length > 0 && employees.every((e: any) => picked.includes(e.id))} onChange={(ev) => setPicked(ev.target.checked ? Array.from(new Set([...picked, ...employees.map((e: any) => e.id)])) : picked.filter((id) => !employees.some((e: any) => e.id === id)))} /></th>
                        <th className="p-4">Employé</th><th className="p-4">Identifiant</th><th className="p-4">Face ID</th><th className="p-4">Solde congé</th><th className="p-4">Dernière connexion</th><th className="p-4 text-right">Actions</th>
                      </tr></thead>
                      <tbody>
                        {employees.map((e: any) => (
                          <tr key={e.id} className={`border-b border-[#eef4f0] last:border-0 ${picked.includes(e.id) ? "bg-[#f1f7f3]" : ""}`}>
                            <td className="py-4 pl-4"><input type="checkbox" aria-label={`Sélectionner ${e.name}`} className="h-4 w-4 accent-[#1f6f54]" checked={picked.includes(e.id)} onChange={() => setPicked((p) => p.includes(e.id) ? p.filter((x) => x !== e.id) : [...p, e.id])} /></td>
                            <td className="p-4"><p className="font-bold text-[#12332a]">{e.name}</p><p className="text-xs text-[#4d665d]">{e.department}{e.blocked && " · bloqué"}</p></td>
                            <td className="p-4"><button type="button" onClick={() => openAcc(e)} title="Voir et modifier l'accès" className="group text-left">{e.login ? <><span className="inline-flex items-center gap-1.5 font-mono text-[#12332a] group-hover:underline">{e.login}<Pencil className="h-3.5 w-3.5 text-[#1f6f54]" /></span><p className="text-xs text-[#6b8279]">{e.locked ? "Verrouillé 15 min" : e.mustChange ? "Mot de passe provisoire" : "Actif"}</p></> : <span className="inline-flex items-center gap-1.5 text-[#8aa398] group-hover:underline">Pas d'accès<Pencil className="h-3.5 w-3.5" /></span>}</button></td>
                            <td className="p-4">{e.hasFace ? <span className="inline-flex items-center gap-1.5 rounded-full bg-violet-50 px-2.5 py-1 text-xs font-bold text-violet-700"><ScanFace className="h-3.5 w-3.5" />Activé</span> : <span className="text-[#8aa398]">—</span>}</td>
                            <td className="p-4"><button onClick={() => openSolde([e])} className="group text-left" title="Modifier le solde congé">
                              {e.solde
                                ? <><span className={`inline-flex items-baseline gap-1 rounded-lg px-2 py-0.5 font-bold ${e.remaining < 0 ? "bg-rose-50 text-rose-700" : "bg-emerald-50 text-emerald-800"} group-hover:ring-1 group-hover:ring-[#1f6f54]/40`}>{nf(e.remaining)}<span className="text-xs font-semibold">j</span></span>
                                    <p className="mt-0.5 text-xs text-[#6b8279]">+{nf(data.perMonth)} j / mois{e.taken > 0 ? ` · ${nf(e.taken)} pris` : ""}</p></>
                                : e.entitlement == null ? <span className="text-[#8aa398] group-hover:underline">non défini</span>
                                  : <span className="group-hover:underline"><b className="text-[#12332a]">{nf(e.remaining)}</b> restants / {nf(e.entitlement)}</span>}
                              {e.pending > 0 && <p className="text-xs text-[#8a6a14]">{nf(e.pending)} en attente</p>}</button></td>
                            <td className="p-4 text-[#4d665d]">{e.lastLogin ? new Date(e.lastLogin).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" }) : "—"}</td>
                            <td className="p-4">
                              <div className="flex justify-end gap-2">
                                <button onClick={() => openAcc(e)} title="Voir l'accès : adresse, identifiant, mot de passe" className={`${btn} border border-[#b9cfc4] bg-white text-[#12332a]`}><Eye className="h-4 w-4" />Accès</button>
                                <button onClick={() => act("access", { userId: e.id }, e.login ? `Donner un nouveau mot de passe provisoire à ${e.name} ? L'ancien ne fonctionnera plus.` : undefined)} className={`${btn} bg-[#1f6f54] text-white`}><KeyRound className="h-4 w-4" />{e.login ? "Nouveau mot de passe" : "Créer l'accès"}</button>
                                {e.login && <button onClick={() => { setScanError(""); setNotice(""); setScan({ id: e.id, name: e.name }) }} title={e.hasFace ? "Refaire le scan du visage" : "Scanner le visage"} className={`${btn} border border-[#ead9a0] bg-[#fbf6e6] text-[#7a5a1c]`}><ScanFace className="h-4 w-4" />{e.hasFace ? "Refaire" : "Face ID"}</button>}
                                {e.hasFace && <button onClick={() => act("face/reset", { userId: e.id }, `Effacer le Face ID de ${e.name} ?`)} title="Effacer le Face ID" className={`${btn} border border-[#b9cfc4] bg-white text-[#12332a]`}><X className="h-4 w-4" /></button>}
                                {e.login && <button onClick={() => act("access/remove", { userId: e.id }, `Supprimer l'accès de ${e.name} à l'espace employé ?`)} title="Supprimer l'accès" className={`${btn} border border-rose-200 bg-white text-rose-600`}><Trash2 className="h-4 w-4" /></button>}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </>
          )}
        </div>
      </main>

      {decide && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-[#0c241d]/50 p-4 backdrop-blur-sm" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl">
            <h2 className="text-xl font-bold text-[#12332a]">{decide.action === "approve" ? "Approuver le congé" : decide.action === "refuse" ? "Refuser la demande" : "Annuler ce congé approuvé"}</h2>
            <p className="mt-1 text-sm text-[#4d665d]">{decide.leave.name} · {decide.leave.type} · {decide.leave.start === decide.leave.end ? fr(decide.leave.start) : `${fr(decide.leave.start)} → ${fr(decide.leave.end)}`}</p>
            {decide.action === "approve" && (
              <div className="mt-4 grid grid-cols-2 gap-2">
                {[[true, "Congé payé", "Compté comme présent"], [false, "Non payé", "Compté comme absence"]].map(([v, t, s]: any) => (
                  <button key={String(v)} onClick={() => setPaid(v)} className={`rounded-2xl border p-3 text-left ${paid === v ? "border-[#1f6f54] bg-[#e9f1ec]" : "border-[#dbe7e0]"}`}><p className="text-sm font-bold text-[#12332a]">{t}</p><p className="text-xs text-[#4d665d]">{s} dans la paie</p></button>
                ))}
              </div>
            )}
            {decide.action === "approve" && (
              <div className="mt-4">
                <p className="text-sm font-bold text-[#12332a]">Jours de congé <span className="font-medium text-[#4d665d]">· {dates.length} jour{dates.length > 1 ? "s" : ""} compté{dates.length > 1 ? "s" : ""}</span></p>
                <p className="mt-0.5 text-xs text-[#4d665d]">Cochez les jours qui comptent. Un jour non coché reste un jour normal du planning (repos ou travail).</p>
                <div className="mt-2 flex max-h-44 flex-wrap gap-2 overflow-y-auto">
                  {periodDays(decide.leave.start, decide.leave.end).map((d) => {
                    const on = dates.includes(d)
                    return (
                      <button key={d} type="button" aria-pressed={on} onClick={() => setDates(on ? dates.filter((x) => x !== d) : [...dates, d].sort())}
                        className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-sm font-bold capitalize transition ${on ? "border-[#1f6f54] bg-[#1f6f54] text-white" : "border-[#cfdfd6] bg-white text-[#6b8279]"}`}>
                        <span className={`grid h-4 w-4 place-items-center rounded border text-[10px] ${on ? "border-white bg-white text-[#1f6f54]" : "border-[#b9cfc4]"}`}>{on ? "✓" : ""}</span>{dayChip(d)}
                      </button>
                    )
                  })}
                </div>
              </div>
            )}
            <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="Message pour l'employé (facultatif)" className="mt-4 min-h-24 w-full rounded-xl border border-[#b9cfc4] bg-[#f4f8f5] p-3 text-sm outline-none" />
            {error && <p className="mt-2 rounded-xl bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">{error}</p>}
            <div className="mt-4 flex gap-2">
              <button onClick={() => setDecide(null)} className={`${btn} flex-1 border border-[#b9cfc4] bg-white text-[#12332a]`}>Fermer</button>
              <button onClick={submitDecision} disabled={busy || (decide.action === "approve" && !dates.length)} className={`${btn} flex-1 text-white ${decide.action === "approve" ? "bg-[#1f6f54]" : "bg-rose-600"}`}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}Confirmer</button>
            </div>
          </div>
        </div>
      )}

      {soldeFor && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-[#0c241d]/50 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" onClick={(ev) => { if (ev.target === ev.currentTarget) setSoldeFor(null) }}>
          <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl">
            <div className="flex items-center gap-3">
              <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-50 text-[#1f6f54]"><Palmtree className="h-5 w-5" /></span>
              <div><h2 className="text-xl font-bold text-[#12332a]">Solde congé</h2>
                <p className="text-sm text-[#4d665d]">{soldeFor.length === 1 ? soldeFor[0].name : `${soldeFor.length} employés sélectionnés`}</p></div>
            </div>
            {soldeFor.length > 1 && <div className="mt-3 flex max-h-24 flex-wrap gap-1.5 overflow-y-auto">{soldeFor.map((e) => <span key={e.id} className="rounded-full bg-[#f4f8f5] px-2.5 py-1 text-xs font-semibold text-[#12332a]">{e.name}</span>)}</div>}
            <label className="mt-5 block text-sm font-semibold text-[#12332a]" htmlFor="solde-input">Solde actuel (jours)</label>
            <div className="mt-1.5 flex items-center gap-2">
              <button type="button" onClick={() => setSoldeVal((v) => nf(Math.max(-365, (Number(v.replace(",", ".")) || 0) - 0.5)))} className={`${btn} h-12 w-12 border border-[#b9cfc4] bg-white px-0 text-lg text-[#12332a]`}>−</button>
              <input id="solde-input" autoFocus value={soldeVal} onChange={(e) => setSoldeVal(e.target.value.replace(/[^0-9,.-]/g, ""))} onKeyDown={(e) => { if (e.key === "Enter") saveSolde() }} inputMode="decimal" placeholder="ex. 12,5" className="h-12 flex-1 rounded-xl border border-[#b9cfc4] bg-[#f4f8f5] px-4 text-center text-xl font-bold text-[#12332a] outline-none focus:border-[#1f6f54]" />
              <button type="button" onClick={() => setSoldeVal((v) => nf(Math.min(365, (Number(v.replace(",", ".")) || 0) + 0.5)))} className={`${btn} h-12 w-12 border border-[#b9cfc4] bg-white px-0 text-lg text-[#12332a]`}>+</button>
            </div>
            <p className="mt-3 rounded-xl bg-[#fbf6e6] px-3 py-2 text-xs text-[#7a5a1c]">À partir d'aujourd'hui, chaque mois terminé ajoute <b>{nf(Number(String(data?.perMonth ?? 1.5)))} jour(s)</b>. Les congés annuels approuvés sont déduits automatiquement.</p>
            {soldeErr && <p className="mt-2 rounded-xl bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">{soldeErr}</p>}
            <div className="mt-4 flex gap-2">
              <button onClick={() => setSoldeFor(null)} className={`${btn} flex-1 border border-[#b9cfc4] bg-white text-[#12332a]`}>Fermer</button>
              <button onClick={() => saveSolde()} disabled={busy} className={`${btn} flex-1 bg-[#1f6f54] text-white`}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}Enregistrer</button>
            </div>
            {soldeFor.some((e) => e.solde) && <button onClick={async () => { if (await askConfirm("Retirer le solde congé ? L'employé revient au congé annuel par défaut.")) saveSolde(true) }} className="mt-3 w-full text-center text-xs font-semibold text-rose-600 hover:underline">Retirer le solde congé</button>}
          </div>
        </div>
      )}

      {scan && <FaceCamera label={`Face ID · ${scan.name}`} title="Scanner le visage de l'employé" hint="Tournez la caméra vers l'employé : son visage dans le cercle, puis qu'il fasse un cercle avec la tête." busy={scanBusy} error={scanError} done={scanDone} onShot={enrollFace} onClose={() => setScan(null)} probe={probeFace} />}

      {acc && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-[#0c241d]/50 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" onMouseDown={(ev) => { if (ev.target === ev.currentTarget) setAcc(null) }}>
          <form onSubmit={(ev) => { ev.preventDefault(); saveAcc() }} className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl">
            <h2 className="text-xl font-bold text-[#12332a]">Accès de {acc.name}</h2>
            <p className="mt-1 text-sm text-[#4d665d]">{acc.login ? "Ce qu'il faut à l'employé pour se connecter à son espace." : "Cet employé n'a pas encore d'accès : écrivez un identifiant et un mot de passe pour le créer."}</p>
            <div className="mt-4 rounded-2xl bg-[#f4f8f5] p-4 text-sm">
              <p className="text-xs font-bold uppercase tracking-wider text-[#6b8279]">Adresse de connexion</p>
              <p className="mt-0.5 break-all font-mono font-bold text-[#12332a]">{typeof window !== "undefined" ? window.location.origin : ""}/espace</p>
              {acc.login && <p className="mt-2 text-xs text-[#4d665d]">{acc.locked ? "Compte verrouillé 15 min (trop d'essais)" : acc.mustChange ? "Mot de passe provisoire, pas encore remplacé par l'employé" : "Accès actif"}{acc.lastLogin ? ` · dernière connexion ${new Date(acc.lastLogin).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}` : " · jamais connecté"}</p>}
            </div>
            <label className="mt-4 block text-sm font-semibold text-[#12332a]">Identifiant
              <input value={accLogin} onChange={(ev) => setAccLogin(ev.target.value.toLowerCase())} autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="off" placeholder="prenom.nom" className="mt-1.5 h-11 w-full rounded-xl border border-[#b9cfc4] bg-white px-3 font-mono text-[15px] outline-none focus:border-[#1f6f54]" />
            </label>
            <label className="mt-3 block text-sm font-semibold text-[#12332a]">{acc.login ? "Nouveau mot de passe (laisser vide pour garder l'actuel)" : "Mot de passe"}
              <span className="relative mt-1.5 block">
                <input type={accShow ? "text" : "password"} value={accPass} onChange={(ev) => setAccPass(ev.target.value)} autoComplete="new-password" placeholder="Au moins 8 caractères, lettres et chiffres" className="h-11 w-full rounded-xl border border-[#b9cfc4] bg-white px-3 pr-11 text-[15px] outline-none focus:border-[#1f6f54]" />
                <button type="button" onClick={() => setAccShow(!accShow)} aria-label={accShow ? "Cacher le mot de passe" : "Afficher le mot de passe"} className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-[#1f6f54]">{accShow ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</button>
              </span>
            </label>
            {acc.login && <p className="mt-2 text-xs text-[#6b8279]">Le mot de passe actuel ne peut pas être affiché : il est enregistré chiffré. Pour le connaître, écrivez-en un nouveau ici.</p>}
            {accErr && <p className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700" role="alert">{accErr}</p>}
            <div className="mt-5 flex gap-2">
              <button type="button" onClick={() => setAcc(null)} className={`${btn} flex-1 border border-[#b9cfc4] bg-white text-[#12332a]`}>Fermer</button>
              <button type="submit" disabled={busy} className={`${btn} flex-1 bg-[#1f6f54] text-white disabled:opacity-50`}>{acc.login ? "Enregistrer" : "Créer l'accès"}</button>
            </div>
          </form>
        </div>
      )}

      {secret && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-[#0c241d]/50 p-4 backdrop-blur-sm" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl">
            <h2 className="text-xl font-bold text-[#12332a]">Accès de {secret.name}</h2>
            <p className="mt-1 text-sm text-[#4d665d]">{secret.chosen ? "Notez ces informations maintenant : le mot de passe ne sera plus affiché." : "Notez ces informations maintenant : le mot de passe provisoire ne sera plus affiché. L'employé devra le remplacer à sa première connexion."}</p>
            <div className="mt-4 space-y-2 rounded-2xl bg-[#f4f8f5] p-4 font-mono text-sm">
              <p><span className="text-[#6b8279]">Adresse : </span>{typeof window !== "undefined" ? window.location.origin : ""}/espace</p>
              <p><span className="text-[#6b8279]">Identifiant : </span><b>{secret.login}</b></p>
              <p><span className="text-[#6b8279]">Mot de passe : </span><b>{secret.password}</b></p>
            </div>
            <div className="mt-4 flex gap-2">
              <button onClick={() => { navigator.clipboard?.writeText(`Espace employé : ${window.location.origin}/espace\nIdentifiant : ${secret.login}\nMot de passe${secret.chosen ? "" : " provisoire"} : ${secret.password}`); setCopied(true) }} className={`${btn} flex-1 border border-[#b9cfc4] bg-white text-[#12332a]`}><Copy className="h-4 w-4" />{copied ? "Copié" : "Copier"}</button>
              <button onClick={() => setSecret(null)} className={`${btn} flex-1 bg-[#1f6f54] text-white`}>J'ai noté</button>
            </div>
            <button onClick={() => { setScanError(""); setScan({ id: secret.userId, name: secret.name }) }} className={`${btn} mt-2 w-full border border-[#ead9a0] bg-gradient-to-r from-[#fbf6e6] to-white text-[#7a5a1c]`}><ScanFace className="h-4 w-4" />Scanner son visage maintenant (Face ID)</button>
            <p className="mt-2 text-center text-xs text-[#6b8279]">L'employé peut aussi le faire lui-même dans son espace, rubrique Profil.</p>
          </div>
        </div>
      )}
    </div>
  )
}
