"use client"

/**
 * PLANNING — weekly planning from Excel.
 * 1. download the sheet (current planning), 2. fill it, 3. import it,
 * 4. the change waits for the administrator's validation, then it is applied.
 */
import { askText } from "@/components/nice-dialogs"
import { pickFile } from "@/components/nice-file"
import { useCallback, useEffect, useRef, useState } from "react"
import { Sidebar } from "@/components/sidebar"
import { Download, Upload, Check, X, Loader2, ShieldAlert, FileSpreadsheet, ArrowRight, AlertTriangle, FileWarning, ChevronDown } from "lucide-react"
import { WeekGrid } from "./WeekGrid"

const DAYS: [string, string][] = [["lun", "Lun"], ["mar", "Mar"], ["mer", "Mer"], ["jeu", "Jeu"], ["ven", "Ven"], ["sam", "Sam"], ["dim", "Dim"]]
const show = (d: any) => (d?.in && d?.out ? `${d.in}-${d.out}` : d?.shift || "—")
const CHIP: Record<string, string> = { "En attente": "bg-[#fbf6e6] text-[#8a6a14] border-[#ead9a0]", "Validé": "bg-emerald-50 text-emerald-700 border-emerald-200", "Refusé": "bg-rose-50 text-rose-700 border-rose-200" }
const btn = "inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition active:scale-[.98] disabled:opacity-40"
const post = async (path: string, body: any) => {
  try {
    const r = await fetch(`/api/admin/espace/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
    return { status: r.status, ...(await r.json().catch(() => ({ ok: false, message: "Erreur du serveur." }))) }
  } catch { return { status: 0, ok: false, message: "Connexion impossible. Vérifiez votre réseau, puis réessayez." } }
}

const PAGE_CSS = `
.pl-model{border-collapse:collapse;min-width:560px;width:100%;font-size:12.5px;background:#fff}
.pl-model td{border:1px solid #cfdcd5;padding:5px 9px;text-align:center;color:#12332a;white-space:nowrap}
.pl-model td:first-child{text-align:left;font-weight:600}
.pl-model .t{background:#1f6f54;color:#fff;font-weight:800;text-align:center!important}
.pl-model .h td{background:#e8f1ec;font-weight:800}
.pl-model .y{color:#1f6f54;font-weight:800}.pl-model .n{color:#c0392b;font-weight:800}
.pl-diff{border-collapse:separate;border-spacing:0;width:100%;min-width:720px;table-layout:fixed;background:#fff}
.pl-diff th{padding:9px 6px;background:#f6faf8;border-bottom:1px solid #dbe7e0;font-size:11px;font-weight:800;letter-spacing:.07em;text-transform:uppercase;color:#52695f;text-align:center}
.pl-diff th:first-child{width:24%;text-align:left;padding-left:14px}
.pl-diff td{padding:3px;border-bottom:1px solid #eef4f0}.pl-diff tr:last-child td{border-bottom:0}
.pl-diff td:first-child{padding:6px 10px 6px 14px}.pl-diff td:first-child b{display:block;font-size:13.5px;font-weight:700;color:#10302a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.pl-diff td:first-child small{display:block;font-size:11px;color:#6b8279}
.pl-c{display:flex;flex-direction:column;align-items:center;justify-content:center;height:38px;border-radius:9px;font-size:10.5px;font-weight:700;line-height:1.15;white-space:nowrap}
.pl-c b{font-size:12px;font-weight:800}
.pl-c.j{background:#ffe9a3;color:#6b4d00}.pl-c.n{background:#2b3384;color:#dfe2fb}.pl-c.n b{color:#fff}.pl-c.r{background:#f3f6f4;color:#9aa9a2;font-size:12px}.pl-c.v{color:#c3cfc9}
.pl-diff td.ch .pl-c{box-shadow:0 0 0 2px #fff,0 0 0 4px #e2572b}
.pl-hist summary{list-style:none}.pl-hist summary::-webkit-details-marker{display:none}
.pl-hist[open] .pl-chev{transform:rotate(180deg)}
`

function Diff({ rows }: { rows: any[] }) {
  const cell = (d: any) => {
    const kind = !d?.shift ? "v" : /^repos$/i.test(d.shift) ? "r" : (d.in ? d.in >= "12:00" : /^soir$/i.test(d.shift)) ? "n" : "j"
    return <span className={`pl-c ${kind}`}>{kind === "v" ? "—" : kind === "r" ? "Repos" : <><b>{kind === "j" ? "Jour" : "Nuit"}</b>{d.in && d.out ? `${d.in}–${d.out}` : d.shift}</>}</span>
  }
  return (
    <div className="overflow-x-auto rounded-2xl border border-[#dbe7e0]">
      <table className="pl-diff">
        <thead><tr><th>Employé</th>{DAYS.map(([k, l]) => <th key={k}>{l}</th>)}</tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.userId}>
            <td><b>{r.name}</b><small>{r.department}</small></td>
            {DAYS.map(([k]) => <td key={k} className={r.changed.includes(k) ? "ch" : ""} title={r.changed.includes(k) && r.before[k]?.shift ? `Avant : ${show(r.before[k])}` : undefined}>{cell(r.after[k])}</td>)}
          </tr>
        ))}</tbody>
      </table>
    </div>
  )
}

export default function PlanningPage() {
  const [data, setData] = useState<any>(null), [denied, setDenied] = useState(false)
  const [file, setFile] = useState<{ name: string; data: string } | null>(null), [preview, setPreview] = useState<any>(null)
  const [busy, setBusy] = useState(false), [msg, setMsg] = useState(""), [create, setCreate] = useState(false)
  const [fix, setFix] = useState<{ name: string; errors: string[] } | null>(null), [gridKey, setGridKey] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/admin/espace/planning", { cache: "no-store" })
      if (r.status === 401) { setDenied(true); return }
      const d = await r.json(); if (d.ok) { setData(d); setDenied(false) } else setMsg(d.message || "Lecture du planning impossible.")
    } catch { setMsg("Connexion impossible. Vérifiez votre réseau, puis rechargez la page.") }
  }, [])
  useEffect(() => { load() }, [load])

  const pick = (f?: File) => {
    if (!f) return
    setMsg(""); setPreview(null); setCreate(false); setFix(null)
    if (!/\.xlsx$/i.test(f.name)) { setFix({ name: f.name, errors: ["Ce fichier n'est pas un classeur Excel .xlsx. Dans Excel : Fichier → Enregistrer sous → Classeur Excel (.xlsx)."] }); return }
    const reader = new FileReader()
    reader.onload = async () => {
      const payload = { name: f.name, data: String(reader.result) }
      setFile(payload); setBusy(true)
      const r = await post("planning/import", { file: payload.data, name: f.name })
      setBusy(false)
      if (r.ok) setPreview(r)
      else if (r.fix) setFix({ name: f.name, errors: r.errors || [] })
      else setMsg(r.message || "Erreur.")
    }
    reader.readAsDataURL(f)
    if (input.current) input.current.value = ""
  }
  const confirmImport = async () => {
    if (!file) return
    setBusy(true)
    const r = await post("planning/import", { file: file.data, name: file.name, confirm: true, create, week: preview?.grid?.week })
    setBusy(false)
    if (r.ok) {
      setPreview(null); setFile(null); load(); setGridKey((k) => k + 1)
      setMsg(`${r.created ? `${r.created} employé(s) créé(s). ` : ""}${r.scheduled ? `Planning enregistré pour ${r.count} employé(s) : il s'appliquera le lundi ${String(r.week).split("-").reverse().join("/")}.` : `Planning mis à jour pour ${r.count} employé(s).`}`)
    }
    else if (r.fix) { setPreview(null); setFix({ name: file.name, errors: r.errors || [] }) }
    else setMsg(r.message || "Erreur.")
  }
  const decide = async (id: number, decision: string) => {
    const note = decision === "refuse" ? await askText("Motif du refus (facultatif)", { placeholder: "Motif" }) : ""
    if (note === null) return
    const r = await post(`planning/${id}/decide`, { decision, note })
    if (!r.ok) alert(r.message); load(); setGridKey((k) => k + 1)
  }

  return (
    <div className="flex h-screen overflow-hidden flex-col bg-[#f4f8f5] lg:flex-row">
      <style>{PAGE_CSS}</style>
      <Sidebar />
      <main className="flex-1 overflow-y-auto pt-24 lg:pt-0 h-full">
        <div className="mx-auto max-w-[1400px] space-y-5 p-4 sm:p-6 lg:p-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="min-w-0">
              <p className="text-[11px] font-black uppercase tracking-[.25em] text-[#a67c2e]">Planning</p>
              <h1 className="text-2xl sm:text-3xl font-bold text-[#12332a]">Planning de la semaine</h1>
              <p className="mt-1 max-w-2xl text-sm text-[#4d665d]">Modifiez les cases directement, comme dans Excel, ou importez le fichier Excel du centre.</p>
            </div>
            {data && !denied && (
              <div className="flex flex-wrap gap-2">
                                <a href="/api/admin/espace/planning/template" title="Le fichier de la semaine prochaine, dans la structure du centre, prêt à remplir" className={`${btn} border border-[#b9cfc4] bg-white text-[#12332a]`}><Download className="h-4 w-4" />Modèle Excel</a>
                <button onClick={async () => pick((await pickFile({ title: "Importer le planning", accept: ".xlsx", hint: "Classeur Excel .xlsx, dans la structure du centre" })) || undefined)} disabled={busy} title="Le fichier doit garder la structure habituelle du centre" className={`${btn} bg-[#1f6f54] text-white shadow-sm`}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}Importer un fichier Excel</button>
              </div>
            )}
          </div>
          {denied ? (
            <div className="mx-auto max-w-lg rounded-3xl border border-[#b9cfc4] bg-white p-8 text-center shadow-md"><ShieldAlert className="mx-auto mb-3 h-10 w-10 text-[#a67c2e]" /><h2 className="text-xl font-bold text-[#12332a]">Reconnexion nécessaire</h2><p className="mt-2 text-sm text-[#4d665d]">Déconnectez-vous puis reconnectez-vous pour ouvrir cette page.</p></div>
          ) : !data ? <div className="flex justify-center p-20"><Loader2 className="h-8 w-8 animate-spin text-[#1f6f54]" /></div> : (
            <>
              {msg && <p className="flex items-center gap-2 rounded-2xl border px-4 py-3 text-sm font-semibold" style={/erreur|impossible|invalide|introuvable|refus|déjà passée|plusieurs équipes|aucun|seul /i.test(msg) ? { borderColor: "#f3c2bd", background: "#fdecec", color: "#9b1c12" } : { borderColor: "#a7f3d0", background: "#ecfdf5", color: "#065f46" }} role="status">{/erreur|impossible|invalide|introuvable|refus|déjà passée|plusieurs équipes|aucun|seul /i.test(msg) ? null : <Check className="h-4 w-4 flex-none" />}{msg}</p>}

              {fix && (
                <div className="space-y-4 rounded-2xl border-2 border-rose-300 bg-white p-4 shadow-md sm:p-5" role="alert">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <span className="flex h-11 w-11 flex-none items-center justify-center rounded-xl bg-rose-50 text-rose-600"><FileWarning className="h-6 w-6" /></span>
                      <div><p className="text-lg font-bold text-[#12332a]">Corrigez votre fichier</p><p className="text-sm text-[#4d665d]"><b>{fix.name}</b> n'a pas été importé : {fix.errors.length > 1 ? `${fix.errors.length} points sont à corriger` : "un point est à corriger"}. Rien n'a été modifié dans le planning.</p></div>
                    </div>
                    <button onClick={() => setFix(null)} className={`${btn} border border-[#b9cfc4] bg-white text-[#12332a]`}>Fermer</button>
                  </div>
                  <ol className="space-y-2">
                    {fix.errors.map((e, i) => {
                      const cut = e.indexOf(" : "), where = cut > 0 && e.startsWith("Feuille") ? e.slice(0, cut) : "", what = where ? e.slice(cut + 3) : e
                      return <li key={i} className="flex gap-3 rounded-xl bg-rose-50 p-3 text-sm text-rose-900"><span className="flex h-6 w-6 flex-none items-center justify-center rounded-full bg-rose-600 text-xs font-bold text-white">{i + 1}</span><span>{where && <b className="block text-rose-950">{where}</b>}{what}</span></li>
                    })}
                  </ol>
                  <div className="rounded-xl border border-[#dbe7e0] bg-[#f4f8f5] p-3 sm:p-4">
                    <p className="mb-2 text-sm font-bold text-[#12332a]">La structure attendue</p>
                    <div className="overflow-x-auto">
                      <table className="pl-model">
                        <tbody>
                          <tr><td colSpan={8} className="t">Du 14/12/2026 Au 20/12/2026 (07:30 au 19:30)</td></tr>
                          <tr className="h"><td>Nom et Prénom</td><td>Lundi</td><td>Mardi</td><td>Mercredi</td><td>Jeudi</td><td>Vendredi</td><td>Samedi</td><td>Dimanche</td></tr>
                          <tr><td>Fedi Fadaoui</td><td className="y">✔</td><td className="y">✔</td><td className="y">✔</td><td className="n">✖</td><td className="y">✔</td><td className="y">✔</td><td className="n">✖</td></tr>
                          <tr><td colSpan={8} className="t">(19:30 au 07:30)</td></tr>
                          <tr className="h"><td>Nom et Prénom</td><td>Lundi</td><td>Mardi</td><td>Mercredi</td><td>Jeudi</td><td>Vendredi</td><td>Samedi</td><td>Dimanche</td></tr>
                          <tr><td>Oussema Mastouri</td><td className="y">✔</td><td className="y">✔</td><td className="y">✔</td><td className="y">✔</td><td className="n">✖</td><td className="y">✔</td><td className="n">✖</td></tr>
                        </tbody>
                      </table>
                    </div>
                    <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-[#4d665d]">
                      <li>Une feuille par équipe ; le nom de la feuille commence par le nom de l'équipe.</li>
                      <li>Le titre du premier bloc donne la semaine, du lundi au dimanche, et les horaires du poste entre parenthèses.</li>
                      <li>Chaque case contient ✔ (travaille) ou ✖ (repos). Pour un poste tournant : « Jour » ou « Nuit ».</li>
                    </ul>
                    <a href="/api/admin/espace/planning/template" className={`${btn} mt-3 bg-[#1f6f54] text-white`}><Download className="h-4 w-4" />Télécharger un modèle prêt à remplir</a>
                  </div>
                </div>
              )}

              {preview && (
                <div className="space-y-4 rounded-2xl border-2 border-[#c9a227] bg-white p-5 shadow-md">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3"><FileSpreadsheet className="h-6 w-6 text-[#1f6f54]" /><div><p className="font-bold text-[#12332a]">{file?.name}</p><p className="text-sm text-[#4d665d]">{preview.grid ? `${preview.grid.weekLabel}${preview.grid.team ? ` · équipe ${preview.grid.team}` : ""} · ${preview.rows.length} employé(s) reconnu(s)` : `${preview.rows.length} employé(s) avec changement · ${preview.unchanged} sans changement`}</p></div></div>
                    <div className="flex gap-2">
                      <button onClick={() => { setPreview(null); setFile(null) }} className={`${btn} border border-[#b9cfc4] bg-white text-[#12332a]`}>Annuler</button>
                      <button onClick={confirmImport} disabled={busy || (preview.rows.length === 0 && !(create && preview.grid?.unknown.length))} className={`${btn} bg-[#1f6f54] text-white`}>Appliquer<ArrowRight className="h-4 w-4" /></button>
                    </div>
                  </div>
                  {preview.errors.length > 0 && (
                    <div className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800"><p className="mb-1 flex items-center gap-2 font-bold"><AlertTriangle className="h-4 w-4" />Lignes ignorées</p><ul className="list-disc pl-5">{preview.errors.map((e: string, i: number) => <li key={i}>{e}</li>)}</ul></div>
                  )}
                  {preview.grid && (
                    <div className="space-y-3">
                      <div className="flex flex-wrap gap-2">
                        {preview.grid.blocks.map((b: any, i: number) => (
                          <div key={i} className="rounded-xl border border-[#dbe7e0] bg-[#f4f8f5] px-3 py-2 text-sm"><p className="font-bold text-[#12332a]">{b.hours || "Horaires selon le poste"}</p><p className="text-xs text-[#4d665d]">{b.people} personne(s) · {b.title}</p></div>
                        ))}
                      </div>
                      {preview.grid.leave?.length > 0 && (
                        <div className="rounded-xl border border-teal-300 bg-teal-50 p-4 text-sm text-teal-900" role="alert">
                          <p className="mb-1 flex items-center gap-2 font-bold"><AlertTriangle className="h-4 w-4" />Congés validés : ces jours du fichier ne seront pas importés</p>
                          <ul className="list-disc space-y-1 pl-5">{preview.grid.leave.map((n: string, i: number) => <li key={i}>{n}</li>)}</ul>
                          <p className="mt-2 text-xs">Un employé en congé validé ne peut pas être planifié. Pour le faire travailler, annulez d'abord son congé dans « Congés & Accès ».</p>
                        </div>
                      )}
                      {preview.grid.scheduled && <p className="rounded-xl bg-emerald-50 p-3 text-sm font-semibold text-emerald-800">Cette semaine n'a pas encore commencé : le planning sera enregistré maintenant et appliqué le lundi {preview.grid.week.split("-").reverse().join("/")}.</p>}
                      {[...preview.grid.notes, ...preview.grid.ignored].length > 0 && (
                        <ul className="list-disc space-y-1 rounded-xl bg-[#f4f8f5] p-3 pl-8 text-sm text-[#4d665d]">{[...preview.grid.notes, ...preview.grid.ignored].map((n: string, i: number) => <li key={i}>{n}</li>)}</ul>
                      )}
                      {preview.grid.unknown.length > 0 && (
                        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
                          <p className="mb-2 flex items-center gap-2 font-bold"><AlertTriangle className="h-4 w-4" />{preview.grid.unknown.length} personne(s) du fichier ne sont pas encore des employés dans l'application</p>
                          <p className="mb-3 flex flex-wrap gap-1.5">{preview.grid.unknown.map((n: string) => <span key={n} className="rounded-lg bg-white px-2 py-0.5 text-xs font-semibold">{n}</span>)}</p>
                          {preview.canCreate && preview.grid.team
                            ? <label className="flex cursor-pointer items-start gap-2 font-semibold"><input type="checkbox" checked={create} onChange={(e) => setCreate(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[#1f6f54]" /><span>Créer ces {preview.grid.unknown.length} employés dans l'équipe « {preview.grid.team} » et leur appliquer ce planning <span className="block text-xs font-normal">Seuls le nom et l'équipe sont créés ; le matricule de la pointeuse reste à saisir dans la fiche de chaque employé.</span></span></label>
                            : <p>Sans création, ces lignes ne sont pas importées. {preview.canCreate ? "" : "Demandez à l'administrateur de les ajouter."}</p>}
                        </div>
                      )}
                    </div>
                  )}
                  {preview.rows.length > 0 && <Diff rows={preview.rows} />}
                </div>
              )}

              <WeekGrid key={gridKey} onSaved={load} />

              {(() => {
                const pending = data.items.filter((c: any) => c.status === "En attente"), done = data.items.filter((c: any) => c.status !== "En attente")
                const head = (c: any) => (
                  <div className="min-w-0"><p className="font-bold text-[#12332a]">{c.label}</p><p className="text-xs text-[#4d665d]">Proposé par {c.createdBy} · {new Date(c.createdAt).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" })}{c.decidedBy && c.status !== "En attente" ? ` · ${c.status.toLowerCase()} par ${c.decidedBy}` : ""}</p>{c.rows[0]?.reason && <p className="mt-1 text-sm text-[#12332a]">« {c.rows[0].reason} »</p>}{c.note && <p className="mt-1 text-sm text-[#4d665d]"><b>Réponse :</b> {c.note}</p>}</div>
                )
                const chips = (c: any) => <>
                  {c.scheduled && <span className="rounded-full border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-bold text-sky-700">Début le {c.weekStart.split("-").reverse().join("/")}</span>}
                  <span className={`rounded-full border px-2.5 py-1 text-[11px] font-bold ${CHIP[c.status]}`}>{c.status}</span>
                </>
                return <>
                  <h2 className="pt-2 text-lg font-bold text-[#12332a]">Demandes des employés{pending.length > 0 && <span className="ml-2 rounded-full bg-[#c9a227] px-2.5 py-0.5 text-xs text-white">{pending.length} à valider</span>}</h2>
                  {pending.length === 0 && <p className="flex items-center gap-2 rounded-2xl border border-[#dbe7e0] bg-white/70 px-4 py-3 text-sm text-[#4d665d]"><Check className="h-4 w-4 flex-none text-[#1f6f54]" />Aucune demande de changement en attente.</p>}
                  {pending.map((c: any) => (
                    <div key={c.id} className="space-y-3 rounded-2xl border-2 border-[#ead9a0] bg-white p-4 shadow-sm sm:p-5">
                      <div className="flex flex-wrap items-center justify-between gap-3">{head(c)}
                        <div className="flex flex-wrap items-center gap-2">{chips(c)}
                          <button onClick={() => decide(c.id, "approve")} className={`${btn} bg-[#1f6f54] text-white`}><Check className="h-4 w-4" />Valider</button>
                          <button onClick={() => decide(c.id, "refuse")} className={`${btn} border border-rose-200 bg-white text-rose-600`}><X className="h-4 w-4" />Refuser</button>
                        </div>
                      </div>
                      <Diff rows={c.rows} />
                    </div>
                  ))}
                  {done.length > 0 && <h2 className="pt-2 text-lg font-bold text-[#12332a]">Historique <span className="text-sm font-semibold text-[#6b8279]">({done.length})</span></h2>}
                  {done.map((c: any) => (
                    <details key={c.id} className="pl-hist rounded-2xl border border-[#b9cfc4] bg-white shadow-sm">
                      <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-3 p-4 sm:px-5">{head(c)}<div className="flex items-center gap-2">{chips(c)}<ChevronDown className="pl-chev h-4 w-4 text-[#6b8279]" /></div></summary>
                      <div className="px-4 pb-4 sm:px-5 sm:pb-5"><Diff rows={c.rows.filter((r: any) => r.changed?.length)} /></div>
                    </details>
                  ))}
                </>
              })()}
            </>
          )}
        </div>
      </main>
    </div>
  )
}
