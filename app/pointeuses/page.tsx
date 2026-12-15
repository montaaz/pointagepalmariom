"use client"

import { useCallback, useEffect, useState } from "react"
import {
  AlertTriangle, CheckCircle2, Fingerprint, Loader2, Pause, Play, Plus, Radar, RefreshCw, RotateCcw, Trash2, UserPlus, Users, Wifi, WifiOff,
} from "lucide-react"
import { Sidebar } from "@/components/sidebar"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { askConfirm, notify } from "@/components/nice-dialogs"
import { getCurrentUser } from "@/lib/mock-data"
import { cn } from "@/lib/utils"

type Device = {
  id: number; name: string; ip: string; port: number; enabled: boolean; serial: string | null; model: string | null
  users_count: number | null; logs_count: number | null; last_sync_at: string | null; last_ok_at: string | null
  last_error: string | null; last_read: number; last_added: number; last_punch_at: string | null; unknown_ids: string | null
}
type Config = { auto: boolean; intervalSeconds: number; historyDays: number }
type Status = { started: boolean; running: boolean; lastRunAt: string | null; lastRecompute: string | null; recomputeError: string | null; pendingDays: string[] }
type DevUser = {
  zktId: number | null; rawId: string; name: string; names: string[]; devices: string[]
  status: "new" | "link" | "exists" | "conflict" | "invalid"; user?: { id: number; username: string }
}
type DevUsers = { devices: { id: number; name: string; ok: boolean; count: number; error?: string }[]; users: DevUser[] }
const STATUS_LABEL: Record<DevUser["status"], string> = {
  new: "Nouveau", link: "À lier", exists: "Déjà enregistré", conflict: "Noms différents", invalid: "Numéro invalide",
}
type Hit = { ip: string; port: number; protocol: string; serial: string | null; name: string | null; users: number | null; logs: number | null; added: boolean; error?: string }

const API = "/api/admin/pointeuses"
async function call(body?: any) {
  const res = await fetch(API, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : { cache: "no-store" })
  const data = await res.json().catch(() => ({ ok: false, message: "Réponse invalide du serveur." }))
  if (!res.ok || !data.ok) throw new Error(data.message || `Erreur ${res.status}`)
  return data
}

const when = (iso?: string | null) => {
  if (!iso) return "—"
  const d = new Date(iso.includes("T") ? iso : iso.replace(" ", "T"))
  if (Number.isNaN(d.getTime())) return iso
  const s = Math.round((Date.now() - d.getTime()) / 1000)
  if (s >= 0 && s < 60) return "à l'instant"
  if (s >= 0 && s < 3600) return `il y a ${Math.round(s / 60)} min`
  return d.toLocaleString("fr-FR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })
}
const INTERVALS = [15, 30, 60, 120, 300, 600]

export default function PointeusesPage() {
  const user = getCurrentUser()
  const isAdmin = user?.role === "admin"
  const [devices, setDevices] = useState<Device[]>([])
  const [config, setConfig] = useState<Config | null>(null)
  const [status, setStatus] = useState<Status | null>(null)
  const [ranges, setRanges] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | null>(null) // action en cours (« scan », « sync », « test-3 »…)
  const [range, setRange] = useState("")
  const [scan, setScan] = useState<{ ranges: string[]; scanned: number; hits: Hit[] } | null>(null)
  const [form, setForm] = useState({ name: "", ip: "", port: "4370" })
  const [devUsers, setDevUsers] = useState<DevUsers | null>(null)
  const [picked, setPicked] = useState<Record<string, boolean>>({})
  const [names, setNames] = useState<Record<string, string>>({})

  const load = useCallback(async () => {
    try {
      const d = await call()
      setDevices(d.devices); setConfig(d.config); setStatus(d.status); setRanges(d.localRanges || [])
    } catch (e: any) { notify(e.message) } finally { setLoading(false) }
  }, [])
  useEffect(() => { if (isAdmin) load(); else setLoading(false) }, [isAdmin, load])
  // L'état se met à jour tout seul pendant que la page est ouverte.
  useEffect(() => {
    if (!isAdmin) return
    const t = setInterval(() => { if (!document.hidden) load() }, 15_000)
    return () => clearInterval(t)
  }, [isAdmin, load])

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key)
    try { await fn() } catch (e: any) { notify(e.message) } finally { setBusy(null) }
  }

  const doScan = () => run("scan", async () => {
    setScan(null)
    const r = await call({ action: "scan", range: range.trim() || undefined })
    setScan(r)
    if (!r.hits.length) notify(`Aucune pointeuse trouvée sur ${r.ranges.join(", ")} (${r.scanned} adresses).`)
  })
  const addDevice = (ip: string, port: number, name?: string) => run(`add-${ip}`, async () => {
    await call({ action: "add", ip, port, name })
    setScan((s) => s && { ...s, hits: s.hits.map((h) => (h.ip === ip ? { ...h, added: true } : h)) })
    await load()
  })
  const addAll = () => run("addall", async () => {
    for (const h of scan?.hits.filter((x) => !x.added && !x.error) || []) {
      await call({ action: "add", ip: h.ip, port: h.port, name: h.name ? `${h.name} (${h.ip})` : undefined })
    }
    setScan((s) => s && { ...s, hits: s.hits.map((h) => (h.error ? h : { ...h, added: true })) })
    await load()
  })
  const addManual = () => run("manual", async () => {
    await call({ action: "add", name: form.name, ip: form.ip.trim(), port: Number(form.port) || 4370 })
    setForm({ name: "", ip: "", port: "4370" })
    await load()
  })
  const syncNow = (id?: number) => run(id ? `sync-${id}` : "sync", async () => {
    const r = await call({ action: "sync", id })
    const added = r.results.reduce((s: number, x: any) => s + x.added, 0)
    const failed = r.results.filter((x: any) => !x.ok)
    notify(failed.length
      ? `${added} nouveau(x) pointage(s). Échec : ${failed.map((f: any) => `${f.name} — ${f.error}`).join(" ; ")}`
      : `${added} nouveau(x) pointage(s) enregistré(s) sur ${r.results.length} pointeuse(s).`)
    await load()
  })
  const test = (d: Device) => run(`test-${d.id}`, async () => {
    const r = await call({ action: "test", id: d.id })
    notify(`${d.name} répond (${r.info.protocol.toUpperCase()}).\nN° de série : ${r.info.serial || "—"}\nModèle : ${r.info.name || "—"}\nEmployés : ${r.info.users ?? "—"} · Pointages en mémoire : ${r.info.logs ?? "—"}`)
    await load()
  })
  const update = (d: Device, patch: any, key = `upd-${d.id}`) => run(key, async () => { await call({ action: "update", id: d.id, ...patch }); await load() })
  const rename = (d: Device, name: string) => { if (name.trim() && name.trim() !== d.name) update(d, { name: name.trim() }) }
  const remove = async (d: Device) => {
    if (!(await askConfirm(`Retirer « ${d.name} » (${d.ip}) ? Les pointages déjà enregistrés sont conservés.`))) return
    run(`del-${d.id}`, async () => { await call({ action: "delete", id: d.id }); await load() })
  }
  const reimport = async (d: Device) => {
    if (!(await askConfirm(`Relire les ${config?.historyDays ?? 31} derniers jours de « ${d.name} » ? Utile après avoir donné un numéro de pointeuse à un employé. Aucun pointage ne sera dupliqué.`))) return
    update(d, { reimport: true }, `re-${d.id}`)
  }
  const readUsers = () => run("users", async () => {
    setDevUsers(null)
    const r: DevUsers = await call({ action: "users" })
    setDevUsers(r)
    const p: Record<string, boolean> = {}, n: Record<string, string> = {}
    for (const u of r.users) { p[u.rawId] = u.status === "new" || u.status === "link"; n[u.rawId] = u.name }
    setPicked(p); setNames(n)
    if ((r as any).departmentsFilled) notify(`${(r as any).departmentsFilled} employé(s) ont reçu le nom de leur pointeuse comme département.`)
    const failed = r.devices.filter((d) => !d.ok)
    if (failed.length) notify(`Lecture impossible : ${failed.map((d) => `${d.name} — ${d.error}`).join(" ; ")}`)
  })
  const importUsers = async () => {
    const chosen = (devUsers?.users || []).filter((u) => picked[u.rawId] && u.zktId && u.status !== "exists" && u.status !== "invalid")
    if (!chosen.length) return notify("Cochez au moins un employé.")
    const nNew = chosen.filter((u) => u.status !== "link").length, nLink = chosen.length - nNew
    if (!(await askConfirm(`Enregistrer ${nNew} nouvel(s) employé(s)${nLink ? ` et donner son numéro de pointeuse à ${nLink} employé(s) existant(s)` : ""} ? Leurs empreintes seront ensuite relues depuis les pointeuses.`))) return
    run("import", async () => {
      const r = await call({
        action: "importUsers",
        users: chosen.map((u) => ({ zktId: u.zktId, name: (names[u.rawId] || u.name).trim(), linkUserId: u.status === "link" ? u.user?.id : null, department: u.devices.length === 1 ? u.devices[0] : null })),
      })
      notify(`${r.created} employé(s) créé(s), ${r.linked} lié(s).${r.skipped.length ? `\nIgnorés : ${r.skipped.map((x: any) => `${x.zktId} (${x.reason})`).join(", ")}` : ""}\nLes pointages sont en cours de relecture.`)
      setDevUsers(null)
      await load()
    })
  }
  const saveCfg = (patch: Partial<Config>) => run("cfg", async () => { const r = await call({ action: "config", ...patch }); setConfig(r.config) })

  if (!isAdmin) {
    return (
      <div className="flex h-screen overflow-hidden flex-col bg-[#f4f8f5] lg:flex-row">
        <Sidebar />
        <main className="flex-1 flex items-center justify-center p-6 pt-24 lg:pt-6">
          <p className="text-[#4d665d] font-medium">Cette page est réservée à l'administrateur.</p>
        </main>
      </div>
    )
  }

  const okCount = devices.filter((d) => d.enabled && d.last_ok_at && !d.last_error).length
  const unknownAll = [...new Set(devices.flatMap((d) => (d.unknown_ids ? d.unknown_ids.split(",") : [])))]

  return (
    <div className="flex h-screen overflow-hidden flex-col bg-[#f4f8f5] lg:flex-row">
      <Sidebar />
      <main className="flex-1 overflow-y-auto pt-20 lg:pt-0 h-full">
        <div className="border-b border-[#b9cfc4]/30 bg-white/95 backdrop-blur-md">
          <div className="px-4 sm:px-8 lg:px-10 py-5 sm:py-6 lg:py-8 flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <div className="min-w-0">
              <p className="pa-eyebrow">Administration</p>
              <h1 className="font-[family-name:var(--font-heading)] text-3xl sm:text-4xl font-bold text-[#12332a] flex items-center gap-3">
                <Fingerprint className="h-8 w-8 text-[#1f6f54] shrink-0" /> Pointeuses
              </h1>
              <p className="mt-1 text-sm sm:text-base text-[#4d665d]">
                Les pointeuses ZKTeco du réseau : chaque empreinte est enregistrée automatiquement, puis les présences et la paie sont recalculées.
              </p>
            </div>
            <Button onClick={() => syncNow()} disabled={!!busy || !devices.some((d) => d.enabled)} className="bg-[#1f6f54] hover:bg-[#185a44] text-white shrink-0">
              {busy === "sync" ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} Synchroniser maintenant
            </Button>
          </div>
        </div>

        <div className="px-4 sm:px-8 lg:px-10 py-6 sm:py-8 space-y-6 max-w-7xl">
          {/* Synchronisation automatique */}
          <Card className="p-5 sm:p-6 border-[#b9cfc4]/50">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex items-start gap-3">
                <div className={cn("mt-0.5 rounded-xl p-2", config?.auto ? "bg-[#1f6f54]/10 text-[#1f6f54]" : "bg-amber-100 text-amber-700")}>
                  {config?.auto ? <Play className="h-5 w-5" /> : <Pause className="h-5 w-5" />}
                </div>
                <div>
                  <p className="font-bold text-[#12332a]">Synchronisation automatique {config?.auto ? "activée" : "en pause"}</p>
                  <p className="text-sm text-[#4d665d]">
                    {devices.length ? `${okCount}/${devices.filter((d) => d.enabled).length} pointeuse(s) active(s) répondent.` : "Aucune pointeuse enregistrée."}
                    {status?.lastRunAt ? ` Dernière lecture : ${when(status.lastRunAt)}.` : ""}
                    {status?.running ? " Lecture en cours…" : ""}
                  </p>
                  {status?.recomputeError && (
                    <p className="text-sm text-amber-700 mt-1">Recalcul des présences en attente ({status.pendingDays.length} jour(s)) : {status.recomputeError}. Nouvel essai à la prochaine lecture.</p>
                  )}
                </div>
              </div>
              {config && (
                <div className="flex flex-wrap items-center gap-3">
                  <label className="text-sm text-[#4d665d] flex items-center gap-2">
                    Toutes les
                    <select className="rounded-lg border border-[#b9cfc4] bg-white px-2 py-1.5 text-sm text-[#12332a]" value={config.intervalSeconds} disabled={busy === "cfg"}
                      onChange={(e) => saveCfg({ intervalSeconds: Number(e.target.value) })}>
                      {[...new Set([...INTERVALS, config.intervalSeconds])].sort((a, b) => a - b).map((s) => (
                        <option key={s} value={s}>{s < 60 ? `${s} s` : `${s / 60} min`}</option>
                      ))}
                    </select>
                  </label>
                  <label className="text-sm text-[#4d665d] flex items-center gap-2" title="Jours d'historique repris à la première lecture d'une pointeuse">
                    Historique
                    <select className="rounded-lg border border-[#b9cfc4] bg-white px-2 py-1.5 text-sm text-[#12332a]" value={config.historyDays} disabled={busy === "cfg"}
                      onChange={(e) => saveCfg({ historyDays: Number(e.target.value) })}>
                      {[...new Set([7, 31, 62, 93, 186, 366, config.historyDays])].sort((a, b) => a - b).map((d) => <option key={d} value={d}>{d} jours</option>)}
                    </select>
                  </label>
                  <Button variant="outline" disabled={busy === "cfg"} onClick={() => saveCfg({ auto: !config.auto })}>
                    {config.auto ? <><Pause className="h-4 w-4" /> Mettre en pause</> : <><Play className="h-4 w-4" /> Activer</>}
                  </Button>
                </div>
              )}
            </div>
          </Card>

          {unknownAll.length > 0 && (
            <Card className="p-4 sm:p-5 border-amber-300 bg-amber-50">
              <p className="flex items-center gap-2 font-bold text-amber-800"><AlertTriangle className="h-4 w-4" /> Empreintes sans employé</p>
              <p className="text-sm text-amber-800 mt-1">
                Les numéros de pointeuse <b>{unknownAll.slice(0, 30).join(", ")}</b>{unknownAll.length > 30 ? "…" : ""} ont pointé mais ne sont liés à aucun employé :
                leurs pointages ne sont pas enregistrés. Dans <b>Employés</b>, renseignez l’« ID pointeuse » de chacun, puis cliquez sur <b>Réimporter</b> ci-dessous.
              </p>
            </Card>
          )}

          {/* Pointeuses enregistrées */}
          <Card className="border-[#b9cfc4]/50 overflow-hidden">
            <div className="px-5 sm:px-6 py-4 border-b border-[#b9cfc4]/40 flex items-center justify-between">
              <p className="font-bold text-[#12332a]">Pointeuses enregistrées ({devices.length})</p>
              {loading && <Loader2 className="h-4 w-4 animate-spin text-[#4d665d]" />}
            </div>
            {!loading && !devices.length ? (
              <p className="px-6 py-8 text-sm text-[#4d665d]">Aucune pointeuse. Lancez une recherche sur le réseau ci-dessous, ou ajoutez-en une par son adresse IP.</p>
            ) : (
              <div className="divide-y divide-[#b9cfc4]/30">
                {devices.map((d) => {
                  const ok = d.enabled && d.last_ok_at && !d.last_error
                  return (
                    <div key={d.id} className={cn("px-5 sm:px-6 py-4 flex flex-col gap-3 xl:flex-row xl:items-center", !d.enabled && "opacity-60")}>
                      <div className="flex items-start gap-3 min-w-0 flex-1">
                        <div className={cn("mt-1 rounded-full p-1.5", ok ? "bg-emerald-100 text-emerald-700" : d.last_error ? "bg-red-100 text-red-700" : "bg-slate-100 text-slate-500")}>
                          {ok ? <Wifi className="h-4 w-4" /> : <WifiOff className="h-4 w-4" />}
                        </div>
                        <div className="min-w-0 flex-1">
                          <input defaultValue={d.name} onBlur={(e) => rename(d, e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur() }}
                            className="w-full max-w-md bg-transparent font-bold text-[#12332a] outline-none focus:border-b focus:border-[#1f6f54]" aria-label="Nom de la pointeuse" />
                          <p className="text-xs text-[#4d665d] mt-0.5">
                            {d.ip}:{d.port}{d.serial ? ` · N° ${d.serial}` : ""}{d.model ? ` · ${d.model}` : ""}
                            {d.users_count != null ? ` · ${d.users_count} employés` : ""}{d.logs_count != null ? ` · ${d.logs_count} pointages en mémoire` : ""}
                          </p>
                          <p className={cn("text-xs mt-1", d.last_error ? "text-red-700" : "text-[#4d665d]")}>
                            {!d.enabled ? "Désactivée" : d.last_error ? `Erreur : ${d.last_error} (${when(d.last_sync_at)})`
                              : d.last_ok_at ? `Lue ${when(d.last_ok_at)} · ${d.last_added} nouveau(x) · dernier pointage ${when(d.last_punch_at)}` : "Pas encore lue"}
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2 xl:justify-end">
                        <Button size="sm" variant="outline" disabled={!!busy} onClick={() => test(d)}>
                          {busy === `test-${d.id}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />} Tester
                        </Button>
                        <Button size="sm" variant="outline" disabled={!!busy || !d.enabled} onClick={() => syncNow(d.id)}>
                          {busy === `sync-${d.id}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />} Lire
                        </Button>
                        <Button size="sm" variant="outline" disabled={!!busy || !d.enabled} onClick={() => reimport(d)} title="Relire l'historique (sans doublon)">
                          <RotateCcw className="h-3.5 w-3.5" /> Réimporter
                        </Button>
                        <Button size="sm" variant="outline" disabled={!!busy} onClick={() => update(d, { enabled: !d.enabled })}>
                          {d.enabled ? <><Pause className="h-3.5 w-3.5" /> Désactiver</> : <><Play className="h-3.5 w-3.5" /> Activer</>}
                        </Button>
                        <Button size="sm" variant="outline" disabled={!!busy} onClick={() => remove(d)} className="text-red-700 hover:text-red-800">
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </Card>

          {/* Employés enregistrés dans les pointeuses */}
          <Card className="p-5 sm:p-6 border-[#b9cfc4]/50 space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="font-bold text-[#12332a] flex items-center gap-2"><Users className="h-4 w-4" /> Employés des pointeuses</p>
                <p className="text-sm text-[#4d665d] mt-1">
                  Lit les employés enregistrés dans toutes les pointeuses actives. Rien n'est enregistré avant votre confirmation, et rien n'est modifié dans les pointeuses.
                </p>
              </div>
              <Button onClick={readUsers} disabled={!!busy || !devices.some((d) => d.enabled)} className="bg-[#1f6f54] hover:bg-[#185a44] text-white shrink-0">
                {busy === "users" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Users className="h-4 w-4" />} Récupérer les employés
              </Button>
            </div>
            {devUsers && (
              <>
                <p className="text-xs text-[#4d665d]">
                  {devUsers.devices.map((d) => `${d.name} : ${d.ok ? `${d.count} employé(s)` : `échec (${d.error})`}`).join(" · ")}
                  {" · "}{devUsers.users.length} numéro(s) différent(s)
                </p>
                {devUsers.users.some((u) => u.status === "conflict") && (
                  <p className="text-sm text-amber-800 bg-amber-50 border border-amber-300 rounded-lg px-3 py-2">
                    Certains numéros portent des noms différents selon la pointeuse (non cochés). Vérifiez qu'il s'agit bien de la même personne avant de les cocher : toutes les empreintes de ce numéro seront attribuées à un seul employé.
                  </p>
                )}
                <div className="rounded-xl border border-[#b9cfc4]/50 overflow-x-auto max-h-[28rem] overflow-y-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-[#f4f8f5] text-[#4d665d] text-xs uppercase sticky top-0">
                      <tr>
                        <th className="px-3 py-2 w-8">
                          <input type="checkbox" aria-label="Tout cocher"
                            checked={devUsers.users.filter((u) => u.status === "new" || u.status === "link").every((u) => picked[u.rawId])}
                            onChange={(e) => setPicked((p) => { const n = { ...p }; for (const u of devUsers.users) if (u.status === "new" || u.status === "link") n[u.rawId] = e.target.checked; return n })} />
                        </th>
                        <th className="px-3 py-2 text-left">ID pointeuse</th>
                        <th className="px-3 py-2 text-left">Nom</th>
                        <th className="px-3 py-2 text-left">Pointeuses</th>
                        <th className="px-3 py-2 text-left">État</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#b9cfc4]/30">
                      {devUsers.users.map((u) => {
                        const locked = u.status === "exists" || u.status === "invalid"
                        return (
                          <tr key={u.rawId} className={cn(locked && "opacity-60")}>
                            <td className="px-3 py-2">
                              <input type="checkbox" disabled={locked} checked={!!picked[u.rawId]} aria-label={`Choisir ${u.name}`}
                                onChange={(e) => setPicked((p) => ({ ...p, [u.rawId]: e.target.checked }))} />
                            </td>
                            <td className="px-3 py-2 font-mono">{u.rawId}</td>
                            <td className="px-3 py-2">
                              {u.status === "new" || u.status === "conflict" ? (
                                <input value={names[u.rawId] ?? u.name} onChange={(e) => setNames((n) => ({ ...n, [u.rawId]: e.target.value }))}
                                  className="w-full min-w-40 rounded border border-[#b9cfc4] bg-white px-2 py-1 outline-none focus:border-[#1f6f54]" />
                              ) : (u.user?.username || u.name)}
                              {u.names.length > 1 && <p className="text-xs text-amber-700 mt-0.5">Noms : {u.names.join(" / ")}</p>}
                            </td>
                            <td className="px-3 py-2 text-[#4d665d]">{u.devices.join(", ")}</td>
                            <td className="px-3 py-2">
                              <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold",
                                u.status === "new" && "bg-emerald-100 text-emerald-800",
                                u.status === "link" && "bg-sky-100 text-sky-800",
                                u.status === "exists" && "bg-slate-100 text-slate-600",
                                (u.status === "conflict" || u.status === "invalid") && "bg-amber-100 text-amber-800")}>
                                {STATUS_LABEL[u.status]}
                              </span>
                              {u.status === "link" && <span className="block text-xs text-[#4d665d] mt-0.5">→ {u.user?.username}</span>}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
                <div className="flex justify-end">
                  <Button onClick={importUsers} disabled={!!busy} className="bg-[#1f6f54] hover:bg-[#185a44] text-white">
                    {busy === "import" ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}
                    Enregistrer {devUsers.users.filter((u) => picked[u.rawId] && u.status !== "exists" && u.status !== "invalid").length} employé(s)
                  </Button>
                </div>
              </>
            )}
          </Card>

          {/* Recherche sur le réseau */}
          <Card className="p-5 sm:p-6 border-[#b9cfc4]/50 space-y-4">
            <div>
              <p className="font-bold text-[#12332a] flex items-center gap-2"><Radar className="h-5 w-5 text-[#1f6f54]" /> Rechercher les pointeuses sur le réseau</p>
              <p className="text-sm text-[#4d665d] mt-1">
                Le serveur interroge chaque adresse sur le port 4370.{" "}
                {ranges.length ? <>Réseau(x) du serveur : <b>{ranges.join(", ")}</b>.</> : "Aucun réseau local détecté sur le serveur : indiquez la plage des pointeuses."}
                {" "}Laissez vide pour chercher sur ce(s) réseau(x), ou indiquez une plage (ex. 192.168.1.0/24, 192.168.1.10-60).
              </p>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input value={range} onChange={(e) => setRange(e.target.value)} placeholder={ranges[0] || "192.168.1.0/24"}
                onKeyDown={(e) => { if (e.key === "Enter") doScan() }}
                className="flex-1 rounded-lg border border-[#b9cfc4] bg-white px-3 py-2 text-sm text-[#12332a] outline-none focus:border-[#1f6f54]" />
              <Button onClick={doScan} disabled={!!busy} className="bg-[#1f6f54] hover:bg-[#185a44] text-white">
                {busy === "scan" ? <><Loader2 className="h-4 w-4 animate-spin" /> Recherche… (jusqu'à 30 s)</> : <><Radar className="h-4 w-4" /> Rechercher</>}
              </Button>
            </div>
            {scan && scan.hits.length > 0 && (
              <div className="rounded-xl border border-[#b9cfc4]/50 overflow-hidden">
                <div className="px-4 py-2.5 bg-[#f4f8f5] flex items-center justify-between text-sm">
                  <span className="text-[#12332a] font-semibold">{scan.hits.length} pointeuse(s) trouvée(s) sur {scan.ranges.join(", ")}</span>
                  {scan.hits.some((h) => !h.added && !h.error) && (
                    <Button size="sm" onClick={addAll} disabled={!!busy} className="bg-[#1f6f54] hover:bg-[#185a44] text-white"><Plus className="h-3.5 w-3.5" /> Tout ajouter</Button>
                  )}
                </div>
                <div className="divide-y divide-[#b9cfc4]/30">
                  {scan.hits.map((h) => (
                    <div key={h.ip} className="px-4 py-3 flex items-center gap-3 text-sm">
                      <Fingerprint className={cn("h-4 w-4 shrink-0", h.error ? "text-amber-600" : "text-[#1f6f54]")} />
                      <div className="flex-1 min-w-0">
                        <p className="font-semibold text-[#12332a]">{h.ip}:{h.port} <span className="font-normal text-[#4d665d]">({h.protocol.toUpperCase()})</span></p>
                        <p className="text-xs text-[#4d665d]">
                          {h.error ? `Port ouvert, mais : ${h.error}` : [h.name, h.serial && `N° ${h.serial}`, h.users != null && `${h.users} employés`, h.logs != null && `${h.logs} pointages`].filter(Boolean).join(" · ")}
                        </p>
                      </div>
                      {h.added ? <span className="text-xs font-semibold text-emerald-700">Déjà ajoutée</span> : (
                        <Button size="sm" variant="outline" disabled={!!busy} onClick={() => addDevice(h.ip, h.port, h.name ? `${h.name} (${h.ip})` : undefined)}>
                          {busy === `add-${h.ip}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />} Ajouter
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </Card>

          {/* Ajout manuel */}
          <Card className="p-5 sm:p-6 border-[#b9cfc4]/50 space-y-3">
            <p className="font-bold text-[#12332a] flex items-center gap-2"><Plus className="h-5 w-5 text-[#1f6f54]" /> Ajouter une pointeuse par son adresse</p>
            <div className="grid gap-2 sm:grid-cols-[1fr_1fr_110px_auto]">
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Nom (ex. Entrée principale)"
                className="rounded-lg border border-[#b9cfc4] bg-white px-3 py-2 text-sm outline-none focus:border-[#1f6f54]" />
              <input value={form.ip} onChange={(e) => setForm({ ...form, ip: e.target.value })} placeholder="Adresse IP (ex. 192.168.1.201)"
                className="rounded-lg border border-[#b9cfc4] bg-white px-3 py-2 text-sm outline-none focus:border-[#1f6f54]" />
              <input value={form.port} onChange={(e) => setForm({ ...form, port: e.target.value.replace(/\D/g, "") })} placeholder="4370" inputMode="numeric"
                className="rounded-lg border border-[#b9cfc4] bg-white px-3 py-2 text-sm outline-none focus:border-[#1f6f54]" />
              <Button onClick={addManual} disabled={!!busy || !form.ip.trim()} className="bg-[#1f6f54] hover:bg-[#185a44] text-white">
                {busy === "manual" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Ajouter
              </Button>
            </div>
          </Card>
        </div>
      </main>
    </div>
  )
}
