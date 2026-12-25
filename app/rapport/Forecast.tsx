"use client"

/**
 * PRÉVISION DE PAIE — second version, made to be read at a glance:
 * one line per employee (a month bar with four colours, one sentence, the amount),
 * the week-by-week story on click, the salary typed straight in the line,
 * and the calculation rules written as plain questions. Styles live in the CSS string below.
 */
import { matchPerson, usePeopleIndex } from "@/lib/people-search"
import { NiceDate } from "@/components/ui/nice-picker"
import { NiceSelect } from "@/components/ui/nice-select"
import { Fragment, useEffect, useMemo, useRef, useState } from "react"
import { useForecast } from "@/lib/use-forecast"
import { AlertTriangle, Ban, Briefcase, CalendarClock, CalendarPlus, Check, ChevronDown, Coffee, HeartPulse, Loader2, Palmtree, Pencil, RotateCcw, Search, ShieldAlert, SlidersHorizontal, X } from "lucide-react"

const dtRaw = (n: number) => `${Number(n || 0).toLocaleString("fr-FR", { minimumFractionDigits: 3, maximumFractionDigits: 3 })} DT`
const fr = (d: string) => d.split("-").reverse().join("/")
const pl = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`
const MONTHS_FULL = ["Janvier", "Février", "Mars", "Avril", "Mai", "Juin", "Juillet", "Août", "Septembre", "Octobre", "Novembre", "Décembre"]
const MON = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."]
const dnum = (d: string) => Number(d.slice(8))
const mondayOf = (d: string) => { const t = new Date(`${d}T12:00:00`); t.setDate(t.getDate() - ((t.getDay() + 6) % 7)); return t.toISOString().slice(0, 10) }

export default function Forecast({ month }: { month: string }) {
  const [data, setData] = useState<any>(null), [denied, setDenied] = useState(false), [error, setError] = useState("")
  const [team, setTeam] = useState("all"), [q, setQ] = useState(""), [only, setOnly] = useState(false), [open, setOpen] = useState<number | null>(null)
  const [rules, setRules] = useState<any>(null), [showRules, setShowRules] = useState(false)
  const [edit, setEdit] = useState<any>(null), [busy, setBusy] = useState(false), [msg, setMsg] = useState("")
  const showRulesRef = useRef(false); showRulesRef.current = showRules
  const [typed, setTyped] = useState<Record<number, string>>({})
  const [sel, setSel] = useState<string[]>([]), [anchor, setAnchor] = useState<string | null>(null)
  useEffect(() => { setSel([]); setAnchor(null) }, [open, month])
  const pickDay = (r: any, date: string, shift: boolean) => {
    if (shift && anchor) { const [a, b] = anchor < date ? [anchor, date] : [date, anchor]; setSel(Array.from(new Set([...sel, ...r.days.map((d: any) => d.date).filter((x: string) => x >= a && x <= b)]))) }
    else { setSel(sel.includes(date) ? sel.filter((x) => x !== date) : [...sel, date]); setAnchor(date) }
  }
  const setDays = async (r: any, code: string | null) => {
    if (!sel.length) return
    const n = sel.length
    if (await post("forecast/days", { userId: r.id, month, days: Object.fromEntries(sel.map((d) => [d, code])) }, code ? `${pl(n, "jour corrigé", "jours corrigés")} pour ${r.name}.` : `${pl(n, "jour remis", "jours remis")} en automatique pour ${r.name}.`)) { setSel([]); setAnchor(null) }
  }
  /** « + Solde congé »: each chosen day adds one day to the employee's leave balance; chosen again, it is taken back. */
  const allCredited = (r: any) => sel.length > 0 && sel.every((d) => (r.credits || []).includes(d))
  const creditDays = async (r: any) => {
    if (!sel.length) return
    const off = allCredited(r), dates = off ? sel : sel.filter((d) => !(r.credits || []).includes(d))
    if (await post("forecast/credit", { userId: r.id, dates, on: !off }, off ? `${pl(dates.length, "jour retiré", "jours retirés")} du solde congé de ${r.name}.` : `${pl(dates.length, "jour ajouté", "jours ajoutés")} au solde congé de ${r.name}.`)) { setSel([]); setAnchor(null) }
  }
  const [soldeEdit, setSoldeEdit] = useState<{ id: number; v: string } | null>(null)
  const saveSolde = async (r: any) => {
    if (!soldeEdit) return
    if (await post("forecast/solde", { userId: r.id, days: soldeEdit.v }, `Solde congé de ${r.name} mis à jour.`)) setSoldeEdit(null)
  }
  const pickMany = (dates: string[]) => { if (!dates.length) return; setSel(dates.every((d) => sel.includes(d)) ? sel.filter((d) => !dates.includes(d)) : Array.from(new Set([...sel, ...dates]))) }
  const dayIcon = (d: any) => (("TP".includes(d.code) ? <Briefcase size={14} /> : d.code === "E" ? <CalendarClock size={14} /> : "Rr".includes(d.code) ? <Coffee size={14} /> : d.code === "A" ? <X size={14} /> : d.code === "M" ? <Ban size={14} /> : d.code === "S" ? <HeartPulse size={14} /> : "CN".includes(d.code) ? <Palmtree size={14} /> : null))
  /** The month cut in Monday→Sunday rows; a slot is empty when the day belongs to another month. */
  const weekRows = (r: any) => {
    const out: (any | null)[][] = []
    for (const d of r.days) { const i = (new Date(`${d.date}T12:00:00`).getDay() + 6) % 7; if (!out.length || i === 0) out.push(Array(7).fill(null)); out[out.length - 1][i] = d }
    return out
  }
  const dayWord = (d: any) => ({ T: "Travail", P: "Travail", E: "Estimé", R: "Repos", r: "Repos", C: "Congé", S: "Maladie", N: "Sans solde", J: "Justifiée", A: "Absence", M: "Mise à pied", "-": "—" } as any)[d.code]
  const dayClass = (d: any) => (d.code === "T" ? "f" : d.code === "P" ? "p" : d.code === "E" ? "e" : d.code === "R" ? "r" : d.code === "r" ? "ru" : d.code === "A" ? "a" : d.code === "M" ? "m" : d.code === "C" ? "c" : d.code === "S" ? "s" : d.code === "-" ? "x" : "u")

  const live = useForecast(month)
  const load = live.refresh
  useEffect(() => { setData(live.data); if (live.data) setRules((r: any) => r && showRulesRef.current ? r : live.data.rules) }, [live.data])
  useEffect(() => { setDenied(live.denied) }, [live.denied])
  useEffect(() => { if (live.error && !live.data) setError(live.error) }, [live.error, live.data])
  useEffect(() => { setOpen(null); setTyped({}) }, [month])

  const isAdmin = data?.admin?.role === "admin"
  // A manager who is not allowed to see the salaries gets the days only: the server sends no amount.
  const hide = !!data?.hideMoney
  const dt = (n: number) => hide ? "••••••" : dtRaw(n)
  const R = data?.rules
  const paidCodes = `TPERC${R?.sickPaid ? "S" : ""}${R?.justifiedPaid ? "J" : ""}`
  const teams = useMemo(() => Array.from(new Set((data?.rows || []).map((r: any) => r.department))).filter(Boolean) as string[], [data])
  const missing = (data?.rows || []).filter((r: any) => !r.salary).length
  const people = usePeopleIndex()
  const rows = useMemo(() => (data?.rows || []).filter((r: any) => (team === "all" || r.department === team) && (!only || !r.salary) && matchPerson(q, people, r.id, r.name, r.department)), [data, team, q, people, only])
  const sum = (k: string) => rows.reduce((a: number, r: any) => a + Number(r[k] || 0), 0)
  const withSalary = rows.filter((r: any) => r.salary > 0).length
  const estimated = sum("estimated")

  const post = async (path: string, body: any, done: string) => {
    setBusy(true); setError("")
    try {
      const r = await fetch(`/api/admin/espace/${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
      const d = await r.json().catch(() => null)
      if (!d?.ok) { setError(d?.message || "Enregistrement impossible."); return false }
      await load(); setMsg(done); setTimeout(() => setMsg(""), 4000); return true
    } finally { setBusy(false) }
  }
  const toNum = (v: any) => Number(String(v).replace(/\s/g, "").replace(",", "."))
  /** Salary typed straight in the line: the employee's correction of the month is sent back unchanged. */
  const saveSalary = async (r: any) => {
    const v = typed[r.id]
    if (v === undefined || v.trim() === "" || toNum(v) === r.salary) { setTyped(({ [r.id]: _, ...rest }) => rest); return }
    if (Number.isNaN(toNum(v)) || toNum(v) < 0) { setError(`Le salaire saisi pour ${r.name} n'est pas un nombre.`); return }
    if (await post("forecast/adjust", { userId: r.id, month, salary: toNum(v), start: r.start, amount: r.adjust, note: r.note }, `Salaire de ${r.name} enregistré.`)) setTyped(({ [r.id]: _, ...rest }) => rest)
  }
  const saveEdit = async () => {
    const amount = edit.amount === "" ? 0 : toNum(edit.amount)
    if (Number.isNaN(amount)) { setError("Le montant n'est pas un nombre."); return }
    const body: any = { userId: edit.id, month, start: edit.start || null, amount, note: edit.note }
    if (isAdmin && String(edit.salary) !== String(edit.salary0) && edit.salary !== "") body.salary = toNum(edit.salary)
    if (await post("forecast/adjust", body, `Prévision de ${edit.name} mise à jour.`)) setEdit(null)
  }
  const set = (k: string, v: any) => setRules((r: any) => ({ ...r, [k]: v }))
  const dirty = data && rules && JSON.stringify(rules) !== JSON.stringify(data.rules)

  const seg = (d: any) => (d.code === "A" ? "a" : !paidCodes.includes(d.code) ? "n" : d.date <= data.today ? "f" : d.code === "E" ? "e" : "p")

  if (denied) return <div className="pv"><style>{CSS}</style><div className="pv-empty"><ShieldAlert size={36} /><h2>Reconnexion nécessaire</h2><p>Déconnectez-vous puis reconnectez-vous pour ouvrir cette page.</p></div></div>
  if (!data) return <div className="pv"><style>{CSS}</style>{error ? <div className="pv-msg bad"><AlertTriangle size={18} /><span>{error}</span></div> : <div className="pv-load"><Loader2 className="animate-spin" size={30} /></div>}</div>

  return (
    <div className="pv">
      <style>{CSS}</style>

      <div className="pv-top">
        <div className="pv-hero">
          <span>À verser à la fin du mois</span>
          <b>{dt(sum("net"))}</b>
          <i>{withSalary === rows.length ? `pour ${pl(rows.length, "employé", "employés")}` : `pour ${pl(withSalary, "employé", "employés")} sur ${rows.length} · ${pl(rows.length - withSalary, "salaire reste", "salaires restent")} à saisir`}</i>
        </div>
        <div className="pv-side">
          <p><span>Déjà gagné à ce jour</span><b>{dt(sum("earned"))}</b></p>
          <p><span>Retenu pour {pl(sum("absent"), "absence", "absences")}</span><b className={sum("absent") ? "red" : ""}>{dt(rows.reduce((a: number, r: any) => a + r.absent * r.dayValue, 0))}</b></p>
          <p><span>Avances et infractions</span><b>{dt(sum("advances") + sum("infractions"))}</b></p>
        </div>
        <button className="pv-rulebtn" onClick={() => { setRules(data.rules); setError(""); setShowRules(true) }}>
          <SlidersHorizontal size={18} />
          <span><b>Comment c'est calculé</b><i>{R.restPerWeek} repos payés par semaine · salaire ÷ {R.divisor === "fixe" ? `${R.fixedDays} jours` : "jours du mois"}</i></span>
          <em>{isAdmin ? "Modifier" : "Voir"}</em>
        </button>
      </div>

      {error && !edit && !showRules && <div className="pv-msg bad"><AlertTriangle size={18} /><span>{error}</span><button onClick={() => setError("")} aria-label="Fermer"><X size={16} /></button></div>}
      {msg && <div className="pv-msg ok"><Check size={18} /><span>{msg}</span></div>}

      <div className="pv-bar">
        <div className="pv-search"><Search size={16} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Rechercher un employé…" /></div>
        {teams.length > 1 && <NiceSelect className="pv-sel" value={team} onChange={(e) => setTeam(e.target.value)}><option value="all">Toutes les équipes</option>{teams.map((t) => <option key={t}>{t}</option>)}</NiceSelect>}
        {missing > 0 && <button className={`pv-chip${only ? " on" : ""}`} onClick={() => setOnly((v) => !v)}>{only ? <Check size={15} /> : <AlertTriangle size={15} />}{pl(missing, "salaire à saisir", "salaires à saisir")}</button>}
      </div>

      <div className="pv-key">
        <span><i className="f" />Déjà gagné</span><span><i className="p" />Prévu par le planning</span>{estimated > 0 && <span><i className="e" />Estimé (planning pas encore saisi)</span>}<span><i className="a" />Absence</span><span><i className="n" />Non payé</span>
      </div>

      <div className="pv-list">
        {rows.map((r: any) => {
          const isOpen = open === r.id, work = r.worked + r.planned + r.estimated, cut = r.advances + r.infractions + r.lateCut
          const val = typed[r.id]
          return (
            <Fragment key={r.id}>
              <div className={`pv-row${isOpen ? " open" : ""}`} onClick={() => setOpen(isOpen ? null : r.id)}>
                <div className="pv-who"><span className="pv-av">{r.name.split(" ").slice(0, 2).map((x: string) => x[0]).join("").toUpperCase()}</span><div><b>{r.name}</b><i>{r.department || "Sans équipe"}</i></div></div>
                <div className="pv-mid">
                  <div className="pv-track" aria-hidden>{r.days.map((d: any) => <i key={d.date} className={`${seg(d)}${d.date === data.today ? " now" : ""}`} title={`${fr(d.date)} · ${d.label || ""}`} />)}</div>
                  <p><b>{pl(r.paidDays, "jour payé", "jours payés")}</b> : {pl(work, "de travail", "de travail")}{r.restPaid ? ` + ${pl(r.restPaid, "repos", "repos")}` : ""}{r.leave + r.sick ? ` + ${pl(r.leave + r.sick, "congé", "congés")}` : ""}{r.absent ? <span className="red"> · {pl(r.absent, "absence", "absences")}</span> : ""}{r.estimated ? <span className="soft"> · dont {r.estimated} estimés</span> : ""}{r.extraDays ? <span className="green"> · {r.extraDays > 0 ? "+" : "−"} {String(Math.abs(r.extraDays)).replace(".", ",")} à la main</span> : ""}</p>
                </div>
                <div className="pv-sal" onClick={(e) => e.stopPropagation()}>
                  <small>Salaire du mois</small>
                  {isAdmin
                    ? <input inputMode="decimal" className={!r.salary && val === undefined ? "todo" : ""} value={val ?? (r.salary ? String(r.salary) : "")} placeholder="Saisir…" disabled={busy} onChange={(e) => setTyped({ ...typed, [r.id]: e.target.value })} onBlur={() => saveSalary(r)} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur() }} aria-label={`Salaire de ${r.name}`} />
                    : <b className={r.salary ? "" : "soft"}>{r.salary ? dt(r.salary) : "Pas encore saisi"}</b>}
                </div>
                <div className="pv-net">
                  <small>À verser</small>
                  {r.salary ? <b>{dt(r.net)}</b> : <b className="soft">—</b>}
                  {r.salary > 0 && r.adjust !== 0 && <i>{r.adjust > 0 ? "+" : "−"} {dt(Math.abs(r.adjust))} de correction</i>}
                </div>
                <ChevronDown size={18} className={`pv-chev${isOpen ? " up" : ""}`} />
              </div>
              {isOpen && (
                <div className="pv-detail">
                  <div className="pv-cal">
                    <div className="pv-calhead">
                      <h4>{MONTHS_FULL[Number(month.slice(5)) - 1]} · {r.name}</h4>
                      <p>Cliquez sur les jours à corriger. Un clic sur « Lun », « Mar »… ou sur le total d'une semaine prend toute la ligne.</p>
                    </div>
                    <div className="pv-grid">
                      {["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"].map((x, i) => <button key={x} type="button" className="h" onClick={() => pickMany(r.days.filter((d: any) => (new Date(`${d.date}T12:00:00`).getDay() + 6) % 7 === i).map((d: any) => d.date))}>{x}</button>)}
                      <span className="h w">Semaine</span>
                      {weekRows(r).map((w, wi) => {
                        const list = w.filter(Boolean), paid = list.filter((d: any) => paidCodes.includes(d.code)).length
                        return (
                          <Fragment key={wi}>
                            {w.map((d: any, i: number) => d ? (
                              <button key={d.date} type="button" disabled={busy} title={d.label || ""} className={`d ${dayClass(d)}${sel.includes(d.date) ? " sel" : ""}${d.date === data.today ? " now" : ""}`} onClick={(e) => pickDay(r, d.date, e.shiftKey)}>
                                <span><b>{dnum(d.date)}</b>{dayIcon(d)}</span><i>{d.code === "-" ? "" : dayWord(d)}</i>{d.manual && <u title="Corrigé à la main" />}{(r.credits || []).includes(d.date) && <q title="Ce jour ajoute 1 jour au solde congé">+1</q>}{sel.includes(d.date) && <em><Check size={12} strokeWidth={3.5} /></em>}
                              </button>
                            ) : <span key={`e${i}`} className="d none" />)}
                            <button type="button" className={`wk${paid ? "" : " zero"}`} onClick={() => pickMany(list.map((d: any) => d.date))} title="Choisir toute la semaine"><b>{paid}</b><i>{paid > 1 ? "jours payés" : "jour payé"}</i></button>
                          </Fragment>
                        )
                      })}
                    </div>
                    <div className={`pv-apply${sel.length ? " on" : ""}`}>
                      <span>{sel.length ? <><b>{pl(sel.length, "jour choisi", "jours choisis")}</b> · c'était…</> : "Choisissez des jours, puis dites ce que c'était"}</span>
                      <div>
                        <button type="button" disabled={!sel.length || busy} className="f" onClick={() => setDays(r, "T")}><Briefcase size={15} />Travail</button>
                        <button type="button" disabled={!sel.length || busy} className="r" onClick={() => setDays(r, "R")}><Coffee size={15} />Repos</button>
                        <button type="button" disabled={!sel.length || busy} className="a" onClick={() => setDays(r, "A")}><X size={15} />Absence</button>
                        <button type="button" disabled={!sel.length || busy} className="c" onClick={() => setDays(r, "C")}><Palmtree size={15} />Congé</button>
                        <button type="button" disabled={!sel.length || busy} className="s" onClick={() => setDays(r, "S")}><HeartPulse size={15} />Maladie</button>
                        <button type="button" disabled={!sel.length || busy} className="m" onClick={() => setDays(r, "M")} title="Jour de sanction : non payé"><Ban size={15} />Mise à pied</button>
                        <button type="button" disabled={!sel.length || busy} className="k" onClick={() => creditDays(r)} title="Chaque jour choisi ajoute 1 jour au solde congé de l'employé. Le jour lui-même ne change pas.">{allCredited(r) ? <><X size={15} />Retirer du solde</> : <><CalendarPlus size={15} />+ Solde congé</>}</button>
                        <button type="button" disabled={!sel.length || busy} className="auto" onClick={() => setDays(r, null)} title="Revenir au pointage et au planning"><RotateCcw size={15} />Automatique</button>
                        {sel.length > 0 && <button type="button" className="clear" onClick={() => setSel([])} aria-label="Ne plus rien choisir"><X size={15} /></button>}
                      </div>
                    </div>
                  </div>
                  <aside className="pv-card">
                    <div className="pv-ring">
                      <svg viewBox="0 0 120 120" aria-hidden><defs><linearGradient id={`g${r.id}`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#7df0b9" /><stop offset="1" stopColor="#e9c877" /></linearGradient></defs>
                        <circle cx="60" cy="60" r="52" fill="none" stroke="rgba(255,255,255,.12)" strokeWidth="10" />
                        <circle cx="60" cy="60" r="52" fill="none" stroke={`url(#g${r.id})`} strokeWidth="10" strokeLinecap="round" strokeDasharray={`${Math.min(1, r.paidDays / r.divisor) * 326.7} 326.7`} transform="rotate(-90 60 60)" />
                      </svg>
                      <div><b>{r.paidDays}</b><i>jours payés</i><small>sur {r.divisor}</small></div>
                    </div>
                    <ul>
                      <li><i className="f" />Travail<b>{work - r.estimated}</b></li>
                      {r.estimated > 0 && <li><i className="e" />Estimés (planning à saisir)<b>{r.estimated}</b></li>}
                      <li><i className="r" />Repos payés<b>{r.restPaid}</b></li>
                      {r.leave > 0 && <li><i className="c" />Congés<b>{r.leave}</b></li>}
                      {r.sick > 0 && <li><i className="s" />Maladie<b>{r.sick}</b></li>}
                      <li><i className="a" />Absences<b>{r.absent}</b></li>
                      {r.suspended > 0 && <li><i className="m" />Mise à pied<b>{r.suspended}</b></li>}
                    </ul>
                    <div className="pv-solde">
                      <span><Palmtree size={14} />Solde congé</span>
                      {soldeEdit?.id === r.id ? (
                        <form onSubmit={(e) => { e.preventDefault(); saveSolde(r) }}>
                          <input autoFocus inputMode="decimal" value={soldeEdit!.v} onChange={(e) => setSoldeEdit({ id: r.id, v: e.target.value })} aria-label="Solde congé en jours" />
                          <button type="submit" disabled={busy}>OK</button><button type="button" onClick={() => setSoldeEdit(null)} aria-label="Annuler"><X size={13} /></button>
                        </form>
                      ) : (
                        <div><b>{r.solde == null ? "—" : `${String(r.solde).replace(".", ",")} j`}</b><button type="button" onClick={() => setSoldeEdit({ id: r.id, v: r.solde == null ? "" : String(r.solde).replace(".", ",") })}>Modifier</button></div>
                      )}
                      {(r.credits || []).length > 0 && <p>{pl(r.credits.length, "jour ajouté", "jours ajoutés")} ce mois (repère +1)</p>}
                    </div>
                    {r.salary > 0 ? (
                      <div className="pv-pay">
                        <span>À verser à la fin du mois</span><b>{dt(r.net)}</b>
                        <p>{pl(r.paidDays, "jour", "jours")} × {dt(r.dayValue)}{r.advances > 0 ? ` − ${dt(r.advances)} d'avances` : ""}{r.infractions > 0 ? ` − ${dt(r.infractions)} d'infractions` : ""}{r.lateCut > 0 ? ` − ${dt(r.lateCut)} de retards` : ""}{r.adjust ? ` ${r.adjust > 0 ? "+" : "−"} ${dt(Math.abs(r.adjust))}` : ""}</p>
                        <p className="s">Une journée = {dt(r.salary)} ÷ {r.divisor} jours</p>
                      </div>
                    ) : <div className="pv-pay"><span>Salaire pas encore saisi</span><p>{isAdmin ? "Saisissez-le dans la ligne de l'employé : le montant se calcule tout de suite." : "L'administrateur doit le saisir. Les jours sont déjà comptés."}</p></div>}
                    <p className="pv-fine">{r.manualDays ? `${pl(r.manualDays, "jour corrigé", "jours corrigés")} à la main (point doré). ` : ""}Les jours corrigés comptent aussi dans le rapport « Pointage ».</p>
                  </aside>
                </div>
              )}
            </Fragment>
          )
        })}
        {rows.length === 0 && <div className="pv-none">Aucun employé.</div>}
      </div>
      <p className="pv-foot">Le montant suit le pointage jusqu'à aujourd'hui, puis le planning. Primes, extras et doublages ne sont pas inclus. C'est une prévision, pas une fiche de présence.</p>

      {showRules && rules && (
        <div className="pv-modal" onClick={() => !busy && setShowRules(false)}>
          <div className="pv-box wide" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <header><div><small>Prévision de paie</small><h3>Comment c'est calculé</h3></div><button onClick={() => setShowRules(false)} aria-label="Fermer"><X size={18} /></button></header>
            <p className="pv-formula">Salaire du mois ÷ nombre de jours = <b>valeur d'une journée</b>. On paie les jours de travail, les repos payés et les congés ; on retire les absences, les avances et les infractions.</p>
            {!isAdmin && <p className="pv-ro">Seul l'administrateur peut changer ces réglages.</p>}
            {error && <div className="pv-msg bad"><AlertTriangle size={16} /><span>{error}</span></div>}
            <fieldset disabled={!isAdmin || busy}>
              <Q t="Combien de jours de repos sont payés chaque semaine ?"><Pick v={rules.restPerWeek} on={(v) => set("restPerWeek", v)} o={[[0, "0"], [1, "1"], [2, "2"], [3, "3"]]} /></Q>
              <Q t="Une semaine sans aucun jour de travail donne-t-elle des repos payés ?"><Pick v={!rules.restNeedsWork} on={(v) => set("restNeedsWork", !v)} o={[[false, "Non"], [true, "Oui"]]} /></Q>
              <Q t="Le salaire est divisé par…"><Pick v={rules.divisor} on={(v) => set("divisor", v)} o={[["mois", "Les jours du mois"], ["fixe", "Un nombre fixe"]]} />{rules.divisor === "fixe" && <label className="pv-mini"><input type="number" min={1} max={31} value={rules.fixedDays} onChange={(e) => set("fixedDays", Number(e.target.value))} />jours</label>}</Q>
              <Q t="Le planning d'une semaine n'est pas encore saisi : que compter ?"><Pick v={rules.unplanned} on={(v) => set("unplanned", v)} o={[["estime", `${7 - rules.restPerWeek} jours de travail`], ["zero", "Rien"]]} /></Q>
              <Q t="Un congé maladie avec certificat est-il payé ?"><Pick v={rules.sickPaid} on={(v) => set("sickPaid", v)} o={[[true, "Oui"], [false, "Non"]]} /></Q>
              <Q t="Une absence justifiée est-elle payée ?"><Pick v={rules.justifiedPaid} on={(v) => set("justifiedPaid", v)} o={[[false, "Non"], [true, "Oui"]]} /></Q>
              <Q t="Le temps de retard est-il retiré du salaire ?"><Pick v={rules.lateDeduct} on={(v) => set("lateDeduct", v)} o={[[false, "Non"], [true, "Oui"]]} />{rules.lateDeduct && <label className="pv-mini">journée de<input type="number" min={1} max={24} step="0.5" value={rules.hoursPerDay} onChange={(e) => set("hoursPerDay", Number(e.target.value))} />heures</label>}</Q>
            </fieldset>
            {isAdmin ? <footer><button className="pv-btn ghost" disabled={busy} onClick={() => setShowRules(false)}>Annuler</button><button className="pv-btn" disabled={!dirty || busy} onClick={async () => { if (await post("forecast/rules", { rules }, "Réglages enregistrés : tout est recalculé.")) setShowRules(false) }}>{busy ? "Enregistrement…" : "Enregistrer"}</button></footer>
              : <footer><button className="pv-btn" onClick={() => setShowRules(false)}>Fermer</button></footer>}
          </div>
        </div>
      )}

      {edit && (
        <div className="pv-modal" onClick={() => !busy && setEdit(null)}>
          <div className="pv-box" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <header><div><small>Corriger ce mois</small><h3>{edit.name}</h3></div><button onClick={() => setEdit(null)} aria-label="Fermer"><X size={18} /></button></header>
            {error && <div className="pv-msg bad"><AlertTriangle size={16} /><span>{error}</span></div>}
            <label className="pv-f"><span>Ajouter ou retirer un montant (DT)</span>
              <input inputMode="decimal" value={edit.amount} onChange={(e) => setEdit({ ...edit, amount: e.target.value })} placeholder="50 pour ajouter, -30 pour retirer" /></label>
            <label className="pv-f"><span>Pourquoi ?</span>
              <input value={edit.note} maxLength={300} onChange={(e) => setEdit({ ...edit, note: e.target.value })} placeholder="Exemple : jours travaillés avant le pointage" /></label>
            <label className="pv-f"><span>Compter à partir du</span>
              <NiceDate min={data.first} max={data.last} value={edit.start} onChange={(e) => setEdit({ ...edit, start: e.target.value })} />
              <i>{edit.autoStart && !edit.start ? `Laissé vide : compté depuis le ${fr(edit.autoStart)}, jour où l'employé a été ajouté.` : "Laissé vide : tout le mois est compté."}</i></label>
            {isAdmin && <label className="pv-f"><span>Salaire du mois (DT)</span>
              <input inputMode="decimal" value={edit.salary} onChange={(e) => setEdit({ ...edit, salary: e.target.value })} placeholder="Exemple : 900" /></label>}
            <footer><button className="pv-btn ghost" disabled={busy} onClick={() => setEdit(null)}>Annuler</button><button className="pv-btn" disabled={busy} onClick={saveEdit}>{busy ? "Enregistrement…" : "Enregistrer"}</button></footer>
          </div>
        </div>
      )}
    </div>
  )
}

function Q({ t, children }: { t: string; children: any }) { return <div className="pv-q"><span>{t}</span><div>{children}</div></div> }
function Pick({ v, on, o }: { v: any; on: (v: any) => void; o: [any, string][] }) {
  return <div className="pv-pick">{o.map(([val, label]) => <button type="button" key={String(val)} className={v === val ? "on" : ""} onClick={() => on(val)}>{label}</button>)}</div>
}

const CSS = `
.pv{color:#12332a;font-size:14px}
.pv button,.pv select,.pv input{font-family:inherit}
.pv .red{color:#b42318}.pv .green{color:#1f6f54}.pv .soft{color:#8a9d95;font-weight:600}
.pv-load{display:flex;justify-content:center;padding:80px;color:#1f6f54}
.pv-empty{max-width:460px;margin:40px auto;padding:32px;text-align:center;background:#fff;border:1px solid #c9dad1;border-radius:22px;color:#a67c2e}
.pv-empty h2{font-size:20px;font-weight:700;color:#12332a;margin:10px 0 6px}.pv-empty p{color:#4d665d}
.pv-top{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,1fr) minmax(0,1fr);gap:14px;margin-bottom:16px}
.pv-hero{background:#12332a;border-radius:22px;padding:22px 24px;display:flex;flex-direction:column;justify-content:center;gap:4px;min-width:0}
.pv-hero span{font-size:13px;font-weight:700;color:#e9c877}
.pv-hero b{font-size:clamp(26px,2.6vw,34px);font-weight:800;color:#fff;letter-spacing:-.01em;line-height:1.1;white-space:nowrap}
.pv-hero i{font-style:normal;font-size:13px;color:#a9c4b8}
.pv-side{background:#fff;border:1px solid #c9dad1;border-radius:22px;padding:8px 20px;display:flex;flex-direction:column;justify-content:center}
.pv-side p{display:flex;justify-content:space-between;align-items:baseline;gap:12px;margin:0;padding:9px 0;border-bottom:1px solid #eef4f0}
.pv-side p:last-child{border:0}.pv-side span{font-size:13px;color:#4d665d}.pv-side b{font-size:15px;font-weight:800;white-space:nowrap}
.pv-rulebtn{background:#fff;border:1px solid #c9dad1;border-radius:22px;padding:16px 20px;display:flex;align-items:center;gap:14px;text-align:left;cursor:pointer;color:#12332a;min-width:0}
.pv-rulebtn:hover{border-color:#1f6f54;box-shadow:0 0 0 3px rgba(31,111,84,.1)}
.pv-rulebtn>svg{flex:none;color:#1f6f54}.pv-rulebtn>span{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}
.pv-rulebtn b{font-size:15px;font-weight:800}.pv-rulebtn i{font-style:normal;font-size:12.5px;color:#6b8279;line-height:1.35}
.pv-rulebtn em{font-style:normal;font-size:12.5px;font-weight:800;color:#1f6f54;background:#e6f3ec;border-radius:999px;padding:6px 12px;flex:none}
.pv-msg{display:flex;gap:10px;align-items:center;padding:11px 14px;border-radius:14px;margin-bottom:12px;font-size:13.5px;border:1px solid}
.pv-msg svg{flex:none}.pv-msg span{flex:1}.pv-msg button{background:none;border:0;cursor:pointer;color:inherit;padding:2px;display:grid}
.pv-msg.bad{background:#fef1f0;border-color:#f3b9b3;color:#8f1d14}.pv-msg.ok{background:#eaf7f0;border-color:#a9d8c0;color:#14573f}
.pv-bar{display:flex;flex-wrap:wrap;gap:10px;margin-bottom:12px}
.pv-search{position:relative;flex:1;min-width:200px}.pv-search svg{position:absolute;left:14px;top:50%;transform:translateY(-50%);color:#1f6f54;opacity:.6}
.pv-search input{width:100%;height:46px;border:1px solid #b9cfc4;border-radius:14px;background:#fff;padding:0 12px 0 40px;font-size:14px;outline:none}
.pv-sel{height:46px;border:1px solid #b9cfc4;border-radius:14px;background:#fff;padding:0 12px;font-size:14px;font-weight:600;color:#12332a;outline:none}
.pv-search input:focus,.pv-sel:focus,.pv-f input:focus,.pv-sal input:focus,.pv-mini input:focus{border-color:#1f6f54;box-shadow:0 0 0 3px rgba(31,111,84,.15)}
.pv-chip{height:46px;padding:0 16px;border-radius:14px;border:1px solid #efd08f;background:#fff7e6;color:#7a5200;font-weight:800;font-size:13.5px;display:inline-flex;align-items:center;gap:8px;cursor:pointer}
.pv-chip.on{background:#7a5200;border-color:#7a5200;color:#fff}
.pv-key{display:flex;flex-wrap:wrap;gap:6px 18px;margin:0 4px 10px;font-size:12.5px;color:#4d665d}
.pv-key span{display:inline-flex;align-items:center;gap:7px}
.pv-key i{width:22px;height:9px;border-radius:5px;display:inline-block}
.pv-key i.f,.pv-track i.f{background:#1f8a5f}
.pv-key i.p,.pv-track i.p{background:#a8dcc2}
.pv-key i.e,.pv-track i.e{background:repeating-linear-gradient(135deg,#a8dcc2 0 4px,#e2f3ea 4px 8px)}
.pv-key i.a,.pv-track i.a{background:#d64533}
.pv-key i.n,.pv-track i.n{background:#e6ece9}
.pv-list{display:flex;flex-direction:column;gap:8px}
.pv-row{background:#fff;border:1px solid #d3e1d9;border-radius:18px;padding:14px 18px;display:grid;grid-template-columns:minmax(170px,1fr) minmax(220px,1.7fr) 150px 170px 20px;gap:20px;align-items:center;cursor:pointer;transition:border-color .12s,box-shadow .12s}
.pv-row:hover{border-color:#9fc3b1;box-shadow:0 4px 14px rgba(18,51,42,.06)}
.pv-row.open{border-color:#1f6f54;border-radius:18px 18px 0 0;border-bottom-color:#d3e1d9}
.pv-who{display:flex;align-items:center;gap:12px;min-width:0}.pv-who>div{min-width:0;display:flex;flex-direction:column}
.pv-who b{font-size:15px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.pv-who i{font-style:normal;font-size:12.5px;color:#6b8279}
.pv-av{flex:none;width:40px;height:40px;border-radius:50%;background:#e6f3ec;color:#1f6f54;font-weight:800;font-size:13px;display:grid;place-items:center}
.pv-mid{min-width:0}
.pv-track{display:flex;height:10px;border-radius:6px;overflow:hidden;background:#e6ece9}
.pv-track i{flex:1 1 0;min-width:0;box-shadow:inset -1px 0 0 rgba(255,255,255,.55)}
.pv-track i.now{box-shadow:inset 0 0 0 2px #12332a}
.pv-mid p{margin:7px 0 0;font-size:13px;color:#4d665d;line-height:1.35}.pv-mid p b{color:#12332a;font-weight:800}
.pv-sal,.pv-net{display:flex;flex-direction:column;gap:3px;min-width:0}
.pv-sal small,.pv-net small{font-size:11px;font-weight:700;color:#8a9d95;text-transform:uppercase;letter-spacing:.06em}
.pv-sal b{font-size:14.5px;font-weight:700;white-space:nowrap}
.pv-sal input{height:38px;width:100%;border:1px solid #c9dad1;border-radius:11px;padding:0 11px;font-size:14.5px;font-weight:700;color:#12332a;background:#fff;outline:none}
.pv-sal input.todo{border:1.5px dashed #e0b25a;background:#fffaf0}.pv-sal input::placeholder{color:#a35b00;font-weight:700}
.pv-net{align-items:flex-end;text-align:right}.pv-net b{font-size:18px;font-weight:800;white-space:nowrap}.pv-net i{font-style:normal;font-size:11.5px;color:#6b8279;white-space:nowrap}
.pv-chev{color:#8a9d95;transition:transform .15s}.pv-chev.up{transform:rotate(180deg);color:#1f6f54}
.pv-detail{margin-top:-8px;background:#f6faf7;border:1px solid #1f6f54;border-top:0;border-radius:0 0 18px 18px;padding:18px;display:grid;grid-template-columns:minmax(0,1.5fr) minmax(0,1fr);gap:18px}
.pv-grid{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:6px}
.pv-grid .h{font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.06em;color:#8a9d95;text-align:center;padding-bottom:2px}
.pv-grid button{position:relative;height:58px;border-radius:12px;border:2px solid transparent;cursor:pointer;display:flex;flex-direction:column;align-items:flex-start;justify-content:space-between;padding:6px 8px;text-align:left;min-width:0;transition:transform .08s}
.pv-grid button:active{transform:scale(.96)}
.pv-grid button b{font-size:15px;font-weight:800;line-height:1}.pv-grid button i{font-style:normal;font-size:11.5px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}
.pv-grid button.f{background:#1f8a5f;color:#fff}
.pv-grid button.p{background:#bfe6d2;color:#12332a}
.pv-grid button.e{background:repeating-linear-gradient(135deg,#bfe6d2 0 6px,#e2f3ea 6px 12px);color:#12332a}
.pv-grid button.r{background:#dfe6e2;color:#33493f}
.pv-grid button.ru{background:#fff;border:2px dashed #cfd9d4;color:#8a9d95}
.pv-grid button.a{background:#d64533;color:#fff}
.pv-grid button.c{background:#7c3aed;color:#fff}.pv-grid button.s{background:#2563eb;color:#fff}
.pv-grid button.u{background:#f3e3c2;color:#6b4a00}
.pv-grid button.x{background:#fff;border:2px dotted #cfd9d4;color:#a9b8b1}
.pv-grid button.now b{text-decoration:underline;text-underline-offset:3px}
.pv-grid button.sel{border:2px solid #12332a;box-shadow:0 0 0 3px #e9c877}
.pv-grid button u{position:absolute;top:6px;right:6px;width:8px;height:8px;border-radius:50%;background:#e9c877;box-shadow:0 0 0 2px rgba(18,51,42,.35)}
.pv-apply{margin-top:12px;background:#fff;border:1px solid #e0ebe5;border-radius:14px;padding:12px 14px;display:flex;flex-wrap:wrap;align-items:center;gap:10px}
.pv-apply.on{border-color:#12332a;box-shadow:0 6px 18px rgba(18,51,42,.12)}
.pv-apply>span{flex:1;min-width:180px;font-size:13.5px;font-weight:700;color:#4d665d}.pv-apply.on>span{color:#12332a}
.pv-apply>div{display:flex;flex-wrap:wrap;gap:6px}
.pv-apply button{height:38px;padding:0 14px;border-radius:10px;border:0;font-weight:800;font-size:13.5px;cursor:pointer}
.pv-apply button:disabled{opacity:.35;cursor:default}
.pv-apply button.f{background:#1f8a5f;color:#fff}.pv-apply button.r{background:#dfe6e2;color:#33493f}.pv-apply button.a{background:#d64533;color:#fff}.pv-apply button.c{background:#7c3aed;color:#fff}.pv-apply button.s{background:#2563eb;color:#fff}
.pv-apply button.auto{background:#fff;border:1px solid #b9cfc4;color:#12332a}.pv-apply button.clear{background:transparent;color:#6b8279;padding:0 8px;display:grid;place-items:center}
.pv-detail h4{font-size:11.5px;font-weight:800;text-transform:uppercase;letter-spacing:.1em;color:#a67c2e;margin:0 0 8px}
.pv-week{display:grid;grid-template-columns:92px minmax(0,1fr) auto;gap:12px;align-items:baseline;padding:10px 12px;background:#fff;border:1px solid #e0ebe5;border-radius:12px;margin-bottom:6px;font-size:13.5px}
.pv-week.off{background:transparent;border-style:dashed;color:#8a9d95}
.pv-week .d{font-weight:800;white-space:nowrap}.pv-week .t{color:#33493f;line-height:1.4}.pv-week.off .t{color:#8a9d95}
.pv-week .t em{font-style:normal;font-size:11.5px;font-weight:700;color:#6b8279;background:#eef4f0;border-radius:999px;padding:2px 9px;margin-left:8px;white-space:nowrap}
.pv-week .t em.est{color:#7a5200;background:#fff3dc}
.pv-week .n{font-weight:800;white-space:nowrap}
.pv-note{font-size:12.5px;color:#6b8279;margin:8px 2px 0}
.pv-sum{background:#fff;border:1px solid #e0ebe5;border-radius:14px;padding:16px;align-self:start;display:flex;flex-direction:column}
.pv-sum p{display:flex;justify-content:space-between;gap:14px;margin:0;padding:7px 0;font-size:13.5px}
.pv-sum p span{color:#4d665d}.pv-sum p b{font-weight:800;white-space:nowrap}
.pv-sum p.hint{padding:0 0 6px;font-size:12px;color:#8a9d95;margin-top:-4px}.pv-sum p.hint.big{font-size:13.5px;color:#4d665d;margin:0;padding:0 0 6px;line-height:1.5}
.pv-sum p.tot{border-top:2px solid #12332a;margin-top:6px;padding-top:11px}.pv-sum p.tot span{color:#12332a;font-weight:800}.pv-sum p.tot b{font-size:18px}
.pv-sum .pv-btn{margin-top:12px;align-self:flex-start}
.pv-btn{height:42px;padding:0 18px;border-radius:12px;border:1px solid #1f6f54;background:#1f6f54;color:#fff;font-weight:800;font-size:14px;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:8px}
.pv-btn.ghost{background:#fff;color:#12332a;border-color:#b9cfc4}.pv-btn:disabled{opacity:.45;cursor:default}
.pv-none{padding:40px;text-align:center;color:#6b8279;background:#fff;border:1px solid #d3e1d9;border-radius:18px}
.pv-foot{font-size:12.5px;color:#6b8279;margin:14px 4px 0;line-height:1.5}
.pv-modal{position:fixed;inset:0;z-index:80;background:rgba(10,30,24,.5);display:grid;place-items:center;padding:16px}
.pv-box{background:#fff;border-radius:22px;width:min(460px,100%);max-height:calc(100dvh - 32px);overflow:auto;padding:22px;display:flex;flex-direction:column;gap:14px}
.pv-box.wide{width:min(640px,100%)}
.pv-box header{display:flex;justify-content:space-between;align-items:flex-start;gap:12px}
.pv-box header small{font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.18em;color:#a67c2e}
.pv-box header h3{font-size:21px;font-weight:800;margin:2px 0 0}
.pv-box header button{width:36px;height:36px;border-radius:10px;border:1px solid #c9dad1;background:#fff;cursor:pointer;display:grid;place-items:center;color:#12332a;flex:none}
.pv-box footer{display:flex;justify-content:flex-end;gap:10px;margin-top:4px}
.pv-box .pv-msg{margin:0}
.pv-formula{margin:0;background:#f2f8f4;border-radius:14px;padding:13px 15px;font-size:13.5px;line-height:1.55;color:#33493f}
.pv-ro{margin:0;font-size:13px;color:#7a5200;background:#fff7e6;border-radius:10px;padding:8px 12px}
.pv-box fieldset{border:0;margin:0;padding:0;display:flex;flex-direction:column}
.pv-q{display:flex;justify-content:space-between;align-items:center;gap:14px;padding:12px 0;border-bottom:1px solid #eef4f0}
.pv-q:last-child{border:0}.pv-q>span{font-size:14px;font-weight:600;line-height:1.35;flex:1;min-width:0}
.pv-q>div{display:flex;flex-direction:column;align-items:flex-end;gap:8px;flex:none}
.pv-pick{display:inline-flex;background:#eef4f0;border-radius:12px;padding:3px}
.pv-pick button{border:0;background:transparent;padding:8px 13px;border-radius:9px;font-size:13.5px;font-weight:700;color:#4d665d;cursor:pointer;white-space:nowrap}
.pv-pick button.on{background:#12332a;color:#fff}
.pv-box fieldset:disabled .pv-pick button{cursor:default}.pv-box fieldset:disabled .pv-pick button:not(.on){opacity:.5}
.pv-mini{display:inline-flex;align-items:center;gap:8px;font-size:13px;color:#4d665d}
.pv-mini input{width:70px;height:36px;border:1px solid #b9cfc4;border-radius:10px;padding:0 8px;font-size:14px;font-weight:700;text-align:center;outline:none}
.pv-f{display:flex;flex-direction:column;gap:6px}.pv-f>span{font-size:13px;font-weight:800}
.pv-f>i{font-style:normal;font-size:12px;color:#6b8279;line-height:1.35}
.pv-f input{height:44px;border:1px solid #b9cfc4;border-radius:12px;padding:0 12px;font-size:14.5px;color:#12332a;width:100%;outline:none;background:#fff}
@media (max-width:1240px){
  .pv-top{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}.pv-rulebtn{grid-column:1/-1}
  .pv-row{grid-template-columns:minmax(0,1fr) 140px 150px 20px;grid-template-areas:"who sal net chev" "mid mid mid mid";gap:12px 16px}
  .pv-who{grid-area:who}.pv-mid{grid-area:mid}.pv-sal{grid-area:sal}.pv-net{grid-area:net}.pv-chev{grid-area:chev}
  .pv-detail{grid-template-columns:minmax(0,1fr)}
}
@media (max-width:640px){
  .pv-top{grid-template-columns:minmax(0,1fr)}.pv-rulebtn{grid-column:auto}
  .pv-row{grid-template-columns:minmax(0,1fr) minmax(0,1fr);grid-template-areas:"who who" "mid mid" "sal net";padding:14px}
  .pv-chev{display:none}
  .pv-grid{gap:4px}.pv-grid button{height:52px;padding:5px;border-radius:10px}.pv-grid button{padding:5px 3px 5px 5px}.pv-grid button i{font-size:9px;text-overflow:clip;letter-spacing:-.02em}.pv-grid button b{font-size:13px}
  .pv-apply>div{width:100%}.pv-apply button{flex:1 1 30%}
  .pv-week{grid-template-columns:minmax(0,1fr) auto;grid-template-areas:"d n" "t t";gap:4px 10px}
  .pv-week .d{grid-area:d}.pv-week .n{grid-area:n}.pv-week .t{grid-area:t}
  .pv-week .t em{display:inline-block;margin:4px 0 0 0}
  .pv-q{flex-direction:column;align-items:flex-start}.pv-q>div{align-items:flex-start}
  .pv-box footer .pv-btn{flex:1}.pv-chip{flex:1;justify-content:center}
}
@media print{.pv-bar,.pv-rulebtn,.pv-chev,.pv-msg{display:none}.pv-top{grid-template-columns:1fr 1fr}}

/* ── Emerald & gold finish ───────────────────────────────────────────── */
.pv-hero{position:relative;overflow:hidden;background:linear-gradient(135deg,#052a1c 0%,#0a4a32 50%,#0f7a50 100%);box-shadow:0 22px 44px -22px rgba(5,42,28,.85),inset 0 1px 0 rgba(255,255,255,.14)}
.pv-hero:after{content:"";position:absolute;right:-60px;top:-80px;width:240px;height:240px;border-radius:50%;background:radial-gradient(circle,rgba(233,200,119,.35),transparent 65%);pointer-events:none}
.pv-hero b{background:linear-gradient(180deg,#fff,#c9f5df);-webkit-background-clip:text;background-clip:text;color:transparent}
.pv-side,.pv-rulebtn{box-shadow:0 10px 26px -18px rgba(5,42,28,.5)}
.pv-rulebtn em{background:linear-gradient(135deg,#0f7a50,#12a86a);color:#fff}
.pv-av{background:linear-gradient(145deg,#12a86a,#0a5c3d);color:#fff;box-shadow:0 6px 14px -6px rgba(10,92,61,.7),inset 0 1px 0 rgba(255,255,255,.3)}
.pv-track{height:12px;border-radius:8px;background:#e3efe8;box-shadow:inset 0 1px 2px rgba(5,42,28,.12)}
.pv-key i.f,.pv-track i.f{background:linear-gradient(180deg,#14b874,#0a8a55)}
.pv-key i.p,.pv-track i.p{background:linear-gradient(180deg,#7fe6b4,#56d39a)}
.pv-key i.e,.pv-track i.e{background:repeating-linear-gradient(135deg,#7fe6b4 0 4px,#d6f7e7 4px 8px)}
.pv-key i.a,.pv-track i.a{background:linear-gradient(180deg,#f0604c,#c9321f)}
.pv-row{border-color:#cfe3d8;box-shadow:0 8px 22px -20px rgba(5,42,28,.55)}
.pv-row:hover{border-color:#12a86a;box-shadow:0 14px 30px -18px rgba(10,122,80,.5)}
.pv-row.open{border-color:#0a4a32;background:linear-gradient(180deg,#fff,#f1faf5)}
.pv-net b{color:#0a6a45}
.pv-btn{background:linear-gradient(155deg,#12a86a,#0a6a45);border-color:#0a6a45;box-shadow:0 10px 20px -12px rgba(10,106,69,.8)}
.pv-btn.ghost{background:#fff;box-shadow:none}
.pv-pick button.on{background:linear-gradient(155deg,#0f7a50,#052a1c)}
/* opened employee: light calendar + one dark emerald card */
.pv-detail{background:linear-gradient(180deg,#f3fbf6,#fff 40%);border:1px solid #0a4a32;border-top:0;border-radius:0 0 22px 22px;padding:24px;display:grid;grid-template-columns:minmax(0,1fr) 320px;gap:24px;box-shadow:0 26px 44px -30px rgba(5,42,28,.6)}
.pv-row.open{border-radius:22px 22px 0 0}
.pv-calhead{margin-bottom:14px}
.pv-detail h4{font-size:19px;font-weight:800;text-transform:none;letter-spacing:-.01em;color:#052a1c;margin:0 0 3px}
.pv-calhead p{margin:0;font-size:13px;color:#5d756a;line-height:1.45}
.pv-grid{display:grid;grid-template-columns:repeat(7,minmax(0,1fr)) 84px;gap:8px}
.pv-grid .h{background:none;border:0;height:auto;padding:4px 0 6px;font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.14em;color:#0f7a50;text-align:center;cursor:pointer;border-radius:8px;display:block;box-shadow:none}
.pv-grid button.h:hover{background:#e3f6ec;transform:none;filter:none}
.pv-grid .h.w{cursor:default;color:#a67c2e}
.pv-grid .d{position:relative;height:74px;border-radius:16px;border:1.5px solid transparent;padding:9px 10px;display:flex;flex-direction:column;justify-content:space-between;align-items:stretch;text-align:left;min-width:0;cursor:pointer;transition:transform .14s,box-shadow .14s;box-shadow:none}
.pv-grid .d.none{cursor:default}
.pv-grid .d>span{display:flex;justify-content:space-between;align-items:flex-start}
.pv-grid .d b{font-size:18px;font-weight:800;line-height:1}.pv-grid .d svg{opacity:.75;flex:none}
.pv-grid .d i{font-style:normal;font-size:12px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pv-grid button.d:hover:not(:disabled){transform:translateY(-3px);box-shadow:0 12px 20px -12px rgba(5,42,28,.55);filter:none}
.pv-grid .d.f{background:linear-gradient(150deg,#16c07a,#0a8a55);color:#fff;box-shadow:inset 0 1px 0 rgba(255,255,255,.35),0 8px 16px -12px rgba(10,138,85,.9)}
.pv-grid .d.p{background:#d5f6e5;border-color:#8fe0b9;color:#07452d}
.pv-grid .d.e{background:repeating-linear-gradient(135deg,#fff 0 8px,#eefbf4 8px 16px);border:1.5px dashed #6fd3a3;color:#0f7a50}
.pv-grid .d.r{background:#eef3f0;border-color:#e1e9e5;color:#5d756a}
.pv-grid .d.ru{background:#fff;border:1.5px dashed #cfd9d4;color:#93a69d}
.pv-grid .d.x{background:transparent;border:1.5px dotted #d5dfda;color:#b4c3bc}.pv-grid .d.x b{font-weight:600}
.pv-grid .d.a{background:linear-gradient(150deg,#f46a56,#cf3521);color:#fff;box-shadow:inset 0 1px 0 rgba(255,255,255,.3),0 8px 16px -12px rgba(207,53,33,.9)}
.pv-grid .d.c{background:linear-gradient(150deg,#a78bfa,#6d28d9);color:#fff;box-shadow:inset 0 1px 0 rgba(255,255,255,.3)}
.pv-grid .d.s{background:linear-gradient(150deg,#60a5fa,#1d4ed8);color:#fff;box-shadow:inset 0 1px 0 rgba(255,255,255,.3)}
.pv-grid .d.m{background:linear-gradient(150deg,#4b5563,#111827);color:#fff;box-shadow:inset 0 1px 0 rgba(255,255,255,.25)}
.pv-grid .d.u{background:#f8ecd0;border-color:#e6cf93;color:#6b4a00}
.pv-grid .d.now{outline:2px solid #e9c877;outline-offset:2px}
.pv-grid .d.sel{border-color:#052a1c;box-shadow:0 0 0 3px #e9c877,0 14px 22px -10px rgba(166,124,46,.7);transform:translateY(-3px)}
.pv-grid button.d u{position:absolute;top:auto;right:auto;left:50%;bottom:5px;transform:translateX(-50%);width:7px;height:7px;border-radius:50%;background:#e9c877;box-shadow:0 0 0 2px rgba(5,42,28,.35)}
.pv-grid .d em{position:absolute;top:-7px;right:-7px;width:20px;height:20px;border-radius:50%;background:#052a1c;color:#e9c877;display:grid;place-items:center;box-shadow:0 0 0 2px #fff}
.pv-grid .wk{height:74px;border-radius:16px;border:1px solid #e6dcc0;background:#fdf8ea;color:#6b4a00;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;cursor:pointer;padding:0;transition:transform .14s}
.pv-grid .wk:hover{transform:translateY(-2px);border-color:#d9b25a}
.pv-grid .wk b{font-size:20px;font-weight:800;line-height:1}.pv-grid .wk i{font-style:normal;font-size:10.5px;font-weight:700}
.pv-grid .wk.zero{background:#f6f8f7;border-color:#e6ece9;color:#a9b8b1}
.pv-apply{margin-top:16px;background:#fff;border:1px solid #d3e6db;border-radius:18px;padding:12px 14px;display:flex;flex-wrap:wrap;align-items:center;gap:10px;box-shadow:0 10px 24px -20px rgba(5,42,28,.6)}
.pv-apply.on{border-color:#052a1c;box-shadow:0 0 0 3px rgba(233,200,119,.55),0 18px 30px -20px rgba(5,42,28,.7)}
.pv-apply>span{flex:1;min-width:170px;font-size:13.5px;font-weight:600;color:#5d756a}.pv-apply.on>span{color:#052a1c}.pv-apply>span b{font-weight:800}
.pv-apply>div{display:flex;flex-wrap:wrap;gap:6px}
.pv-apply button{height:42px;padding:0 14px;border-radius:12px;border:0;font-weight:800;font-size:13.5px;cursor:pointer;display:inline-flex;align-items:center;gap:7px;color:#fff;transition:transform .12s,filter .12s}
.pv-apply button:hover:not(:disabled){transform:translateY(-1px);filter:brightness(1.07)}
.pv-apply button:disabled{opacity:.42;cursor:default}
.pv-apply button.f{background:linear-gradient(150deg,#16c07a,#0a8a55)}
.pv-apply button.r{background:#e3ebe7;color:#33493f}
.pv-apply button.a{background:linear-gradient(150deg,#f46a56,#cf3521)}
.pv-apply button.c{background:linear-gradient(150deg,#a78bfa,#6d28d9)}
.pv-apply button.s{background:linear-gradient(150deg,#60a5fa,#1d4ed8)}
.pv-apply button.m{background:linear-gradient(150deg,#4b5563,#111827);color:#fff}
.pv-apply button.auto{background:#fff;border:1.5px solid #d9b25a;color:#7a5200}
.pv-apply button.k{background:linear-gradient(150deg,#fb923c,#c2410c);color:#fff}
.pv-grid button.d q{position:absolute;top:50%;left:auto;right:6px;bottom:auto;transform:translateY(-50%);padding:1px 5px;border-radius:8px;background:#ea580c;color:#fff;font-size:10px;font-weight:900;line-height:1.3;quotes:none;box-shadow:0 0 0 2px rgba(255,255,255,.75)}
.pv-grid button.d q::before,.pv-grid button.d q::after{content:none}
.pv-solde{margin-top:14px;padding:12px 14px;border-radius:14px;background:rgba(251,146,60,.14);border:1px solid rgba(251,146,60,.55)}
.pv-solde>span{display:flex;align-items:center;gap:6px;font-size:11px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#fdba74}
.pv-solde>div{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:4px}.pv-solde b{font-size:22px;color:#fff}
.pv-solde button{height:28px;padding:0 12px;border:0;border-radius:99px;background:#ea580c;color:#fff;font-size:12px;font-weight:800;cursor:pointer}
.pv-solde form{display:flex;align-items:center;gap:6px;margin-top:6px}.pv-solde input{flex:1;min-width:0;height:32px;padding:0 10px;border:1px solid #fdba74;border-radius:10px;background:#fff;color:#12332a;font-size:14px;font-weight:700}
.pv-solde form button[type=button]{padding:0 8px;background:rgba(255,255,255,.18)}
.pv-solde p{margin:6px 0 0;font-size:11.5px;color:#fed7aa}
.pv-apply button.clear{background:transparent;color:#6b8279;padding:0 8px}
.pv-card{position:relative;overflow:hidden;align-self:start;border-radius:22px;padding:24px 22px 20px;background:linear-gradient(160deg,#052a1c 0%,#0a4a32 55%,#0f7a50 100%);color:#eafff4;box-shadow:0 26px 44px -24px rgba(5,42,28,.9),inset 0 1px 0 rgba(255,255,255,.12)}
.pv-card:after{content:"";position:absolute;right:-70px;top:-70px;width:220px;height:220px;border-radius:50%;background:radial-gradient(circle,rgba(233,200,119,.3),transparent 65%);pointer-events:none}
.pv-card>*{position:relative;z-index:1}
.pv-ring{position:relative;width:168px;height:168px;margin:0 auto 18px}
.pv-ring svg{width:100%;height:100%;filter:drop-shadow(0 0 10px rgba(125,240,185,.35))}
.pv-ring>div{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center}
.pv-ring b{font-size:46px;font-weight:800;line-height:1;color:#fff;letter-spacing:-.02em}
.pv-ring i{font-style:normal;font-size:13px;font-weight:700;color:#bfeeda;margin-top:2px}.pv-ring small{font-size:11.5px;color:#8fd4b3}
.pv-card ul{list-style:none;margin:0;padding:0}
.pv-card li{display:flex;align-items:center;gap:10px;padding:9px 0;border-bottom:1px solid rgba(255,255,255,.1);font-size:13.5px;color:#cdeedd}
.pv-card li:last-child{border:0}.pv-card li b{margin-left:auto;font-size:15px;font-weight:800;color:#fff}
.pv-card li i{width:10px;height:10px;border-radius:3px;flex:none}
.pv-card li i.f{background:#22d98f}.pv-card li i.e{background:repeating-linear-gradient(135deg,#7df0b9 0 3px,transparent 3px 6px);outline:1px solid #7df0b9}.pv-card li i.r{background:rgba(255,255,255,.4)}.pv-card li i.c{background:#b69cff}.pv-card li i.s{background:#7fb2ff}.pv-card li i.a{background:#f46a56}.pv-card li i.m{background:#9aa3b0}
.pv-pay{margin-top:14px;padding:16px;border-radius:16px;background:rgba(255,255,255,.08);border:1px solid rgba(233,200,119,.45)}
.pv-pay>span{display:block;font-size:11.5px;font-weight:800;text-transform:uppercase;letter-spacing:.12em;color:#e9c877}
.pv-pay>b{display:block;font-size:27px;font-weight:800;margin:4px 0 6px;background:linear-gradient(180deg,#fff7dc,#e9c877);-webkit-background-clip:text;background-clip:text;color:transparent;white-space:nowrap}
.pv-pay p{margin:6px 0 0;font-size:12.5px;line-height:1.5;color:#cdeedd}.pv-pay p.s{color:#8fd4b3;margin-top:2px}
.pv-fine{margin:12px 2px 0;font-size:11.5px;line-height:1.45;color:#8fd4b3}
@media (max-width:1240px){.pv-detail{grid-template-columns:minmax(0,1fr)}.pv-card{display:grid;grid-template-columns:auto minmax(0,1fr);gap:4px 24px;align-items:center}.pv-ring{margin:0;grid-row:span 2}.pv-pay,.pv-fine,.pv-solde{grid-column:1/-1}}
@media (max-width:640px){
  .pv-detail{padding:14px;gap:16px}
  .pv-grid{grid-template-columns:repeat(7,minmax(0,1fr));gap:4px}
  .pv-grid .wk,.pv-grid .h.w{display:none}
  .pv-grid .d{height:56px;padding:6px 5px;border-radius:11px}.pv-grid .d b{font-size:14px}.pv-grid .d svg{width:11px;height:11px}.pv-grid .d i{font-size:8.5px;letter-spacing:-.03em;text-overflow:clip}
  .pv-grid .h{letter-spacing:.04em;font-size:10px}
  .pv-apply>div{width:100%}.pv-apply button{flex:1 1 30%;justify-content:center;padding:0 6px}
  .pv-card{display:block}.pv-ring{margin:0 auto 14px}
}
`
