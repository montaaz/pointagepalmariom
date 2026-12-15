"use client"

import { useEffect, useState } from "react"
import { AlarmClock, BadgeDollarSign, CalendarClock, ChefHat, Hourglass, Moon, RotateCcw, Save, UserX } from "lucide-react"
import { askConfirm, notify } from "@/components/nice-dialogs"

type Rules = {
  fine: { on: boolean; afterMinutes: number; amount: number }
  tolerance: { on: boolean; minutes: number }
  autoAbsence: { on: boolean; afterMinutes: number }
  night: { on: boolean; marginHours: number }
  chef: { on: boolean }
  legacyModes: { on: boolean }
}

const same = (a: any, b: any) => JSON.stringify(a) === JSON.stringify(b)

function Num({ value, onChange, min, max, step = 1, unit, disabled }: { value: number; onChange: (n: number) => void; min: number; max: number; step?: number; unit: string; disabled?: boolean }) {
  // The text being typed is kept as text, so the field can be emptied before a new number is typed.
  const [draft, setDraft] = useState(String(value))
  useEffect(() => { if (Number(draft) !== value) setDraft(String(value)) }, [value]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <label className="pr-num">
      <input type="number" inputMode="decimal" min={min} max={max} step={step} value={draft} disabled={disabled}
        onChange={(e) => { setDraft(e.target.value); const n = Number(e.target.value); onChange(e.target.value === "" || !Number.isFinite(n) ? 0 : Math.min(max, Math.max(min, n))) }}
        onBlur={() => setDraft(String(value))} />
      <span>{unit}</span>
    </label>
  )
}

function Row({ icon, title, on, onToggle, text, children, locked }: { icon: React.ReactNode; title: string; on: boolean; onToggle: (v: boolean) => void; text: React.ReactNode; children?: React.ReactNode; locked?: boolean }) {
  return (
    <div className={`pr-row${on ? " on" : ""}`}>
      <div className="pr-ico">{icon}</div>
      <div className="pr-body">
        <div className="pr-line">
          <p className="pr-name">{title}</p>
          <span className={`pr-state${on ? " on" : ""}`}>{on ? "Activée" : "Désactivée"}</span>
          <button type="button" role="switch" aria-checked={on} aria-label={title} disabled={locked} className={`pr-sw${on ? " on" : ""}`} onClick={() => onToggle(!on)}><i /></button>
        </div>
        <p className="pr-text">{text}</p>
        {children && <div className={`pr-fields${on ? "" : " off"}`}>{children}</div>}
      </div>
    </div>
  )
}

/** Paramètres → Règles de pointage: each rule can be switched on or off and adjusted. */
export function PointageRules() {
  const [rules, setRules] = useState<Rules | null>(null)
  const [saved, setSaved] = useState<Rules | null>(null)
  const [defaults, setDefaults] = useState<Rules | null>(null)
  const [canEdit, setCanEdit] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  useEffect(() => {
    fetch("/api/admin/espace/pointage/rules", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => { if (d?.ok) { setRules(d.rules); setSaved(d.rules); setDefaults(d.defaults); setCanEdit(!!d.canEdit) } else setError(d?.error || "Lecture impossible.") })
      .catch(() => setError("Lecture impossible."))
  }, [])

  if (error) return <div className="pr"><style>{CSS}</style><p className="pr-err">{error}</p></div>
  if (!rules) return <div className="pr"><style>{CSS}</style><p className="pr-wait">Lecture des règles…</p></div>

  const set = <K extends keyof Rules>(k: K, patch: Partial<Rules[K]>) => setRules({ ...rules, [k]: { ...rules[k], ...patch } })
  const dirty = !same(rules, saved)

  const save = async () => {
    setBusy(true)
    try {
      const r = await fetch("/api/admin/espace/pointage/rules", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ rules }) })
      const d = await r.json()
      if (!d?.ok) { notify(d?.error || "Enregistrement impossible."); return }
      setRules(d.rules); setSaved(d.rules)
      notify("Règles enregistrées. Elles s'appliquent aux journées calculées à partir de maintenant.")
    } catch { notify("Enregistrement impossible.") } finally { setBusy(false) }
  }
  const reset = async () => {
    if (!defaults) return
    if (await askConfirm("Remettre toutes les règles à leurs valeurs d'origine ? Rien n'est enregistré tant que vous n'appuyez pas sur « Enregistrer ».")) setRules(defaults)
  }

  return (
    <div className="pr">
      <style>{CSS}</style>
      <div className="pr-head">
        <div>
          <p className="pr-eye">Pointage</p>
          <h3 className="pr-title">Règles de pointage</h3>
          <p className="pr-sub">Activez, désactivez ou réglez chaque règle du calcul des retards, des absences et des amendes. {canEdit ? "" : "Seul l'administrateur peut les modifier."}</p>
        </div>
      </div>

      <div className="pr-list">
        <Row locked={!canEdit} icon={<BadgeDollarSign />} title="Amende automatique pour retard" on={rules.fine.on} onToggle={(v) => set("fine", { on: v })}
          text={rules.fine.on
            ? <>Un retard de plus de <b>{rules.fine.afterMinutes} min</b> ajoute une amende de <b>{rules.fine.amount} DT</b> ce jour-là, retirée de la paie.</>
            : <>Aucune amende n'est ajoutée automatiquement. Les amendes saisies à la main restent possibles.</>}>
          <div className="pr-f"><span>À partir d'un retard de plus de</span><Num value={rules.fine.afterMinutes} onChange={(n) => set("fine", { afterMinutes: n })} min={0} max={600} unit="min" disabled={!canEdit || !rules.fine.on} /></div>
          <div className="pr-f"><span>Montant de l'amende</span><Num value={rules.fine.amount} onChange={(n) => set("fine", { amount: n })} min={0} max={10000} step={0.5} unit="DT" disabled={!canEdit || !rules.fine.on} /></div>
        </Row>

        <Row locked={!canEdit} icon={<Hourglass />} title="Tolérance de retard" on={rules.tolerance.on} onToggle={(v) => set("tolerance", { on: v })}
          text={rules.tolerance.on
            ? <>Un retard de <b>{rules.tolerance.minutes} min</b> ou moins n'est pas compté du tout.</>
            : <>Chaque minute de retard est comptée, dès la première.</>}>
          <div className="pr-f"><span>Minutes pardonnées</span><Num value={rules.tolerance.minutes} onChange={(n) => set("tolerance", { minutes: n })} min={0} max={120} unit="min" disabled={!canEdit || !rules.tolerance.on} /></div>
        </Row>

        <Row locked={!canEdit} icon={<UserX />} title="Absence automatique" on={rules.autoAbsence.on} onToggle={(v) => set("autoAbsence", { on: v })}
          text={rules.autoAbsence.on
            ? <>Sans pointage <b>{rules.autoAbsence.afterMinutes} min</b> après l'heure d'entrée prévue, la journée est notée « Absence injustifiée ».</>
            : <>Une journée sans pointage n'est jamais notée absente toute seule : les absences se saisissent à la main.</>}>
          <div className="pr-f"><span>Délai après l'heure d'entrée</span><Num value={rules.autoAbsence.afterMinutes} onChange={(n) => set("autoAbsence", { afterMinutes: n })} min={0} max={720} unit="min" disabled={!canEdit || !rules.autoAbsence.on} /></div>
        </Row>

        <Row locked={!canEdit} icon={<Moon />} title="Postes de nuit" on={rules.night.on} onToggle={(v) => set("night", { on: v })}
          text={rules.night.on
            ? <>Pour un poste qui passe minuit (par exemple 19:30 → 07:30), la sortie du lendemain matin est rattachée à la nuit, jusqu'à <b>{rules.night.marginHours < 1 ? `${Math.round(rules.night.marginHours * 60)} min` : `${String(rules.night.marginHours).replace(".", ",")} h`}</b> après l'heure de sortie.</>
            : <>Chaque journée s'arrête à 04:00 : la sortie d'un poste de nuit est lue comme une entrée du lendemain.</>}>
          <div className="pr-f"><span>Marge avant l'entrée et après la sortie</span><Num value={rules.night.marginHours} onChange={(n) => set("night", { marginHours: n })} min={0.5} max={8} step={0.5} unit="h" disabled={!canEdit || !rules.night.on} /></div>
        </Row>

        <Row locked={!canEdit} icon={<CalendarClock />} title="Anciens modes dans le Calendrier" on={rules.legacyModes.on} onToggle={(v) => set("legacyModes", { on: v })}
          text={rules.legacyModes.on
            ? <>Le Calendrier propose encore les modes « Normal » (matin 07:00 / soir 16:00) et « Coupure » (4 pointages par jour).</>
            : <>Le Calendrier ne propose plus de choix de mode : les heures viennent du planning, jour par jour.</>} />

        <Row locked={!canEdit} icon={<ChefHat />} title="Règle spéciale de l'équipe « Chef_Cuisine »" on={rules.chef.on} onToggle={(v) => set("chef", { on: v })}
          text={rules.chef.on
            ? <>Une équipe portant exactement ce nom est contrôlée sur deux services fixes, à 11:00 et à 19:00.</>
            : <>Cette équipe est calculée comme toutes les autres, d'après son planning.</>} />
      </div>

      {canEdit && (
        <div className="pr-foot">
          <p className="pr-hint"><AlarmClock />Les changements s'appliquent aux journées calculées après l'enregistrement (aujourd'hui et hier). Les journées plus anciennes ne sont pas recalculées.</p>
          <div className="pr-btns">
            <button type="button" className="pr-ghost" onClick={reset} disabled={busy || same(rules, defaults)}><RotateCcw />Valeurs d'origine</button>
            <button type="button" className="pr-save" onClick={save} disabled={busy || !dirty}><Save />{busy ? "Enregistrement…" : dirty ? "Enregistrer" : "Enregistré"}</button>
          </div>
        </div>
      )}
    </div>
  )
}

const CSS = `
.pr{border:1px solid #cfe3d8;border-radius:20px;background:#fff;box-shadow:0 10px 30px -22px #0b5a3c;overflow:hidden}
.pr-wait,.pr-err{padding:22px;color:#4d665d;font-size:14px}.pr-err{color:#b3261e}
.pr-head{padding:22px 24px;background:linear-gradient(135deg,#04261a,#0b5a3c 60%,#0f7a50);color:#fff}
.pr-eye{font-size:11px;font-weight:800;letter-spacing:.16em;text-transform:uppercase;color:#e9c877;margin:0}
.pr-title{font-size:22px;font-weight:800;margin:4px 0 0;color:#fff}
.pr-sub{font-size:14px;line-height:1.5;color:#cfe9dc;margin:6px 0 0;max-width:640px}
.pr-list{padding:8px 16px}
.pr-row{display:flex;gap:14px;padding:18px 8px;border-bottom:1px solid #e9f2ed}
.pr-row:last-child{border-bottom:0}
.pr-ico{flex:none;width:44px;height:44px;border-radius:14px;display:grid;place-items:center;background:#f1f4f3;color:#8a9a94}
.pr-row.on .pr-ico{background:linear-gradient(135deg,#f0d58c,#c9a03d);color:#04261a}
.pr-ico svg{width:21px;height:21px}
.pr-body{flex:1;min-width:0}
.pr-line{display:flex;align-items:center;gap:10px}
.pr-name{font-size:16px;font-weight:800;color:#12332a;margin:0;flex:1;min-width:0}
.pr-state{font-size:11px;font-weight:800;padding:3px 10px;border-radius:99px;background:#eef1f0;color:#6b7a75;white-space:nowrap}
.pr-state.on{background:#d9f5e6;color:#0a6a45}
.pr-sw{flex:none;width:50px;height:30px;border-radius:99px;border:0;background:#cdd6d2;position:relative;cursor:pointer;transition:background .18s}
.pr-sw i{position:absolute;top:3px;left:3px;width:24px;height:24px;border-radius:50%;background:#fff;box-shadow:0 2px 5px rgba(0,0,0,.25);transition:transform .18s}
.pr-sw.on{background:linear-gradient(135deg,#12a86a,#0a6a45)}.pr-sw.on i{transform:translateX(20px)}
.pr-sw:disabled{opacity:.55;cursor:not-allowed}
.pr-sw:focus-visible{outline:3px solid #e9c877;outline-offset:2px}
.pr-text{font-size:14px;line-height:1.55;color:#4d665d;margin:6px 0 0}.pr-text b{color:#12332a}
.pr-fields{display:flex;flex-wrap:wrap;gap:10px 22px;margin-top:12px}
.pr-fields.off{opacity:.45}
.pr-f{display:flex;align-items:center;gap:10px;font-size:13.5px;font-weight:600;color:#12332a}
.pr-num{display:inline-flex;align-items:center;border:1px solid #cfe3d8;border-radius:12px;background:#fff;overflow:hidden;height:42px}
.pr-num:focus-within{border-color:#0f7a50;box-shadow:0 0 0 3px #d9f5e6}
.pr-num input{width:74px;height:100%;border:0;outline:0;padding:0 4px 0 12px;font-size:15px;font-weight:800;color:#12332a;background:transparent;-moz-appearance:textfield}
.pr-num input,.pr-num input:focus{border:0!important;box-shadow:none!important;outline:0!important;border-radius:0!important}
.pr-num input::-webkit-outer-spin-button,.pr-num input::-webkit-inner-spin-button{-webkit-appearance:none;margin:0}
.pr-num span{padding:0 12px 0 4px;font-size:12.5px;font-weight:800;color:#b08a2e}
.pr-foot{display:flex;gap:14px;align-items:center;justify-content:space-between;flex-wrap:wrap;padding:16px 24px;background:#f6fbf8;border-top:1px solid #e3efe8;position:sticky;bottom:0}
.pr-hint{display:flex;gap:8px;align-items:flex-start;font-size:12.5px;line-height:1.45;color:#4d665d;margin:0;flex:1;min-width:220px}
.pr-hint svg{width:16px;height:16px;flex:none;margin-top:1px;color:#b08a2e}
.pr-btns{display:flex;gap:10px}
.pr-ghost,.pr-save{display:inline-flex;align-items:center;gap:8px;height:44px;padding:0 18px;border-radius:13px;font-size:14.5px;font-weight:800;cursor:pointer;white-space:nowrap}
.pr-ghost{border:1px solid #cfe3d8;background:#fff;color:#12332a}
.pr-save{border:0;color:#fff;background:linear-gradient(135deg,#12a86a,#0a6a45);box-shadow:0 8px 18px -10px #0a6a45}
.pr-ghost svg,.pr-save svg{width:17px;height:17px}
.pr-ghost:disabled,.pr-save:disabled{opacity:.5;cursor:default;box-shadow:none}
@media (max-width:639px){
.pr-head{padding:18px}.pr-list{padding:4px 10px}.pr-row{gap:10px;padding:16px 4px}.pr-ico{width:38px;height:38px;border-radius:12px}
.pr-state{display:none}.pr-name{font-size:15px}.pr-f{width:100%;justify-content:space-between}
.pr-foot{padding:12px 14px}.pr-btns{width:100%}.pr-btns>*{flex:1;justify-content:center;padding:0 10px}
}
`
