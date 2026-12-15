"use client"

/**
 * CONGÉS & ACCÈS — manager side of the employee space.
 * Tab 1: leave requests (approve / refuse / cancel an approved one).
 * Tab 2: employee access (identifiant, temporary password, Face ID, leave days).
 */
import { askConfirm, askText } from "@/components/nice-dialogs"
import { FaceCamera } from "@/components/face-camera"
import { NiceSelect } from "@/components/ui/nice-select"
import { useCallback, useEffect, useMemo, useState } from "react"
import { Sidebar } from "@/components/sidebar"
import {
  Palmtree, KeyRound, ScanFace, Check, X, Search, Loader2, Copy, ShieldAlert, RefreshCw, Trash2, Smartphone, Clock3, FileText,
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
const btn = "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl px-4 py-2.5 text-sm font-bold transition active:scale-[.98] disabled:opacity-50"

export default function CongesPage() {
  const [data, setData] = useState<any>(null), [denied, setDenied] = useState(false)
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
  const [decide, setDecide] = useState<any>(null), [note, setNote] = useState(""), [paid, setPaid] = useState(true)
  const [busy, setBusy] = useState(false), [error, setError] = useState("")
  const [secret, setSecret] = useState<any>(null), [copied, setCopied] = useState(false)
  const [defDays, setDefDays] = useState("")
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
    if (r.ok) { setData(r); setDefDays(r.defaultDays == null ? "" : String(r.defaultDays)); setDenied(false) }
  }, [])
  useEffect(() => { load() }, [load])

  const leaves = useMemo(() => (data?.leaves || []).filter((l: any) =>
    (filter === "Toutes" || l.status === filter) && l.name.toLowerCase().includes(q.toLowerCase())), [data, filter, q])
  const employees = useMemo(() => (data?.employees || []).filter((e: any) =>
    `${e.name} ${e.department} ${e.login || ""}`.toLowerCase().includes(q.toLowerCase())), [data, q])
  const pending = (data?.leaves || []).filter((l: any) => l.status === "En attente").length

  const submitDecision = async () => {
    setBusy(true); setError("")
    const r = decide.action === "revoke"
      ? await call(`leaves/${decide.leave.id}/revoke`, { note })
      : await call(`leaves/${decide.leave.id}/decide`, { decision: decide.action, note, paid })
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
  const setDays = async (e: any) => {
    const v = await askText(`Jours de congé annuel par an pour ${e.name}\n(laisser vide pour utiliser la valeur par défaut)`, { initial: e.ownDays == null ? "" : String(e.ownDays), placeholder: "Par exemple 21 ou 21,5" })
    if (v === null) return
    // « 21,5 » is accepted; anything that is not a number is refused instead of silently resetting the employee.
    const days = v.trim() === "" ? null : Number(v.trim().replace(",", "."))
    if (days !== null && (!Number.isFinite(days) || days < 0 || days > 365)) { alert("Nombre de jours invalide. Écrivez un nombre, par exemple 21 ou 21,5."); return }
    act("entitlement", { userId: e.id, days })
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
                      <p className="mt-3 text-sm text-[#12332a]"><b>{l.type}</b> · {l.days} jour{l.days > 1 ? "s" : ""}{l.status === "Approuvé" && l.paid === false ? " · non payé" : ""}</p>
                      <p className="text-sm text-[#4d665d]">{l.start === l.end ? fr(l.start) : `Du ${fr(l.start)} au ${fr(l.end)}`}</p>
                      {l.reason && <p className="mt-2 rounded-xl bg-[#f4f8f5] p-2.5 text-sm text-[#4d665d]">« {l.reason} »</p>}
                      {l.hasCertificate
                        ? <button onClick={() => openCert(l.id)} className="mt-2 inline-flex items-center gap-1.5 rounded-xl border border-[#b9cfc4] px-3 py-1.5 text-sm font-bold text-[#1f6f54]"><FileText className="h-4 w-4" />Voir le certificat médical</button>
                        : l.type === "Congé maladie" && <p className="mt-2 text-sm font-semibold text-rose-600">Aucun certificat joint</p>}
                      {l.note && <p className="mt-2 text-sm text-[#4d665d]"><b>Réponse :</b> {l.note}</p>}
                      {l.decidedBy && <p className="mt-2 text-xs text-[#8aa398]">Traité par {l.decidedBy}</p>}
                      {l.status === "En attente" && (
                        <div className="mt-4 flex gap-2">
                          <button onClick={() => { setDecide({ leave: l, action: "approve" }); setPaid(l.type !== "Congé sans solde"); setNote(""); setError("") }} className={`${btn} flex-1 bg-[#1f6f54] text-white`}><Check className="h-4 w-4" />Approuver</button>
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
                        <div><p className="font-bold text-[#12332a]">{a.username}{a.blocked && <span className="ml-2 text-xs text-rose-600">bloqué</span>}</p><p className="text-xs text-[#4d665d]">{a.role === "admin" ? "Administrateur · accès total" : a.departments.length ? `Responsable · ${a.departments.length} équipe(s)` : "Responsable · toutes les équipes"}</p></div>
                      </div>
                      {a.role !== "admin" && <div className="flex flex-wrap gap-2">{accounts.departments.map((d: string) => (
                        <button key={d} onClick={() => toggleTeam(a, d)} className={`rounded-full border px-3 py-1.5 text-sm font-semibold transition ${a.departments.includes(d) ? "border-[#1f6f54] bg-[#1f6f54] text-white" : "border-[#b9cfc4] bg-white text-[#4d665d]"}`}>{d}</button>
                      ))}</div>}
                    </div>
                  ))}
                </div>
              ) : (
                <>
                  {notice && <p className="mb-3 flex items-center gap-2 rounded-2xl bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-700" role="status"><Check className="h-4 w-4" />{notice}</p>}
                  <div className="mb-3 flex flex-wrap items-center gap-2 rounded-2xl border border-[#b9cfc4] bg-white p-4 text-sm">
                    <span className="font-semibold text-[#12332a]">Jours de congé annuel par défaut :</span>
                    <input value={defDays} onChange={(e) => setDefDays(e.target.value.replace(/[^0-9]/g, ""))} placeholder="non défini" inputMode="numeric" className="h-10 w-28 rounded-xl border border-[#b9cfc4] bg-[#f4f8f5] px-3 outline-none" />
                    <button disabled={defDays === "" || data.admin.role !== "admin"} onClick={() => act("settings", { defaultDays: Number(defDays) })} className={`${btn} bg-[#1f6f54] text-white`}>Enregistrer</button>
                    <span className="text-xs text-[#6b8279]">S'applique aux employés sans valeur personnelle.</span>
                  </div>
                  <div className="overflow-x-auto rounded-2xl border border-[#b9cfc4] bg-white shadow-sm">
                    <table className="w-full min-w-[980px] text-sm">
                      <thead><tr className="border-b border-[#dbe7e0] text-left text-[11px] uppercase tracking-wider text-[#6b8279]">
                        <th className="p-4">Employé</th><th className="p-4">Identifiant</th><th className="p-4">Face ID</th><th className="p-4">Congé annuel</th><th className="p-4">Dernière connexion</th><th className="p-4 text-right">Actions</th>
                      </tr></thead>
                      <tbody>
                        {employees.map((e: any) => (
                          <tr key={e.id} className="border-b border-[#eef4f0] last:border-0">
                            <td className="p-4"><p className="font-bold text-[#12332a]">{e.name}</p><p className="text-xs text-[#4d665d]">{e.department}{e.blocked && " · bloqué"}</p></td>
                            <td className="p-4">{e.login ? <><span className="font-mono text-[#12332a]">{e.login}</span><p className="text-xs text-[#6b8279]">{e.locked ? "Verrouillé 15 min" : e.mustChange ? "Mot de passe provisoire" : "Actif"}</p></> : <span className="text-[#8aa398]">Pas d'accès</span>}</td>
                            <td className="p-4">{e.hasFace ? <span className="inline-flex items-center gap-1.5 rounded-full bg-violet-50 px-2.5 py-1 text-xs font-bold text-violet-700"><ScanFace className="h-3.5 w-3.5" />Activé</span> : <span className="text-[#8aa398]">—</span>}</td>
                            <td className="p-4"><button onClick={() => setDays(e)} className="text-left hover:underline" title="Modifier">{e.entitlement == null ? <span className="text-[#8aa398]">non défini</span> : <><b className="text-[#12332a]">{e.remaining}</b> restants / {e.entitlement}</>}{e.pending > 0 && <p className="text-xs text-[#8a6a14]">{e.pending} en attente</p>}</button></td>
                            <td className="p-4 text-[#4d665d]">{e.lastLogin ? new Date(e.lastLogin).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" }) : "—"}</td>
                            <td className="p-4">
                              <div className="flex justify-end gap-2">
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
            <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="Message pour l'employé (facultatif)" className="mt-4 min-h-24 w-full rounded-xl border border-[#b9cfc4] bg-[#f4f8f5] p-3 text-sm outline-none" />
            {error && <p className="mt-2 rounded-xl bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">{error}</p>}
            <div className="mt-4 flex gap-2">
              <button onClick={() => setDecide(null)} className={`${btn} flex-1 border border-[#b9cfc4] bg-white text-[#12332a]`}>Fermer</button>
              <button onClick={submitDecision} disabled={busy} className={`${btn} flex-1 text-white ${decide.action === "approve" ? "bg-[#1f6f54]" : "bg-rose-600"}`}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}Confirmer</button>
            </div>
          </div>
        </div>
      )}

      {scan && <FaceCamera label={`Face ID · ${scan.name}`} title="Scanner le visage de l'employé" hint="Tournez la caméra vers l'employé : son visage dans le cercle, puis qu'il fasse un cercle avec la tête." busy={scanBusy} error={scanError} done={scanDone} onShot={enrollFace} onClose={() => setScan(null)} probe={probeFace} />}

      {secret && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-[#0c241d]/50 p-4 backdrop-blur-sm" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl">
            <h2 className="text-xl font-bold text-[#12332a]">Accès de {secret.name}</h2>
            <p className="mt-1 text-sm text-[#4d665d]">Notez ces informations maintenant : le mot de passe provisoire ne sera plus affiché. L'employé devra le remplacer à sa première connexion.</p>
            <div className="mt-4 space-y-2 rounded-2xl bg-[#f4f8f5] p-4 font-mono text-sm">
              <p><span className="text-[#6b8279]">Adresse : </span>{typeof window !== "undefined" ? window.location.origin : ""}/espace</p>
              <p><span className="text-[#6b8279]">Identifiant : </span><b>{secret.login}</b></p>
              <p><span className="text-[#6b8279]">Mot de passe : </span><b>{secret.password}</b></p>
            </div>
            <div className="mt-4 flex gap-2">
              <button onClick={() => { navigator.clipboard?.writeText(`Espace employé : ${window.location.origin}/espace\nIdentifiant : ${secret.login}\nMot de passe provisoire : ${secret.password}`); setCopied(true) }} className={`${btn} flex-1 border border-[#b9cfc4] bg-white text-[#12332a]`}><Copy className="h-4 w-4" />{copied ? "Copié" : "Copier"}</button>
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
