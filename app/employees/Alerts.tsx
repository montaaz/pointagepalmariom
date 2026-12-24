"use client"

/**
 * Employés → Alertes. The admin sets the reminders sent to the employees' phones:
 * when (minutes before / after the start of the post), which posts (day, night), the text, and who.
 * Each employee has a switch, like on an iPhone, to take them out of every alert.
 */
import { useCallback, useEffect, useMemo, useState } from "react"
import { BellRing, X, Plus, Pencil, Trash2, Sun, Moon, Clock, Users, Loader2, Check, CheckCheck, Search, Smartphone, BellOff } from "lucide-react"

type Rule = { id: number; name: string; enabled: boolean; offset: number; shifts: "all" | "day" | "night" | "posts"; posts: string[]; title: string; body: string; target: "all" | "some"; userIds: number[] }
type Person = { id: number; name: string; department: string; off: boolean; phone: boolean; blocked: boolean }
type Post = { key: string; in: string; out: string; name: string; id: number | null; people: number; night: boolean }
type Draft = Omit<Rule, "id" | "offset"> & { id: number; when: "before" | "after"; minutes: string }

const COLORS = ["#a3e635", "#38bdf8", "#f59e0b", "#f472b6", "#a78bfa", "#34d399", "#fb7185"]
const post = (route: string, body: any) =>
  fetch(`/api/admin/espace/alerts/${route}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json()).catch(() => ({ ok: false, message: "Le serveur ne répond pas." }))
const whenText = (o: number) => `${Math.abs(o)} min ${o < 0 ? "avant" : "après"} le début du poste`
const shiftText = { all: "Jour et nuit", day: "Postes de jour", night: "Postes de nuit", posts: "Choisir les horaires" } as const
const sample = (t: string) => t.replace(/\{heure\}/gi, "08:00").replace(/\{nom\}/gi, "Sami").replace(/\{minutes\}/gi, "30")

function Switch({ on, onChange, label, disabled }: { on: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} title={label} disabled={disabled} className={`al-sw${on ? " on" : ""}`} onClick={(e) => { e.stopPropagation(); onChange(!on) }}><i /></button>
}

export function AlertsPanel({ onClose }: { onClose: () => void }) {
  const [rules, setRules] = useState<Rule[]>([])
  const [people, setPeople] = useState<Person[]>([])
  const [canEdit, setCanEdit] = useState(false)
  const [loading, setLoading] = useState(true)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [busy, setBusy] = useState(false)
  const [query, setQuery] = useState("")
  const [posts, setPosts] = useState<Post[]>([])
  const [newPost, setNewPost] = useState<{ name: string; in: string; out: string } | null>(null)

  const load = useCallback(async () => {
    const d = await fetch("/api/admin/espace/alerts", { cache: "no-store" }).then((r) => r.json()).catch(() => null)
    setLoading(false)
    if (!d?.ok) return setMsg({ ok: false, text: d?.message || "Les alertes ne peuvent pas être lues." })
    setRules(d.rules); setPeople(d.people); setPosts(d.posts || []); setCanEdit(!!d.canEdit)
  }, [])
  useEffect(() => { load() }, [load])
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") (draft ? setDraft(null) : onClose()) }
    window.addEventListener("keydown", key)
    const before = document.body.style.overflow
    document.body.style.overflow = "hidden"
    return () => { window.removeEventListener("keydown", key); document.body.style.overflow = before }
  }, [draft, onClose])

  const teams = useMemo(() => {
    const q = query.trim().toLowerCase(), by = new Map<string, Person[]>()
    for (const p of people) if (!q || p.name.toLowerCase().includes(q) || p.department.toLowerCase().includes(q)) by.set(p.department, [...(by.get(p.department) || []), p])
    return [...by.entries()]
  }, [people, query])
  const allTeams = useMemo(() => { const by = new Map<string, Person[]>(); for (const p of people) by.set(p.department, [...(by.get(p.department) || []), p]); return [...by.entries()] }, [people])
  const active = people.filter((p) => !p.off).length, phones = people.filter((p) => p.phone).length

  const setOff = async (ids: number[], off: boolean) => {
    if (!ids.length) return
    const before = people
    setPeople(people.map((p) => (ids.includes(p.id) ? { ...p, off } : p)))
    const r = await post("people", { userIds: ids, off })
    if (!r.ok) { setPeople(before); setMsg({ ok: false, text: r.message || "Modification refusée." }) } else setMsg(null)
  }
  const toggleRule = async (rule: Rule, enabled: boolean) => {
    setRules(rules.map((x) => (x.id === rule.id ? { ...x, enabled } : x)))
    const r = await post("toggle", { id: rule.id, enabled })
    if (!r.ok) { setRules(rules); setMsg({ ok: false, text: r.message || "Modification refusée." }) }
  }
  const remove = async (rule: Rule) => {
    if (!window.confirm(`Supprimer l'alerte « ${rule.name} » ?`)) return
    const r = await post("delete", { id: rule.id })
    if (r.ok) { setRules(rules.filter((x) => x.id !== rule.id)); setMsg({ ok: true, text: "Alerte supprimée." }) } else setMsg({ ok: false, text: r.message || "Suppression refusée." })
  }
  const postLabel = (key: string) => { const p = posts.find((x) => x.key === key); return p?.name ? `${p.name} (${key.replace("-", " – ")})` : key.replace("-", " – ") }
  const addPost = async () => {
    if (!newPost) return
    setBusy(true)
    const r = await post("post", newPost)
    setBusy(false)
    if (!r.ok) return setMsg({ ok: false, text: r.message || "Enregistrement refusé." })
    setPosts(r.posts); setNewPost(null); setMsg({ ok: true, text: "Horaire enregistré." })
  }
  const removePost = async (p: Post) => {
    if (!p.id || !window.confirm(`Supprimer l'horaire « ${p.name} » ? Le planning des employés ne change pas.`)) return
    const r = await post("post/delete", { id: p.id })
    if (r.ok) { setPosts(r.posts); setMsg({ ok: true, text: "Horaire supprimé." }) } else setMsg({ ok: false, text: r.message || "Suppression refusée." })
  }
  const open = (rule?: Rule) => setDraft(rule
    ? { ...rule, when: rule.offset < 0 ? "before" : "after", minutes: String(Math.abs(rule.offset)) }
    : { id: 0, name: "", enabled: true, when: "before", minutes: "30", shifts: "all", posts: [], title: "Votre poste commence bientôt", body: "Bonjour {nom}, votre poste commence à {heure}. Pensez à pointer en arrivant.", target: "all", userIds: [] })
  const save = async () => {
    if (!draft) return
    const m = Math.round(Number(draft.minutes))
    if (!Number.isFinite(m) || m <= 0) return setMsg({ ok: false, text: "Écrivez le nombre de minutes." })
    setBusy(true)
    const r = await post("rule", { ...draft, offset: draft.when === "before" ? -m : m })
    setBusy(false)
    if (!r.ok) return setMsg({ ok: false, text: r.message || "Enregistrement refusé." })
    setRules((draft.id ? rules.map((x) => (x.id === r.rule.id ? r.rule : x)) : [...rules, r.rule]).sort((a: Rule, b: Rule) => a.offset - b.offset || a.id - b.id))
    setDraft(null); setMsg({ ok: true, text: "Alerte enregistrée." })
  }
  const pick = (ids: number[], on: boolean) => draft && setDraft({ ...draft, userIds: on ? [...new Set([...draft.userIds, ...ids])] : draft.userIds.filter((i) => !ids.includes(i)) })

  return (
    <div className="al" role="dialog" aria-modal="true" aria-label="Alertes des employés">
      <style>{CSS}</style>
      <div className="al-box">
        <header className="al-head">
          <div>
            <small><BellRing />Alertes</small>
            <h2>Les rappels envoyés aux employés</h2>
            <p>Chaque alerte part sur le téléphone de l'employé, tant de minutes avant ou après le début de son poste au planning, s'il n'a pas encore pointé. Jamais pendant un repos ou un congé.</p>
          </div>
          <button type="button" className="al-x" onClick={onClose} aria-label="Fermer"><X /></button>
        </header>
        <div className="al-stats">
          <span><b>{rules.filter((r) => r.enabled).length}</b> alerte{rules.filter((r) => r.enabled).length > 1 ? "s" : ""} active{rules.filter((r) => r.enabled).length > 1 ? "s" : ""}</span>
          <span><b>{active}</b> / {people.length} employés avec alertes</span>
          <span><b>{phones}</b> téléphone{phones > 1 ? "s" : ""} avec notifications</span>
        </div>
        {msg && <p className={`al-msg ${msg.ok ? "ok" : "ko"}`} role="status">{msg.text}</p>}
        {loading ? <p className="al-load"><Loader2 className="al-spin" />Chargement…</p> : (
          <div className="al-body">
            <section>
              <div className="al-sec"><h3>Alertes</h3>{canEdit && <button type="button" className="al-add" onClick={() => open()}><Plus />Nouvelle alerte</button>}</div>
              {!rules.length && <p className="al-empty">Aucune alerte. Créez-en une : par exemple un rappel 30 minutes avant le début du poste.</p>}
              <div className="al-rules">
                {rules.map((r) => (
                  <article key={r.id} className={`al-rule${r.enabled ? "" : " off"}`}>
                    <span className={`al-when ${r.offset < 0 ? "before" : "after"}`}><Clock /><b>{r.offset < 0 ? "−" : "+"}{Math.abs(r.offset)}</b>min</span>
                    <div className="al-rt">
                      <b>{r.name}</b>
                      <small>{whenText(r.offset)}</small>
                      <p>« {r.title} » — {r.body}</p>
                      <div className="al-tags">
                        <i>{r.shifts === "night" ? <Moon /> : r.shifts === "posts" ? <Clock /> : <Sun />}{r.shifts === "posts" ? r.posts.map(postLabel).join(" · ") : shiftText[r.shifts]}</i>
                        <i><Users />{r.target === "all" ? "Tous les employés" : `${r.userIds.length} employé${r.userIds.length > 1 ? "s" : ""} choisi${r.userIds.length > 1 ? "s" : ""}`}</i>
                      </div>
                    </div>
                    <div className="al-ra">
                      <Switch on={r.enabled} onChange={(v) => toggleRule(r, v)} label={r.enabled ? "Désactiver cette alerte" : "Activer cette alerte"} disabled={!canEdit} />
                      {canEdit && <div><button type="button" onClick={() => open(r)} aria-label="Modifier" title="Modifier"><Pencil /></button><button type="button" className="del" onClick={() => remove(r)} aria-label="Supprimer" title="Supprimer"><Trash2 /></button></div>}
                    </div>
                  </article>
                ))}
              </div>
            </section>
            <section>
              <div className="al-sec"><h3>Horaires de travail</h3>{canEdit && <button type="button" className="al-add ghost" onClick={() => setNewPost({ name: "", in: "08:00", out: "16:00" })}><Plus />Ajouter un horaire</button>}</div>
              <p className="al-hint">Les horaires utilisés dans le planning apparaissent ici tout seuls. Donnez-leur un nom, ou ajoutez les vôtres : ils servent à choisir pour quels postes une alerte part, et se retrouvent dans « Horaires » du planning.</p>
              {newPost && (
                <form className="al-np" onSubmit={(e) => { e.preventDefault(); addPost() }}>
                  <label>Nom<input value={newPost.name} maxLength={40} autoFocus placeholder="Ménage matin" onChange={(e) => setNewPost({ ...newPost, name: e.target.value })} /></label>
                  <label>Début<input value={newPost.in} maxLength={5} inputMode="numeric" placeholder="06:00" onChange={(e) => setNewPost({ ...newPost, in: e.target.value })} /></label>
                  <label>Fin<input value={newPost.out} maxLength={5} inputMode="numeric" placeholder="14:00" onChange={(e) => setNewPost({ ...newPost, out: e.target.value })} /></label>
                  <button type="submit" className="al-add" disabled={busy}><Check />Enregistrer</button>
                  <button type="button" className="al-add ghost" onClick={() => setNewPost(null)}>Annuler</button>
                </form>
              )}
              {!posts.length && <p className="al-empty">Aucun horaire pour l'instant.</p>}
              <div className="al-posts">
                {posts.map((p) => (
                  <div key={p.key} className={`al-post${p.night ? " night" : ""}`}>
                    {p.night ? <Moon /> : <Sun />}
                    <div><b>{p.in} – {p.out}</b><small>{p.name || "Sans nom"} · {p.people} employé{p.people > 1 ? "s" : ""} cette semaine</small></div>
                    {canEdit && !p.id && <button type="button" onClick={() => setNewPost({ name: "", in: p.in, out: p.out })} aria-label="Nommer cet horaire" title="Donner un nom"><Pencil /></button>}
                    {canEdit && p.id && <button type="button" className="del" onClick={() => removePost(p)} aria-label="Supprimer cet horaire" title="Supprimer"><Trash2 /></button>}
                  </div>
                ))}
              </div>
            </section>
            <section>
              <div className="al-sec"><h3>Employés</h3><label className="al-search"><Search /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Chercher un employé" aria-label="Chercher un employé" /></label></div>
              <p className="al-hint">Interrupteur éteint : l'employé ne reçoit aucune alerte. <Smartphone /> = son téléphone a activé les notifications ; sans cela rien ne peut lui arriver.</p>
              <div className="al-teams">
                {teams.map(([team, list]) => {
                  const n = allTeams.findIndex(([t]) => t === team), on = list.filter((p) => !p.off).length
                  return (
                    <div key={team} className="al-team" style={{ ["--c" as any]: COLORS[n % COLORS.length] }}>
                      <div className="al-th">
                        <em>{String(n + 1).padStart(2, "0")}</em>
                        <div><b>{team}</b><small>{list.length} employé{list.length > 1 ? "s" : ""} · {on} avec alertes</small></div>
                        <Switch on={on === list.length} onChange={(v) => setOff(list.map((p) => p.id), !v)} label={on === list.length ? "Couper les alertes de toute l'équipe" : "Activer les alertes de toute l'équipe"} />
                      </div>
                      <ul>
                        {list.map((p) => (
                          <li key={p.id} className={p.off ? "off" : ""}>
                            <span className="al-av">{p.name.charAt(0).toUpperCase()}</span>
                            <div><b>{p.name}</b><small>{p.blocked ? "Compte bloqué" : p.phone ? <><Smartphone />Notifications activées</> : <><BellOff />Notifications non activées</>}</small></div>
                            <Switch on={!p.off} onChange={(v) => setOff([p.id], !v)} label={p.off ? `Activer les alertes de ${p.name}` : `Couper les alertes de ${p.name}`} />
                          </li>
                        ))}
                      </ul>
                    </div>
                  )
                })}
              </div>
            </section>
          </div>
        )}
      </div>

      {draft && (
        <div className="al-pop" onMouseDown={(e) => { if (e.target === e.currentTarget) setDraft(null) }}>
          <form className="al-form" onSubmit={(e) => { e.preventDefault(); save() }}>
            <div className="al-fh"><h3>{draft.id ? "Modifier l'alerte" : "Nouvelle alerte"}</h3><button type="button" className="al-x" onClick={() => setDraft(null)} aria-label="Fermer"><X /></button></div>
            <label>Nom de l'alerte <span>(facultatif)</span><input value={draft.name} maxLength={60} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="Rappel avant le poste" /></label>
            <div className="al-row">
              <div className="al-f">Quand
                <div className="al-seg">
                  <button type="button" className={draft.when === "before" ? "on" : ""} onClick={() => setDraft({ ...draft, when: "before" })}>Avant le début</button>
                  <button type="button" className={draft.when === "after" ? "on" : ""} onClick={() => setDraft({ ...draft, when: "after" })}>Après le début</button>
                </div>
              </div>
              <label className="al-min">Minutes<input type="number" inputMode="numeric" min={1} max={240} value={draft.minutes} onChange={(e) => setDraft({ ...draft, minutes: e.target.value })} /></label>
            </div>
            <p className="al-ex">Exemple : poste à 08:00 → alerte à {(() => { const m = Math.round(Number(draft.minutes)) || 0, t = (480 + (draft.when === "before" ? -m : m) + 1440) % 1440; return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}` })()}{draft.when === "after" ? ", seulement s'il n'a pas pointé" : ""}.</p>
            <div className="al-f">Postes concernés
              <div className="al-seg">
                {(["all", "day", "night", "posts"] as const).map((k) => <button key={k} type="button" className={draft.shifts === k ? "on" : ""} onClick={() => setDraft({ ...draft, shifts: k })}>{k === "night" ? <Moon /> : k === "day" ? <Sun /> : k === "posts" ? <Clock /> : null}{shiftText[k]}{k === "posts" && draft.shifts === "posts" ? ` (${draft.posts.length})` : ""}</button>)}
              </div>
            </div>
            {draft.shifts === "posts" && (
              <div className="al-pick"><div><div>
                {posts.map((p) => { const on = draft.posts.includes(p.key); return <button key={p.key} type="button" className={on ? "on" : ""} aria-pressed={on} onClick={() => setDraft({ ...draft, posts: on ? draft.posts.filter((k) => k !== p.key) : [...draft.posts, p.key] })}>{on && <Check />}{p.name ? `${p.name} · ` : ""}{p.in} – {p.out}</button> })}
                {!posts.length && <span>Aucun horaire : ajoutez-en dans « Horaires de travail ».</span>}
              </div></div></div>
            )}
            <label>Titre<input value={draft.title} maxLength={60} onChange={(e) => setDraft({ ...draft, title: e.target.value })} /></label>
            <label>Texte<textarea value={draft.body} maxLength={240} rows={3} onChange={(e) => setDraft({ ...draft, body: e.target.value })} /></label>
            <p className="al-ex">Écrivez <code>{"{heure}"}</code> pour l'heure du poste et <code>{"{nom}"}</code> pour le nom de l'employé.</p>
            <div className="al-prev"><BellRing /><div><b>{sample(draft.title) || "Titre"}</b><span>{sample(draft.body) || "Texte de l'alerte"}</span></div></div>
            <div className="al-f">Destinataires
              <div className="al-seg">
                <button type="button" className={draft.target === "all" ? "on" : ""} onClick={() => setDraft({ ...draft, target: "all" })}>Tous les employés</button>
                <button type="button" className={draft.target === "some" ? "on" : ""} onClick={() => setDraft({ ...draft, target: "some" })}>Choisir{draft.target === "some" ? ` (${draft.userIds.length})` : ""}</button>
              </div>
            </div>
            {draft.target === "some" && (
              <div className="al-pick">
                {allTeams.map(([team, list]) => {
                  const ids = list.map((p) => p.id), all = ids.every((i) => draft.userIds.includes(i))
                  return (
                    <div key={team}>
                      <button type="button" className="al-pt" onClick={() => pick(ids, !all)}><CheckCheck />{team}<small>{ids.filter((i) => draft.userIds.includes(i)).length}/{ids.length}</small></button>
                      <div>{list.map((p) => { const on = draft.userIds.includes(p.id); return <button key={p.id} type="button" className={on ? "on" : ""} aria-pressed={on} onClick={() => pick([p.id], !on)}>{on && <Check />}{p.name}</button> })}</div>
                    </div>
                  )
                })}
              </div>
            )}
            <div className="al-fa">
              <label className="al-en"><Switch on={draft.enabled} onChange={(v) => setDraft({ ...draft, enabled: v })} label="Alerte active" />Alerte active</label>
              <button type="button" className="al-b" onClick={() => setDraft(null)}>Annuler</button>
              <button type="submit" className="al-b pri" disabled={busy}>{busy ? <Loader2 className="al-spin" /> : <Check />}Enregistrer</button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}

const CSS = `
.al{position:fixed;inset:0;z-index:90;background:rgba(3,20,13,.6);backdrop-filter:blur(6px);display:flex;justify-content:center;padding:16px;overflow:auto;font-family:inherit}
.al *{box-sizing:border-box}
.al svg{width:16px;height:16px;flex:none}
.al-box{width:100%;max-width:1180px;margin:auto;border-radius:28px;color:#eaf5ee;padding:26px;background:radial-gradient(circle at 1px 1px,rgba(255,255,255,.07) 1px,transparent 0) 0 0/22px 22px,linear-gradient(170deg,#1f5a34 0%,#0d2417 45%,#071710 100%);box-shadow:0 40px 90px -30px rgba(0,0,0,.8)}
.al-head{display:flex;gap:16px;align-items:flex-start;justify-content:space-between}
.al-head small{display:flex;align-items:center;gap:8px;font-size:12px;font-weight:800;letter-spacing:.3em;text-transform:uppercase;color:#bef264}
.al-head h2{margin:8px 0 6px;font-size:26px;font-weight:800;letter-spacing:-.02em;color:#fff}
.al-head p{margin:0;max-width:720px;font-size:14px;line-height:1.55;color:#a9c4b4}
.al-x{width:40px;height:40px;border-radius:12px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.06);color:#fff;display:flex;align-items:center;justify-content:center;cursor:pointer;flex:none}
.al-x:hover{background:rgba(255,255,255,.14)}
.al-stats{display:flex;flex-wrap:wrap;gap:10px;margin:18px 0 6px}
.al-stats span{padding:9px 14px;border-radius:14px;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.05);font-size:13px;color:#a9c4b4}
.al-stats b{font-size:17px;color:#fff;margin-right:5px}
.al-msg{margin:12px 0 0;padding:10px 14px;border-radius:12px;font-size:13px;font-weight:700}
.al-msg.ok{background:rgba(163,230,53,.14);color:#d9f99d}.al-msg.ko{background:rgba(248,113,113,.16);color:#fecaca}
.al-load{display:flex;align-items:center;gap:10px;padding:40px 0;justify-content:center;color:#a9c4b4}
.al-spin{animation:al-spin 1s linear infinite}@keyframes al-spin{to{transform:rotate(360deg)}}
.al-body{display:grid;gap:26px;margin-top:18px}
.al-sec{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:12px;flex-wrap:wrap}
.al-sec h3{margin:0;font-size:17px;font-weight:800;color:#fff}
.al-add{display:inline-flex;align-items:center;gap:8px;padding:10px 16px;border-radius:12px;border:0;background:#bef264;color:#0d2417;font-weight:800;font-size:13px;cursor:pointer}
.al-add:hover{background:#d9f99d}
.al-add.ghost{background:rgba(255,255,255,.08);color:#eaf5ee;border:1px solid rgba(255,255,255,.18)}.al-add.ghost:hover{background:rgba(255,255,255,.16)}
.al-add:disabled{opacity:.6}
.al-np{display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end;padding:14px;margin-bottom:12px;border-radius:18px;border:1px solid rgba(255,255,255,.14);background:rgba(4,18,12,.55)}
.al-np label{display:grid;gap:5px;font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.06em;color:#bef264;flex:1;min-width:110px}
.al-np label:first-child{flex:2;min-width:180px}
.al-np input{height:42px;border-radius:12px;border:1px solid rgba(255,255,255,.2);background:rgba(255,255,255,.08);color:#fff;padding:0 12px;font-size:15px;font-family:inherit;width:100%}
.al-np input::placeholder{color:#8aa698}
.al-posts{display:grid;gap:10px;grid-template-columns:repeat(auto-fill,minmax(250px,1fr))}
.al-post{display:flex;align-items:center;gap:12px;padding:12px 14px;border-radius:16px;border:1px solid rgba(255,255,255,.12);background:rgba(4,18,12,.55)}
.al-post>svg{width:20px;height:20px;color:#fbbf24}.al-post.night>svg{color:#a5b4fc}
.al-post div{flex:1;min-width:0}.al-post b{display:block;font-size:15px;color:#fff;font-variant-numeric:tabular-nums}
.al-post small{display:block;font-size:12px;color:#a9c4b4;line-height:1.35}
.al-post button{flex:none;width:32px;height:32px;border-radius:10px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.05);color:#d7e8dd;display:flex;align-items:center;justify-content:center;cursor:pointer}
.al-post button:hover{background:rgba(255,255,255,.14)}.al-post button.del:hover{background:rgba(248,113,113,.25);color:#fecaca}
.al-pick span{font-size:13px;color:#4d665d}
.al-empty,.al-hint{font-size:13px;color:#a9c4b4;margin:0 0 12px;line-height:1.5}
.al-hint svg{width:13px;height:13px;display:inline;vertical-align:-2px}
.al-rules{display:grid;gap:12px;grid-template-columns:repeat(auto-fill,minmax(330px,1fr))}
.al-rule{display:flex;gap:14px;padding:16px;border-radius:20px;border:1px solid rgba(255,255,255,.12);background:rgba(4,18,12,.55)}
.al-rule.off{opacity:.55}
.al-when{flex:none;width:64px;height:64px;border-radius:18px;display:flex;flex-direction:column;align-items:center;justify-content:center;font-size:10px;font-weight:800;text-transform:uppercase;color:#0d2417;line-height:1.1}
.al-when svg{width:13px;height:13px;margin-bottom:2px}.al-when b{font-size:17px}
.al-when.before{background:#38bdf8}.al-when.after{background:#fbbf24}
.al-rt{min-width:0;flex:1}
.al-rt>b{display:block;font-size:15px;color:#fff}
.al-rt>small{display:block;font-size:12px;color:#bef264;font-weight:700;margin-top:2px}
.al-rt p{margin:8px 0;font-size:12.5px;line-height:1.45;color:#a9c4b4;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.al-tags{display:flex;flex-wrap:wrap;gap:6px}
.al-tags i{display:inline-flex;align-items:center;gap:5px;font-style:normal;font-size:11px;font-weight:700;padding:4px 9px;border-radius:999px;background:rgba(255,255,255,.08);color:#d7e8dd}
.al-tags svg{width:12px;height:12px}
.al-ra{display:flex;flex-direction:column;align-items:flex-end;justify-content:space-between;gap:10px}
.al-ra div{display:flex;gap:6px}
.al-ra div button{width:32px;height:32px;border-radius:10px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.05);color:#d7e8dd;display:flex;align-items:center;justify-content:center;cursor:pointer}
.al-ra div button:hover{background:rgba(255,255,255,.14)}.al-ra div button.del:hover{background:rgba(248,113,113,.25);color:#fecaca}
.al-sw{flex:none;width:52px;height:32px;border-radius:999px;border:0;padding:2px;background:#4b5a52;cursor:pointer;transition:background .2s}
.al-sw i{display:block;width:28px;height:28px;border-radius:50%;background:#fff;box-shadow:0 2px 5px rgba(0,0,0,.35);transition:transform .2s}
.al-sw.on{background:#34c759}.al-sw.on i{transform:translateX(20px)}
.al-sw:disabled{opacity:.5;cursor:not-allowed}
.al-sw:focus-visible,.al button:focus-visible,.al input:focus-visible,.al textarea:focus-visible{outline:2px solid #bef264;outline-offset:2px}
.al-search{display:flex;align-items:center;gap:8px;padding:0 12px;height:40px;border-radius:12px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.06);color:#a9c4b4}
.al-search input{background:none;border:0;outline:0;color:#fff;font-size:14px;width:190px}.al-search input::placeholder{color:#8aa698}
.al-teams{display:grid;gap:14px;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));align-items:start}
.al-team{border-radius:22px;border:1px solid rgba(255,255,255,.12);background:rgba(4,18,12,.55);padding:16px}
.al-th{display:flex;align-items:center;gap:12px;margin-bottom:12px}
.al-th em{flex:none;width:44px;height:44px;border-radius:14px;background:var(--c);color:#0d2417;font-style:normal;font-weight:900;display:flex;align-items:center;justify-content:center}
.al-th div{flex:1;min-width:0}.al-th b{display:block;font-size:15px;color:#fff}.al-th small{font-size:12px;color:#a9c4b4}
.al-team ul{list-style:none;margin:0;padding:0 0 0 12px;border-left:2px dashed var(--c);display:grid;gap:8px;max-height:420px;overflow:auto}
.al-team li{display:flex;align-items:center;gap:10px;padding:9px 10px;border-radius:16px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.03)}
.al-team li.off b{color:#8aa698}
.al-av{flex:none;width:38px;height:38px;border-radius:12px;background:linear-gradient(155deg,#16a36a,#0b5c3c);border:2px solid #d9b665;color:#fff;font-weight:800;display:flex;align-items:center;justify-content:center}
.al-team li div{flex:1;min-width:0}
.al-team li b{display:block;font-size:14px;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.al-team li small{display:flex;align-items:center;gap:5px;font-size:11px;color:#8aa698}.al-team li small svg{width:11px;height:11px}
.al-pop{position:fixed;inset:0;z-index:95;background:rgba(3,20,13,.65);display:flex;justify-content:center;padding:16px;overflow:auto}
.al-form{width:100%;max-width:560px;margin:auto;background:#fff;color:#12332a;border-radius:24px;padding:22px;display:grid;gap:14px;box-shadow:0 30px 70px -20px rgba(0,0,0,.7)}
.al-fh{display:flex;align-items:center;justify-content:space-between}.al-fh h3{margin:0;font-size:19px;font-weight:800}
.al-form .al-x{border-color:#cfe3d8;background:#f4f8f5;color:#12332a}
.al-form label,.al-f{display:grid;gap:6px;font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:.06em;color:#1f6f54}
.al-form label span{text-transform:none;font-weight:600;color:#6b8378;letter-spacing:0}
.al-form input,.al-form textarea{width:100%;border:1px solid #b9cfc4;border-radius:12px;padding:11px 12px;font-size:15px;font-family:inherit;color:#12332a;background:#fff;text-transform:none;font-weight:500;letter-spacing:0;resize:vertical}
.al-row{display:grid;grid-template-columns:1fr 110px;gap:12px;align-items:end}
.al-seg{display:flex;flex-wrap:wrap;gap:6px;padding:4px;border-radius:14px;background:#e6f3ec}
.al-seg button{flex:1;display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:40px;padding:0 10px;border:0;border-radius:10px;background:none;font-size:13px;font-weight:700;color:#4d665d;cursor:pointer;text-transform:none;letter-spacing:0;white-space:nowrap}
.al-seg button.on{background:#1f6f54;color:#fff}
.al-ex{margin:-6px 0 0;font-size:12.5px;color:#4d665d;line-height:1.5}
.al-ex code{background:#e6f3ec;padding:1px 6px;border-radius:6px;font-weight:700;color:#1f6f54}
.al-prev{display:flex;gap:12px;padding:12px 14px;border-radius:16px;background:#12332a;color:#fff}
.al-prev svg{width:20px;height:20px;color:#bef264;margin-top:2px}
.al-prev b{display:block;font-size:14px}.al-prev span{font-size:13px;color:#cfe3d8;line-height:1.4}
.al-pick{max-height:260px;overflow:auto;display:grid;gap:12px;padding:12px;border:1px solid #cfe3d8;border-radius:14px}
.al-pt{display:flex;align-items:center;gap:8px;border:0;background:none;font-size:13px;font-weight:800;color:#12332a;cursor:pointer;padding:0;margin-bottom:6px}
.al-pt small{color:#6b8378;font-weight:700}
.al-pick div div{display:flex;flex-wrap:wrap;gap:6px}
.al-pick div div button{display:inline-flex;align-items:center;gap:5px;padding:7px 11px;border-radius:999px;border:1px solid #b9cfc4;background:#fff;font-size:12.5px;font-weight:600;color:#12332a;cursor:pointer}
.al-pick div div button.on{background:#1f6f54;border-color:#1f6f54;color:#fff}
.al-pick svg{width:13px;height:13px}
.al-fa{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.al-en{display:flex!important;grid-template-columns:none;align-items:center;gap:10px;margin-right:auto;text-transform:none!important;font-size:14px!important;letter-spacing:0!important;color:#12332a!important}
.al-b{display:inline-flex;align-items:center;gap:8px;min-height:44px;padding:0 18px;border-radius:12px;border:1px solid #b9cfc4;background:#fff;font-weight:800;font-size:14px;color:#12332a;cursor:pointer}
.al-b.pri{background:#1f6f54;border-color:#1f6f54;color:#fff}.al-b:disabled{opacity:.6}
@media(max-width:640px){.al{padding:0}.al-box{border-radius:0;padding:18px 14px;min-height:100%}.al-head h2{font-size:21px}.al-rules,.al-teams{grid-template-columns:1fr}.al-search{flex:1}.al-search input{width:100%}.al-pop{padding:0}.al-form{border-radius:0;min-height:100%;align-content:start}.al-row{grid-template-columns:1fr}.al-team ul{max-height:none}}
@media(prefers-reduced-motion:reduce){.al-sw,.al-sw i{transition:none}.al-spin{animation:none}}
`
