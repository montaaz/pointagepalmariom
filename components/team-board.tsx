"use client"

/**
 * Employés — multiple selection and teams.
 *  - TeamBoard: the « Équipes » view. One lane per team, employees hang on the
 *    lane's line. Select several (click, Maj+clic), then drag them onto a lane
 *    or press « Déplacer ici ».
 *  - SelectionDock: the bar that appears while employees are selected (all views).
 *  - MoveDialog: picks the team; the links from each employee to their team
 *    re-route to the chosen one before saving.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { ArrowRight, Check, CheckCheck, Eye, GripVertical, Loader2, Plus, Sparkles, Users, X } from "lucide-react"
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog"

export type BoardEmployee = { id: string; name: string; department: string; photo?: string | null; status?: string; zktecoId?: string | number | null; is_blocked?: boolean }

const ACCENTS = ["#a3e635", "#38bdf8", "#fb923c", "#c084fc", "#facc15", "#34d399", "#f472b6", "#60a5fa", "#f87171", "#2dd4bf"]
export const accentOf = (departments: string[], d: string) => ACCENTS[Math.max(0, departments.indexOf(d)) % ACCENTS.length]

const Ava = ({ e, size = "" }: { e: BoardEmployee; size?: string }) => (
  <span className={`tb-ava ${size}`}>
    {e.photo ? <img src={e.photo} alt="" /> : <span>{(e.name || "?").charAt(0).toUpperCase()}</span>}
    {e.status === "IN" && <i title="Présent maintenant" />}
  </span>
)

// ------------------------------------------------------------------ board
export function TeamBoard({ employees, departments, picked, moved, canMove, onPick, onPickMany, onMove, onOpen }: {
  employees: BoardEmployee[]; departments: string[]; picked: Set<string>; moved: Set<string>; canMove: boolean
  onPick: (id: string, range: boolean, order: string[]) => void
  onPickMany: (ids: string[], on: boolean) => void
  onMove: (ids: string[], team: string) => Promise<void>
  onOpen: (id: string) => void
}) {
  const [over, setOver] = useState<string | null>(null)
  const [dragging, setDragging] = useState(0)
  const [busy, setBusy] = useState<string | null>(null)
  const [newTeam, setNewTeam] = useState("")
  const lanes = useMemo(() => departments.map((d) => ({ name: d, members: employees.filter((e) => e.department === d) })), [departments, employees])

  const move = async (ids: string[], team: string) => {
    if (!ids.length || !team.trim()) return
    setBusy(team)
    try { await onMove(ids, team.trim()) } finally { setBusy(null) }
  }
  const dropProps = (team: string) => canMove ? {
    onDragOver: (ev: React.DragEvent) => { ev.preventDefault(); ev.dataTransfer.dropEffect = "move"; if (over !== team) setOver(team) },
    onDragLeave: (ev: React.DragEvent) => { if (!(ev.currentTarget as HTMLElement).contains(ev.relatedTarget as Node)) setOver(null) },
    onDrop: (ev: React.DragEvent) => {
      ev.preventDefault(); setOver(null); setDragging(0)
      try { const ids = JSON.parse(ev.dataTransfer.getData("application/x-employees") || "[]"); if (team) move(ids, team) } catch { }
    },
  } : {}

  return (
    <div className="tb">
      <style>{CSS}</style>
      <div className="tb-top">
        <div>
          <p className="tb-eyebrow"><Sparkles />Organisation</p>
          <h2>Vos équipes, d'un seul regard</h2>
          <p className="tb-sub">{canMove ? <>Touchez les employés pour les sélectionner (Maj + clic pour une série), puis glissez-les sur une équipe ou appuyez sur « Déplacer ici ».</> : <>Chaque équipe et ses employés.</>}</p>
        </div>
        <div className="tb-legend">
          <span><b>{employees.length}</b>employés</span>
          <span><b>{lanes.filter((l) => l.members.length).length}</b>équipes</span>
          <span className="live"><b>{employees.filter((e) => e.status === "IN").length}</b>présents</span>
        </div>
      </div>

      <div className={`tb-lanes${dragging ? " drag" : ""}`}>
        {lanes.map((lane, i) => {
          const ids = lane.members.map((e) => e.id)
          const pickedHere = ids.filter((id) => picked.has(id)).length
          const toMove = Array.from(picked).filter((id) => !ids.includes(id))
          const present = lane.members.filter((e) => e.status === "IN").length
          return (
            <section key={lane.name} className={`tb-lane${over === lane.name ? " over" : ""}`} style={{ ["--acc" as any]: ACCENTS[i % ACCENTS.length], animationDelay: `${Math.min(i, 8) * 70}ms` }} {...dropProps(lane.name)}>
              <header className="tb-head">
                <span className="tb-num">{String(i + 1).padStart(2, "0")}</span>
                <div className="tb-ttl"><b title={lane.name}>{lane.name}</b><small>{lane.members.length} employé{lane.members.length > 1 ? "s" : ""} · {present} présent{present > 1 ? "s" : ""}</small></div>
                {canMove && lane.members.length > 0 && (
                  <button type="button" className={`tb-all${pickedHere === ids.length ? " on" : ""}`} onClick={() => onPickMany(ids, pickedHere !== ids.length)} title={pickedHere === ids.length ? "Désélectionner l'équipe" : "Sélectionner toute l'équipe"} aria-label={`Sélectionner toute l'équipe ${lane.name}`}><CheckCheck /></button>
                )}
              </header>
              {canMove && toMove.length > 0 && (
                <button type="button" className="tb-here" disabled={!!busy} onClick={() => move(toMove, lane.name)}>
                  {busy === lane.name ? <Loader2 className="spin" /> : <ArrowRight />}Déplacer ici <b>{toMove.length}</b>
                </button>
              )}
              <div className="tb-nodes">
                {lane.members.length === 0 && <p className="tb-empty">{canMove ? "Déposez des employés ici" : "Aucun employé"}</p>}
                {lane.members.map((e) => {
                  const on = picked.has(e.id)
                  return (
                    <div key={e.id} role="button" tabIndex={0} aria-pressed={on}
                      className={`tb-node${on ? " on" : ""}${moved.has(e.id) ? " arrived" : ""}${e.is_blocked ? " off" : ""}`}
                      draggable={canMove}
                      onDragStart={(ev) => {
                        const ids = on ? Array.from(picked) : [e.id]
                        ev.dataTransfer.setData("application/x-employees", JSON.stringify(ids))
                        ev.dataTransfer.effectAllowed = "move"
                        setDragging(ids.length)
                      }}
                      onDragEnd={() => { setDragging(0); setOver(null) }}
                      onClick={(ev) => canMove ? onPick(e.id, ev.shiftKey, ids) : onOpen(e.id)}
                      onDoubleClick={() => onOpen(e.id)}
                      onKeyDown={(ev) => { if (ev.key === " " || ev.key === "Enter") { ev.preventDefault(); canMove ? onPick(e.id, ev.shiftKey, ids) : onOpen(e.id) } }}>
                      <span className="tb-port" />
                      {canMove && <GripVertical className="tb-grip" />}
                      <Ava e={e} />
                      <span className="tb-tx"><b title={e.name}>{e.name}</b><small>{e.zktecoId ? `ID ${e.zktecoId}` : "Sans ID"}{e.status === "IN" ? " · Présent" : ""}</small></span>
                      <button type="button" className="tb-eye" onClick={(ev) => { ev.stopPropagation(); onOpen(e.id) }} title="Voir la fiche" aria-label={`Voir la fiche de ${e.name}`}><Eye /></button>
                      {canMove && <span className="tb-check"><Check /></span>}
                    </div>
                  )
                })}
              </div>
            </section>
          )
        })}

        {canMove && (
          <section className={`tb-lane tb-new${over === "__new" ? " over" : ""}`} style={{ ["--acc" as any]: "#e9c877" }}
            onDragOver={(ev) => { ev.preventDefault(); if (over !== "__new") setOver("__new") }}
            onDragLeave={(ev) => { if (!(ev.currentTarget as HTMLElement).contains(ev.relatedTarget as Node)) setOver(null) }}
            onDrop={(ev) => { ev.preventDefault(); setOver(null); setDragging(0); try { const ids = JSON.parse(ev.dataTransfer.getData("application/x-employees") || "[]"); if (newTeam.trim()) { move(ids, newTeam); setNewTeam("") } } catch { } }}>
            <header className="tb-head"><span className="tb-num"><Plus /></span><div className="tb-ttl"><b>Nouvelle équipe</b><small>Nommez-la, puis déplacez la sélection</small></div></header>
            <input className="tb-in" value={newTeam} maxLength={60} onChange={(e) => setNewTeam(e.target.value)} placeholder="Par exemple : Caisse" aria-label="Nom de la nouvelle équipe" />
            <button type="button" className="tb-here" disabled={!picked.size || !newTeam.trim() || !!busy} onClick={async () => { await move(Array.from(picked), newTeam); setNewTeam("") }}>
              {busy && busy === newTeam.trim() ? <Loader2 className="spin" /> : <ArrowRight />}Créer et déplacer <b>{picked.size}</b>
            </button>
          </section>
        )}
      </div>
    </div>
  )
}

// ------------------------------------------------------------- dock
export function SelectionDock({ picked, employees, total, onAll, onClear, onMove }: {
  picked: Set<string>; employees: BoardEmployee[]; total: number; onAll: () => void; onClear: () => void; onMove: () => void
}) {
  if (!picked.size) return null
  const sel = employees.filter((e) => picked.has(e.id))
  return (
    <div className="tb-dock" role="region" aria-label="Sélection">
      <style>{CSS}</style>
      <div className="tb-stack">{sel.slice(0, 4).map((e) => <Ava key={e.id} e={e} size="xs" />)}{sel.length > 4 && <span className="tb-more">+{sel.length - 4}</span>}</div>
      <p className="tb-cnt"><b>{picked.size}</b><span>sélectionné{picked.size > 1 ? "s" : ""}</span></p>
      {picked.size < total && <button type="button" className="tb-ghost" onClick={onAll} title={`Tout sélectionner (${total})`} aria-label={`Tout sélectionner (${total})`}><CheckCheck /><span className="hide-xs">Tout ({total})</span></button>}
      <button type="button" className="tb-go" onClick={onMove}><Users />Changer d'équipe</button>
      <button type="button" className="tb-x" onClick={onClear} aria-label="Annuler la sélection" title="Annuler la sélection (Échap)"><X /></button>
    </div>
  )
}

// ------------------------------------------------------------- move dialog
type Pt = { x: number; y: number }
export function MoveDialog({ open, employees, departments, onClose, onMove }: {
  open: boolean; employees: BoardEmployee[]; departments: string[]; onClose: () => void; onMove: (ids: string[], team: string) => Promise<void>
}) {
  const [target, setTarget] = useState<string>("")
  const [custom, setCustom] = useState("")
  const [state, setState] = useState<"" | "saving" | "done">("")
  const [error, setError] = useState("")
  const [lines, setLines] = useState<{ id: string; d: string; color: string; to: string }[]>([])
  const [vertical, setVertical] = useState(false)
  const stage = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  const fromRefs = useRef(new Map<string, HTMLElement>())
  const toRefs = useRef(new Map<string, HTMLElement>())

  useEffect(() => { if (open) { setTarget(""); setCustom(""); setState(""); setError("") } }, [open])

  const shown = employees.slice(0, 7)
  const rest = employees.length - shown.length
  const goal = target === "__new" ? custom.trim() : target
  const already = employees.filter((e) => e.department === goal).length

  const measure = () => {
    const s = inner.current
    if (!s || !stage.current) return
    const box = s.getBoundingClientRect()
    const vert = stage.current.clientWidth < 620
    setVertical(vert)
    const out: { id: string; d: string; color: string; to: string }[] = []
    for (const e of shown) {
      const a = fromRefs.current.get(e.id)
      const toKey = target || e.department
      const b = toRefs.current.get(toKey) || (target === "__new" ? toRefs.current.get("__new") : null)
      if (!a || !b) continue
      const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect()
      let p: Pt, q: Pt, d: string
      if (vert) {
        p = { x: ra.left + ra.width / 2 - box.left, y: ra.bottom - box.top }
        q = { x: rb.left + rb.width / 2 - box.left, y: rb.top - box.top }
        const m = (q.y - p.y) / 2
        d = `M ${p.x} ${p.y} C ${p.x} ${p.y + m}, ${q.x} ${q.y - m}, ${q.x} ${q.y}`
      } else {
        p = { x: ra.right - box.left, y: ra.top + ra.height / 2 - box.top }
        q = { x: rb.left - box.left, y: rb.top + rb.height / 2 - box.top }
        const m = (q.x - p.x) / 2
        d = `M ${p.x} ${p.y} C ${p.x + m} ${p.y}, ${q.x - m} ${q.y}, ${q.x} ${q.y}`
      }
      out.push({ id: e.id, d, color: target ? "#bef264" : accentOf(departments, e.department), to: toKey })
    }
    setLines(out)
  }

  useLayoutEffect(() => {
    if (!open) return
    // the window opens with a scale animation: measured again once it has settled
    const timers = [60, 380, 800].map((ms) => setTimeout(measure, ms))
    const ro = new ResizeObserver(() => measure())
    if (stage.current) ro.observe(stage.current)
    window.addEventListener("resize", measure)
    return () => { timers.forEach(clearTimeout); ro.disconnect(); window.removeEventListener("resize", measure) }
  }) // re-measured on every render: positions follow the chosen team

  const save = async () => {
    if (!goal || state) return
    setState("saving"); setError("")
    try {
      await onMove(employees.map((e) => e.id), goal)
      setState("done")
      setTimeout(onClose, 1100)
    } catch (e: any) {
      setState(""); setError(e?.message || "Erreur lors de l'enregistrement.")
    }
  }

  const counts = (d: string) => employees.filter((e) => e.department === d).length

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o && state !== "saving") onClose() }}>
      <DialogContent showCloseButton={false} className="tb-move">
        <style>{CSS}</style>
        <div className={`mv${state === "done" ? " done" : ""}`}>
          <header className="mv-head">
            <div>
              <p className="tb-eyebrow"><Sparkles />Changer d'équipe</p>
              <DialogTitle className="mv-title">Déplacer {employees.length} employé{employees.length > 1 ? "s" : ""}</DialogTitle>
              <DialogDescription className="mv-sub">Choisissez l'équipe d'arrivée : les liens se branchent dessus.</DialogDescription>
            </div>
            <button type="button" className="mv-x" onClick={onClose} aria-label="Fermer"><X /></button>
          </header>

          <div ref={stage} className={`mv-stage${vertical ? " vert" : ""}`} onAnimationEnd={measure}>
           <div ref={inner} className="mv-inner">
            <svg className="mv-svg" aria-hidden>
              <defs>
                <filter id="mvGlow" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="2.4" result="b" /><feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge></filter>
              </defs>
              {lines.map((l, i) => (
                <g key={l.id} className={target ? "go" : "cur"}>
                  <path d={l.d} style={{ d: `path("${l.d}")`, stroke: l.color } as any} className="mv-wire" filter={target ? "url(#mvGlow)" : undefined} />
                  {target && (
                    <circle r="3.2" fill="#f7fee7" filter="url(#mvGlow)">
                      <animateMotion dur={`${1.4 + (i % 3) * 0.25}s`} repeatCount="indefinite" path={l.d} />
                    </circle>
                  )}
                </g>
              ))}
            </svg>

            <div className="mv-col mv-from">
              {shown.map((e, i) => (
                <div key={e.id} ref={(el) => { if (el) fromRefs.current.set(e.id, el); else fromRefs.current.delete(e.id) }} className="mv-node" style={{ animationDelay: `${120 + i * 45}ms`, ["--acc" as any]: accentOf(departments, e.department) }}>
                  <Ava e={e} size="xs" />
                  <span className="tb-tx"><b>{e.name}</b><small>{e.department}</small></span>
                  <span className="mv-port r" />
                </div>
              ))}
              {rest > 0 && <div className="mv-node more" style={{ animationDelay: `${120 + shown.length * 45}ms` }}><span className="tb-more">+{rest}</span><span className="tb-tx"><b>{rest} autre{rest > 1 ? "s" : ""}</b><small>déplacé{rest > 1 ? "s" : ""} aussi</small></span></div>}
            </div>

            <div className="mv-col mv-to">
              {departments.map((d, i) => (
                <button type="button" key={d} ref={(el) => { if (el) toRefs.current.set(d, el); else toRefs.current.delete(d) }}
                  className={`mv-team${target === d ? " on" : ""}`} style={{ ["--acc" as any]: ACCENTS[i % ACCENTS.length], animationDelay: `${160 + i * 45}ms` }}
                  onClick={() => setTarget(target === d ? "" : d)} disabled={!!state}>
                  <span className="mv-port l" />
                  <span className="mv-dot" />
                  <span className="tb-tx"><b>{d}</b><small>{counts(d) ? `${counts(d)} déjà dedans` : "Équipe"}</small></span>
                  {target === d && <Check className="mv-ok" />}
                </button>
              ))}
              <label ref={(el) => { if (el) toRefs.current.set("__new", el); else toRefs.current.delete("__new") }}
                className={`mv-team new${target === "__new" ? " on" : ""}`} style={{ ["--acc" as any]: "#e9c877", animationDelay: `${160 + departments.length * 45}ms` }}>
                <span className="mv-port l" />
                <Plus className="mv-plus" />
                <input value={custom} maxLength={60} disabled={!!state} onFocus={() => setTarget("__new")} onChange={(e) => { setCustom(e.target.value); setTarget("__new") }} placeholder="Nouvelle équipe…" aria-label="Nom d'une nouvelle équipe" />
              </label>
            </div>
           </div>
          </div>

          {error && <p className="mv-err" role="alert">{error}</p>}
          <footer className="mv-foot">
            <p className="mv-hint">{goal ? (already ? `${already} déjà dans « ${goal} » : ${employees.length - already} changeront d'équipe.` : `${employees.length} employé${employees.length > 1 ? "s" : ""} rejoindront « ${goal} ».`) : "Aucune équipe choisie."}</p>
            <button type="button" className="mv-cancel" onClick={onClose} disabled={state === "saving"}>Annuler</button>
            <button type="button" className="mv-save" onClick={save} disabled={!goal || !!state || already === employees.length}>
              {state === "saving" ? <Loader2 className="spin" /> : state === "done" ? <Check /> : <ArrowRight />}
              {state === "done" ? "C'est fait" : goal ? `Déplacer vers ${goal}` : "Déplacer"}
            </button>
          </footer>
        </div>
      </DialogContent>
    </Dialog>
  )
}

// ------------------------------------------------------------- styles
const CSS = `
.tb{position:relative;border-radius:28px;padding:22px 0 18px;overflow:hidden;color:#eaf5ee;isolation:isolate;
  background:radial-gradient(900px 480px at 0% 0%,rgba(77,140,40,.55),transparent 60%),radial-gradient(800px 500px at 100% 100%,rgba(166,124,46,.42),transparent 60%),linear-gradient(160deg,#0b1d12,#050b08 55%,#0b0a06);
  box-shadow:0 30px 60px -36px rgba(5,30,20,.9);animation:tbIn .7s var(--spring,cubic-bezier(.2,.8,.2,1)) both}
.tb::before{content:"";position:absolute;inset:0;z-index:-1;background-image:radial-gradient(rgba(255,255,255,.07) 1px,transparent 1.4px);background-size:22px 22px;mask-image:linear-gradient(180deg,#000,transparent 95%)}
@keyframes tbIn{from{opacity:0;transform:translateY(14px) scale(.985)}to{opacity:1;transform:none}}
.tb-top{display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:14px;padding:0 24px 18px}
.tb-eyebrow{display:flex;align-items:center;gap:6px;font-size:11px;font-weight:800;letter-spacing:.24em;text-transform:uppercase;color:#d9f99d;margin:0}
.tb-eyebrow svg{width:13px;height:13px}
.tb-top h2{margin:6px 0 0;font-size:clamp(20px,2.4vw,28px);font-weight:800;letter-spacing:-.02em;color:#fff}
.tb-sub{margin:6px 0 0;max-width:640px;font-size:13px;line-height:1.5;color:rgba(234,245,238,.62)}
.tb-legend{display:flex;gap:8px;flex-wrap:wrap}
.tb-legend span{display:flex;align-items:baseline;gap:6px;padding:8px 12px;border-radius:14px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.09);font-size:12px;color:rgba(234,245,238,.7)}
.tb-legend b{font-size:17px;color:#fff}.tb-legend .live b{color:#86efac}
.tb-lanes{display:flex;gap:16px;overflow-x:auto;padding:4px 24px 10px;scroll-snap-type:x mandatory;scroll-padding:24px;scrollbar-width:thin;scrollbar-color:rgba(255,255,255,.2) transparent}
.tb-lane{--acc:#a3e635;flex:0 0 278px;scroll-snap-align:start;display:flex;flex-direction:column;gap:10px;padding:12px;border-radius:22px;background:linear-gradient(180deg,rgba(255,255,255,.055),rgba(255,255,255,.02));border:1px solid rgba(255,255,255,.08);transition:border-color .2s,background .2s,transform .25s var(--spring,ease),box-shadow .25s;animation:tbLane .6s var(--spring,cubic-bezier(.2,.8,.2,1)) both}
@keyframes tbLane{from{opacity:0;transform:translateY(18px)}to{opacity:1;transform:none}}
.tb-lanes.drag .tb-lane{border-style:dashed;border-color:rgba(255,255,255,.18)}
.tb-lane.over{border:1px solid var(--acc)!important;background:linear-gradient(180deg,color-mix(in srgb,var(--acc) 16%,transparent),rgba(255,255,255,.02));box-shadow:0 0 0 4px color-mix(in srgb,var(--acc) 18%,transparent),0 24px 40px -24px var(--acc);transform:translateY(-3px)}
.tb-head{display:flex;align-items:center;gap:10px;padding:4px 4px 6px}
.tb-num{flex:none;display:flex;align-items:center;justify-content:center;width:38px;height:38px;border-radius:12px;font-size:13px;font-weight:800;color:#0b1d12;background:var(--acc);box-shadow:0 8px 22px -10px var(--acc)}
.tb-num svg{width:18px;height:18px}
.tb-ttl{min-width:0;flex:1;display:flex;flex-direction:column}
.tb-ttl b{font-size:15px;font-weight:800;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tb-ttl small{font-size:11.5px;color:rgba(234,245,238,.55)}
.tb-all{flex:none;width:34px;height:34px;border-radius:11px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.05);color:rgba(255,255,255,.75);display:flex;align-items:center;justify-content:center;cursor:pointer;transition:background .15s,color .15s,border-color .15s}
.tb-all:hover{border-color:var(--acc);color:var(--acc)}.tb-all.on{background:var(--acc);color:#0b1d12;border-color:var(--acc)}
.tb-all svg{width:16px;height:16px}
.tb-here{display:flex;align-items:center;justify-content:center;gap:8px;min-height:40px;padding:8px 12px;border-radius:13px;border:1px dashed var(--acc);background:color-mix(in srgb,var(--acc) 12%,transparent);color:#fff;font-size:13px;font-weight:800;cursor:pointer;transition:background .15s,transform .15s;animation:tbPop .45s var(--spring-bouncy,ease) both}
.tb-here:hover:not(:disabled){background:color-mix(in srgb,var(--acc) 24%,transparent);transform:translateY(-1px)}
.tb-here:disabled{opacity:.45;cursor:not-allowed}
.tb-here b{min-width:22px;height:22px;padding:0 6px;border-radius:99px;background:var(--acc);color:#0b1d12;display:inline-flex;align-items:center;justify-content:center;font-size:12px}
.tb-here svg{width:16px;height:16px}
@keyframes tbPop{from{opacity:0;transform:scale(.9)}to{opacity:1;transform:none}}
.tb-nodes{position:relative;display:flex;flex-direction:column;gap:8px;padding:2px 2px 4px 20px;max-height:min(560px,62vh);overflow-y:auto;scrollbar-width:thin;scrollbar-color:rgba(255,255,255,.18) transparent}
.tb-nodes::before{content:"";position:absolute;left:7px;top:0;bottom:20px;width:2px;border-radius:2px;background:repeating-linear-gradient(180deg,var(--acc) 0 6px,transparent 6px 12px);opacity:.55;animation:tbFlow 1.2s linear infinite}
@keyframes tbFlow{to{background-position:0 12px}}
.tb-empty{margin:4px 0;padding:18px 10px;border-radius:14px;border:1px dashed rgba(255,255,255,.14);text-align:center;font-size:12.5px;color:rgba(234,245,238,.45)}
.tb-node{position:relative;display:flex;align-items:center;gap:10px;padding:8px 10px 8px 8px;border-radius:16px;background:rgba(10,22,15,.78);border:1px solid rgba(255,255,255,.09);cursor:pointer;user-select:none;outline:none;transition:border-color .15s,background .15s,transform .2s var(--spring,ease),box-shadow .2s}
.tb-node::before{content:"";position:absolute;left:-13px;top:50%;width:13px;height:2px;background:var(--acc);opacity:.55}
.tb-node:hover{border-color:rgba(255,255,255,.22);transform:translateX(2px)}
.tb-node:focus-visible{box-shadow:0 0 0 3px color-mix(in srgb,var(--acc) 55%,transparent)}
.tb-node.on{border-color:var(--acc);background:linear-gradient(100deg,color-mix(in srgb,var(--acc) 20%,rgba(10,22,15,.9)),rgba(10,22,15,.85));box-shadow:0 0 0 1px var(--acc),0 12px 26px -16px var(--acc)}
.tb-node.off{opacity:.55}
.tb-node.arrived{animation:tbArrive 1.6s var(--spring-bouncy,ease) both}
@keyframes tbArrive{0%{transform:translateX(-26px) scale(.9);opacity:0;box-shadow:0 0 0 0 var(--acc)}35%{opacity:1;transform:none;box-shadow:0 0 0 6px color-mix(in srgb,var(--acc) 35%,transparent)}100%{box-shadow:0 0 0 0 transparent}}
.tb-port{position:absolute;left:-5px;top:50%;width:9px;height:9px;margin-top:-4.5px;border-radius:50%;background:#0b1d12;border:2px solid var(--acc)}
.tb-node.on .tb-port{background:var(--acc)}
.tb-grip{flex:none;width:14px;height:14px;color:rgba(255,255,255,.22);margin-right:-4px}
.tb-ava{position:relative;flex:none;width:38px;height:38px;border-radius:12px;background:linear-gradient(145deg,#12a86a,#0a5c3d);box-shadow:0 0 0 1.5px rgba(233,200,119,.75);display:flex;align-items:center;justify-content:center;color:#fff;font-weight:800;font-size:15px}
.tb-ava img{width:100%;height:100%;object-fit:cover;border-radius:12px}
.tb-ava i{position:absolute;right:-3px;bottom:-3px;width:11px;height:11px;border-radius:50%;background:#22d98f;border:2px solid #0b1d12}
.tb-ava.xs{width:30px;height:30px;border-radius:10px;font-size:12px}.tb-ava.xs img{border-radius:10px}.tb-ava.xs i{width:9px;height:9px}
.tb-tx{min-width:0;flex:1;display:flex;flex-direction:column;text-align:left}
.tb-tx b{font-size:13.5px;font-weight:800;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tb-tx small{font-size:11px;color:rgba(234,245,238,.5);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tb-eye{flex:none;width:30px;height:30px;border-radius:10px;border:0;background:transparent;color:rgba(255,255,255,.4);display:flex;align-items:center;justify-content:center;cursor:pointer;transition:color .15s,background .15s}
.tb-eye:hover{color:#fff;background:rgba(255,255,255,.08)}.tb-eye svg{width:15px;height:15px}
.tb-check{flex:none;width:22px;height:22px;border-radius:8px;border:1.5px solid rgba(255,255,255,.25);display:flex;align-items:center;justify-content:center;color:transparent;transition:all .18s var(--spring-bouncy,ease)}
.tb-check svg{width:14px;height:14px;stroke-width:3}
.tb-node.on .tb-check{background:var(--acc);border-color:var(--acc);color:#0b1d12;transform:scale(1.08)}
.tb-new{border-style:dashed;border-color:rgba(233,200,119,.35)}
.tb-in{height:42px;border-radius:13px;border:1px solid rgba(255,255,255,.14);background:rgba(0,0,0,.25);color:#fff;padding:0 12px;font-size:14px;font-weight:600;outline:none}
.tb-in:focus{border-color:#e9c877;box-shadow:0 0 0 3px rgba(233,200,119,.2)}
.spin{animation:tbSpin 1s linear infinite}@keyframes tbSpin{to{transform:rotate(360deg)}}
@media (max-width:639px){
  .tb{border-radius:22px;padding-top:18px}
  .tb-top{padding:0 16px 14px}.tb-lanes{padding:4px 16px 10px;scroll-padding:16px;gap:12px}
  .tb-lane{flex-basis:min(84vw,320px)}
  .tb-nodes{max-height:56vh}
  .tb-grip{display:none}
}

/* selection dock */
.tb-dock{position:fixed;z-index:70;left:50%;bottom:max(18px,env(safe-area-inset-bottom));transform:translateX(-50%);display:flex;align-items:center;gap:10px;padding:8px 8px 8px 12px;border-radius:22px;color:#fff;
  background:linear-gradient(120deg,rgba(11,29,18,.94),rgba(5,11,8,.94));backdrop-filter:blur(14px);border:1px solid rgba(255,255,255,.12);box-shadow:0 24px 50px -18px rgba(0,0,0,.6),0 0 0 1px rgba(163,230,53,.12);
  animation:tbDock .55s var(--spring-bouncy,cubic-bezier(.2,.8,.2,1)) both;max-width:calc(100vw - 24px)}
@keyframes tbDock{from{opacity:0;transform:translate(-50%,40px) scale(.9)}to{opacity:1;transform:translate(-50%,0)}}
.tb-stack{display:flex;padding-left:6px}.tb-stack>*{margin-left:-8px;box-shadow:0 0 0 2px #0b1d12,0 0 0 3.5px rgba(233,200,119,.7)}
.tb-more{display:inline-flex;align-items:center;justify-content:center;min-width:30px;height:30px;padding:0 6px;border-radius:10px;background:#e9c877;color:#0b1d12;font-size:11.5px;font-weight:800}
.tb-cnt{margin:0 4px;display:flex;flex-direction:column;line-height:1.1}.tb-cnt b{font-size:18px}.tb-cnt span{font-size:11px;color:rgba(255,255,255,.6)}
.tb-dock button{display:inline-flex;align-items:center;justify-content:center;gap:7px;height:42px;padding:0 14px;border-radius:14px;border:0;font-size:13.5px;font-weight:800;cursor:pointer;white-space:nowrap;transition:transform .15s,background .15s}
.tb-dock button:active{transform:scale(.97)}.tb-dock button svg{width:17px;height:17px}
.tb-ghost{background:rgba(255,255,255,.08);color:#fff}.tb-ghost:hover{background:rgba(255,255,255,.14)}
.tb-go{background:linear-gradient(135deg,#bef264,#65a30d);color:#0b1d12;box-shadow:0 10px 24px -12px #a3e635}
.tb-x{width:42px;padding:0!important;background:transparent;color:rgba(255,255,255,.65)}.tb-x:hover{background:rgba(255,255,255,.08);color:#fff}
@media (max-width:639px){.tb-dock{left:10px;right:10px;transform:none;gap:6px;padding:7px;animation-name:tbDockM}.tb-stack{display:none}.tb-dock .tb-go{flex:1;min-width:0;padding:0 10px}.tb-dock .tb-ghost{width:42px;padding:0}.hide-xs{display:none}.tb-cnt{margin:0 2px 0 6px}}
@keyframes tbDockM{from{opacity:0;transform:translateY(40px)}to{opacity:1;transform:none}}

/* move dialog */
[data-slot="dialog-content"].tb-move{display:block!important;width:min(980px,96vw)!important;max-width:96vw!important;padding:0!important;border:0!important;border-radius:28px!important;overflow:hidden;color:#eaf5ee;
  background:radial-gradient(700px 420px at 0% 0%,rgba(77,140,40,.5),transparent 60%),radial-gradient(700px 420px at 100% 100%,rgba(166,124,46,.4),transparent 60%),linear-gradient(160deg,#0b1d12,#050b08 55%,#0b0a06)!important;box-shadow:0 40px 90px -30px rgba(0,0,0,.8)!important}
.mv{position:relative;display:flex;flex-direction:column;max-height:92dvh}
.mv::before{content:"";position:absolute;inset:0;pointer-events:none;background-image:radial-gradient(rgba(255,255,255,.07) 1px,transparent 1.4px);background-size:22px 22px;mask-image:linear-gradient(180deg,#000,transparent)}
.mv-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;padding:22px 24px 6px}
.mv-title{margin:6px 0 0;font-size:clamp(20px,2.6vw,26px);font-weight:800;color:#fff;letter-spacing:-.02em}
.mv-sub{margin:4px 0 0;font-size:13px;color:rgba(234,245,238,.6)}
.mv-x{flex:none;width:38px;height:38px;border-radius:12px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.05);color:#fff;display:flex;align-items:center;justify-content:center;cursor:pointer}.mv-x svg{width:18px;height:18px}
.mv-stage{position:relative;padding:18px 24px 12px;overflow-y:auto;min-height:0;scrollbar-width:thin;scrollbar-color:rgba(255,255,255,.2) transparent}
.mv-inner{position:relative;display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:clamp(60px,12vw,170px)}
.mv-svg{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;overflow:visible}
.mv-wire{fill:none;stroke-width:2;stroke-linecap:round;transition:d .65s var(--spring,cubic-bezier(.2,.8,.2,1)),stroke .4s,opacity .3s}
.cur .mv-wire{stroke-dasharray:5 6;opacity:.55;animation:mvDash 1.4s linear infinite}
.go .mv-wire{stroke-width:2.4;stroke-dasharray:10 7;opacity:.95;animation:mvDash .7s linear infinite}
@keyframes mvDash{to{stroke-dashoffset:-22}}
.mv.done .mv-wire{stroke-dasharray:none;animation:none;stroke:#bef264!important}
.mv-col{position:relative;display:flex;flex-direction:column;gap:9px;justify-content:center}
.mv-node,.mv-team{--acc:#a3e635;position:relative;display:flex;align-items:center;gap:10px;min-height:46px;padding:8px 12px 8px 9px;border-radius:16px;background:rgba(10,22,15,.82);border:1px solid rgba(255,255,255,.1);animation:mvIn .55s var(--spring,cubic-bezier(.2,.8,.2,1)) both}
@keyframes mvIn{from{opacity:0;transform:translateY(10px) scale(.96)}to{opacity:1;transform:none}}
.mv-node{border-left:3px solid var(--acc)}
.mv-node.more{border-left-color:#e9c877}
.mv-port{position:absolute;top:50%;width:10px;height:10px;margin-top:-5px;border-radius:50%;background:#0b1d12;border:2px solid var(--acc)}
.mv-port.r{right:-6px}.mv-port.l{left:-6px}
.mv-team{width:100%;text-align:left;color:inherit;font:inherit;cursor:pointer;transition:border-color .2s,background .2s,transform .25s var(--spring-bouncy,ease),box-shadow .25s}
.mv-team:hover:not(:disabled){border-color:color-mix(in srgb,var(--acc) 60%,transparent);transform:translateX(3px)}
.mv-team.on{border-color:var(--acc);background:linear-gradient(100deg,color-mix(in srgb,var(--acc) 24%,rgba(10,22,15,.9)),rgba(10,22,15,.85));box-shadow:0 0 0 1px var(--acc),0 18px 36px -18px var(--acc);transform:translateX(4px) scale(1.02)}
.mv-team.on .mv-port{background:var(--acc);box-shadow:0 0 12px var(--acc)}
.mv-dot{flex:none;width:30px;height:30px;border-radius:10px;background:var(--acc);box-shadow:0 8px 18px -8px var(--acc)}
.mv-ok{flex:none;width:20px;height:20px;color:var(--acc);animation:tbPop .4s var(--spring-bouncy,ease) both}
.mv-team.new{cursor:text}.mv-plus{flex:none;width:30px;height:30px;padding:6px;border-radius:10px;background:rgba(233,200,119,.16);color:#e9c877}
.mv-team.new input{flex:1;min-width:0;height:34px;border:0;background:transparent;color:#fff;font-size:14px;font-weight:700;outline:none}
.mv-team.new input::placeholder{color:rgba(255,255,255,.4)}
.mv.done .mv-team.on{animation:mvDone .8s var(--spring-bouncy,ease)}
@keyframes mvDone{40%{transform:translateX(4px) scale(1.07);box-shadow:0 0 0 8px color-mix(in srgb,var(--acc) 30%,transparent)}}
.mv-err{margin:0 24px;padding:10px 12px;border-radius:12px;background:rgba(244,63,94,.14);color:#fecdd3;font-size:13px;font-weight:600}
.mv-foot{display:flex;flex-wrap:wrap;align-items:center;gap:10px;padding:14px 24px 22px;border-top:1px solid rgba(255,255,255,.07)}
.mv-hint{flex:1;min-width:200px;margin:0;font-size:13px;color:rgba(234,245,238,.65)}
.mv-foot button{display:inline-flex;align-items:center;justify-content:center;gap:8px;height:46px;padding:0 18px;border-radius:15px;border:0;font-size:14px;font-weight:800;cursor:pointer;transition:transform .15s,opacity .15s}
.mv-foot button:disabled{opacity:.45;cursor:not-allowed}.mv-foot button svg{width:18px;height:18px}
.mv-cancel{background:rgba(255,255,255,.08);color:#fff}
.mv-save{background:linear-gradient(135deg,#bef264,#65a30d);color:#0b1d12;box-shadow:0 12px 26px -12px #a3e635;max-width:100%}
.mv-save:not(:disabled):hover{transform:translateY(-1px)}
.mv-stage.vert .mv-inner{grid-template-columns:1fr;gap:56px}
.mv-stage.vert .mv-from{flex-direction:row;flex-wrap:wrap;justify-content:center}
.mv-stage.vert .mv-from .mv-node{flex:0 1 auto;max-width:46%;min-height:44px;padding:6px 10px 6px 7px;border-left-width:1px;border-bottom:3px solid var(--acc)}
.mv-stage.vert .mv-from .mv-node small{display:none}
.mv-stage.vert .mv-to{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.mv-stage.vert .mv-port.r{right:auto;left:50%;top:auto;bottom:-6px;margin:0 0 0 -5px}
.mv-stage.vert .mv-port.l{left:50%;top:-6px;margin:0 0 0 -5px}
.mv-stage.vert .mv-team.new{grid-column:1/-1}
@media (max-width:639px){
  .mv-head{padding:18px 16px 4px}.mv-stage{padding:14px 16px 10px}.mv-foot{padding:12px 16px 18px}
  .mv-foot .mv-save{flex:1}.mv-hint{flex-basis:100%}
}
@media (prefers-reduced-motion:reduce){.tb,.tb-lane,.tb-here,.tb-node.arrived,.tb-dock,.mv-node,.mv-team,.tb-nodes::before,.cur .mv-wire,.go .mv-wire{animation:none!important}.mv-wire{transition:none}}
`
