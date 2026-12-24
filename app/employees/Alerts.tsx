"use client"

/**
 * Employés → Alertes (shown inside the page, in place of the list of employees).
 * 1. The admin picks an alert card (or creates one): when it goes, for which work times, with which text.
 * 2. Below, the employees by team, each with a switch like on an iPhone: on = this employee receives the chosen alert.
 */
import { useCallback, useEffect, useMemo, useState } from "react"
import { BellRing, X, Plus, Pencil, Trash2, Sun, Moon, Clock, Users, Loader2, Check, Smartphone, BellOff, ChevronDown, ChevronUp } from "lucide-react"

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

/** `visible`: the employees left by the search and the team filter of the page (all of them when absent). */
export function AlertsPanel({ visible }: { visible?: Set<number> }) {
  const [rules, setRules] = useState<Rule[]>([])
  const [people, setPeople] = useState<Person[]>([])
  const [posts, setPosts] = useState<Post[]>([])
  const [canEdit, setCanEdit] = useState(false)
  const [loading, setLoading] = useState(true)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [sel, setSel] = useState<number | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [busy, setBusy] = useState(false)
  const [showPosts, setShowPosts] = useState(false)
  const [newPost, setNewPost] = useState<{ name: string; in: string; out: string } | null>(null)

  const load = useCallback(async () => {
    const d = await fetch("/api/admin/espace/alerts", { cache: "no-store" }).then((r) => r.json()).catch(() => null)
    setLoading(false)
    if (!d?.ok) return setMsg({ ok: false, text: d?.message || "Les alertes ne peuvent pas être lues." })
    setRules(d.rules); setPeople(d.people); setPosts(d.posts || []); setCanEdit(!!d.canEdit)
    setSel((now) => now ?? (d.rules.find((r: Rule) => r.enabled) || d.rules[0])?.id ?? null)
  }, [])
  useEffect(() => { load() }, [load])

  const rule = rules.find((r) => r.id === sel) || null
  const gets = useCallback((p: Person) => !!rule && (rule.target === "all" || rule.userIds.includes(p.id)), [rule])
  const allTeams = useMemo(() => { const by = new Map<string, Person[]>(); for (const p of people) by.set(p.department, [...(by.get(p.department) || []), p]); return [...by.entries()] }, [people])
  const teams = useMemo(() => allTeams.map(([t, list]) => [t, list.filter((p) => !visible || visible.has(p.id))] as [string, Person[]]).filter(([, list]) => list.length), [allTeams, visible])
  const receivers = people.filter(gets).length

  const setReceivers = async (ids: number[], on: boolean) => {
    if (!rule || !ids.length) return
    const before = rules
    const current = new Set(rule.target === "all" ? people.map((p) => p.id) : rule.userIds)
    ids.forEach((i) => (on ? current.add(i) : current.delete(i)))
    setRules(rules.map((x) => (x.id === rule.id ? { ...x, target: "some", userIds: [...current] } : x)))
    const r = await post("recipients", { id: rule.id, userIds: ids, on })
    if (!r.ok) { setRules(before); setMsg({ ok: false, text: r.message || "Modification refusée." }) } else { setRules((now) => now.map((x) => (x.id === r.rule.id ? r.rule : x))); setMsg(null) }
  }
  const toggleRule = async (r0: Rule, enabled: boolean) => {
    setRules(rules.map((x) => (x.id === r0.id ? { ...x, enabled } : x)))
    const r = await post("toggle", { id: r0.id, enabled })
    if (!r.ok) { setRules(rules); setMsg({ ok: false, text: r.message || "Modification refusée." }) }
  }
  const remove = async (r0: Rule) => {
    if (!window.confirm(`Supprimer l'alerte « ${r0.name} » ?`)) return
    const r = await post("delete", { id: r0.id })
    if (!r.ok) return setMsg({ ok: false, text: r.message || "Suppression refusée." })
    const left = rules.filter((x) => x.id !== r0.id)
    setRules(left); if (sel === r0.id) setSel(left[0]?.id ?? null); setMsg({ ok: true, text: "Alerte supprimée." })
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
  const open = (r0?: Rule) => setDraft(r0
    ? { ...r0, when: r0.offset < 0 ? "before" : "after", minutes: String(Math.abs(r0.offset)) }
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
    setSel(r.rule.id); setDraft(null)
    setMsg({ ok: true, text: draft.id ? "Alerte enregistrée." : "Alerte créée. Choisissez maintenant, plus bas, les employés qui la reçoivent." })
  }

  return (
    <section className="al" aria-label="Alertes des employés">
      <style>{CSS}</style>
      <div className="al-box">
        <header className="al-head">
          <div>
            <small><BellRing />Alertes</small>
            <h2>Les rappels envoyés aux employés</h2>
            <p>1. Choisissez une alerte. 2. Allumez, plus bas, les employés qui la reçoivent. Elle part sur leur téléphone s'ils n'ont pas encore pointé, jamais pendant un repos ou un congé.</p>
          </div>
          {canEdit && <button type="button" className="al-add" onClick={() => open()}><Plus />Nouvelle alerte</button>}
        </header>
        {msg && <p className={`al-msg ${msg.ok ? "ok" : "ko"}`} role="status">{msg.text}</p>}
        {loading ? <p className="al-load"><Loader2 className="al-spin" />Chargement…</p> : (
          <div className="al-body">
            <section>
              <div className="al-sec"><h3><em>1</em>Choisissez l'alerte</h3></div>
              {!rules.length && <p className="al-empty">Aucune alerte. Créez-en une : par exemple un rappel 30 minutes avant le début du poste.</p>}
              <div className="al-rules">
                {rules.map((r) => (
                  <article key={r.id} role="button" tabIndex={0} aria-pressed={sel === r.id} className={`al-rule${r.enabled ? "" : " off"}${sel === r.id ? " sel" : ""}`}
                    onClick={() => setSel(r.id)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSel(r.id) } }}>
                    <span className={`al-when ${r.offset < 0 ? "before" : "after"}`}><Clock /><b>{r.offset < 0 ? "−" : "+"}{Math.abs(r.offset)}</b>min</span>
                    <div className="al-rt">
                      <b>{r.name}</b>
                      <small>{whenText(r.offset)}</small>
                      <p>« {r.title} » — {r.body}</p>
                      <div className="al-tags">
                        <i>{r.shifts === "night" ? <Moon /> : r.shifts === "posts" ? <Clock /> : <Sun />}{r.shifts === "posts" ? r.posts.map(postLabel).join(" · ") : shiftText[r.shifts]}</i>
                        <i><Users />{r.target === "all" ? "Tous les employés" : `${r.userIds.length} employé${r.userIds.length > 1 ? "s" : ""}`}</i>
                      </div>
                    </div>
                    <div className="al-ra">
                      <Switch on={r.enabled} onChange={(v) => toggleRule(r, v)} label={r.enabled ? "Désactiver cette alerte" : "Activer cette alerte"} disabled={!canEdit} />
                      {canEdit && <div><button type="button" onClick={(e) => { e.stopPropagation(); open(r) }} aria-label="Modifier" title="Modifier"><Pencil /></button><button type="button" className="del" onClick={(e) => { e.stopPropagation(); remove(r) }} aria-label="Supprimer" title="Supprimer"><Trash2 /></button></div>}
                    </div>
                  </article>
                ))}
              </div>

              {draft && (
                <form className="al-form" onSubmit={(e) => { e.preventDefault(); save() }}>
                  <div className="al-fh"><h3>{draft.id ? "Modifier l'alerte" : "Nouvelle alerte"}</h3><button type="button" className="al-x" onClick={() => setDraft(null)} aria-label="Fermer"><X /></button></div>
                  <div className="al-cols">
                    <div className="al-col">
                      <div className="al-row">
                        <div className="al-f">Quand
                          <div className="al-seg">
                            <button type="button" className={draft.when === "before" ? "on" : ""} onClick={() => setDraft({ ...draft, when: "before" })}>Avant le début</button>
                            <button type="button" className={draft.when === "after" ? "on" : ""} onClick={() => setDraft({ ...draft, when: "after" })}>Après le début</button>
                          </div>
                        </div>
                        <label className="al-min">Minutes<input type="number" inputMode="numeric" min={1} max={240} value={draft.minutes} onChange={(e) => setDraft({ ...draft, minutes: e.target.value })} /></label>
                      </div>
                      <p className="al-ex">Exemple : poste à 08:00 → alerte à {(() => { const m = Math.round(Number(draft.minutes)) || 0, t = (480 + (draft.when === "before" ? -m : m) + 1440) % 1440; return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}` })()}, seulement s'il n'a pas encore pointé.</p>
                      <div className="al-f">Postes concernés
                        <div className="al-seg">
                          {(["all", "day", "night", "posts"] as const).map((k) => <button key={k} type="button" className={draft.shifts === k ? "on" : ""} onClick={() => setDraft({ ...draft, shifts: k })}>{k === "night" ? <Moon /> : k === "day" ? <Sun /> : k === "posts" ? <Clock /> : null}{shiftText[k]}{k === "posts" && draft.shifts === "posts" ? ` (${draft.posts.length})` : ""}</button>)}
                        </div>
                      </div>
                      {draft.shifts === "posts" && (
                        <div className="al-pick">
                          {posts.map((p) => { const on = draft.posts.includes(p.key); return <button key={p.key} type="button" className={on ? "on" : ""} aria-pressed={on} onClick={() => setDraft({ ...draft, posts: on ? draft.posts.filter((k) => k !== p.key) : [...draft.posts, p.key] })}>{on && <Check />}{p.name ? `${p.name} · ` : ""}{p.in} – {p.out}</button> })}
                          {!posts.length && <span>Aucun horaire : ajoutez-en dans « Horaires de travail ».</span>}
                        </div>
                      )}
                    </div>
                    <div className="al-col">
                      <label>Titre<input value={draft.title} maxLength={60} onChange={(e) => setDraft({ ...draft, title: e.target.value })} /></label>
                      <label>Texte<textarea value={draft.body} maxLength={240} rows={3} onChange={(e) => setDraft({ ...draft, body: e.target.value })} /></label>
                      <p className="al-ex">Écrivez <code>{"{heure}"}</code> pour l'heure du poste et <code>{"{nom}"}</code> pour le nom de l'employé.</p>
                      <div className="al-prev"><BellRing /><div><b>{sample(draft.title) || "Titre"}</b><span>{sample(draft.body) || "Texte de l'alerte"}</span></div></div>
                    </div>
                  </div>
                  <div className="al-fa">
                    <label className="al-en"><Switch on={draft.enabled} onChange={(v) => setDraft({ ...draft, enabled: v })} label="Alerte active" />Alerte active</label>
                    <button type="button" className="al-b" onClick={() => setDraft(null)}>Annuler</button>
                    <button type="submit" className="al-b pri" disabled={busy}>{busy ? <Loader2 className="al-spin" /> : <Check />}Enregistrer</button>
                  </div>
                </form>
              )}
            </section>

            <section>
              <div className="al-sec">
                <h3><em>2</em>{rule ? <>Qui reçoit « {rule.name} » ?</> : "Choisissez d'abord une alerte"}</h3>
                {rule && <span className="al-count"><b>{receivers}</b> / {people.length} employés</span>}
              </div>
              {rule && <p className="al-hint">Interrupteur allumé : l'employé reçoit cette alerte. <Smartphone /> = son téléphone a activé les notifications ; sans cela rien ne peut lui arriver (vous le verrez dans « Suivi notifications »).</p>}
              {rule && (
                <div className="al-teams">
                  {teams.map(([team, list]) => {
                    const n = allTeams.findIndex(([t]) => t === team), on = list.filter(gets).length
                    return (
                      <div key={team} className="al-team" style={{ ["--c" as any]: COLORS[n % COLORS.length] }}>
                        <div className="al-th">
                          <em>{String(n + 1).padStart(2, "0")}</em>
                          <div><b>{team}</b><small>{list.length} employé{list.length > 1 ? "s" : ""} · {on} reçoi{on > 1 ? "vent" : "t"} l'alerte</small></div>
                          <Switch on={on === list.length} disabled={!canEdit} onChange={(v) => setReceivers(list.map((p) => p.id), v)} label={on === list.length ? "Retirer toute l'équipe de cette alerte" : "Envoyer cette alerte à toute l'équipe"} />
                        </div>
                        <ul>
                          {list.map((p) => (
                            <li key={p.id} className={gets(p) ? "" : "off"}>
                              <span className="al-av">{p.name.charAt(0).toUpperCase()}</span>
                              <div><b>{p.name}</b><small>{p.blocked ? "Compte bloqué" : p.phone ? <><Smartphone />Notifications activées</> : <><BellOff />Notifications non activées</>}</small></div>
                              <Switch on={gets(p)} disabled={!canEdit} onChange={(v) => setReceivers([p.id], v)} label={gets(p) ? `Retirer ${p.name} de cette alerte` : `Envoyer cette alerte à ${p.name}`} />
                            </li>
                          ))}
                        </ul>
                      </div>
                    )
                  })}
                  {!teams.length && <p className="al-empty">Aucun employé ne correspond à la recherche.</p>}
                </div>
              )}
            </section>

            <section>
              <button type="button" className="al-fold" aria-expanded={showPosts} onClick={() => setShowPosts(!showPosts)}><Clock />Horaires de travail<small>{posts.length} horaire{posts.length > 1 ? "s" : ""}</small>{showPosts ? <ChevronUp /> : <ChevronDown />}</button>
              {showPosts && (
                <>
                  <p className="al-hint" style={{ marginTop: 12 }}>Les horaires utilisés dans le planning apparaissent ici tout seuls. Donnez-leur un nom, ou ajoutez les vôtres : ils servent à choisir pour quels postes une alerte part, et se retrouvent dans « Horaires » du planning.</p>
                  {canEdit && !newPost && <button type="button" className="al-add ghost" style={{ marginBottom: 12 }} onClick={() => setNewPost({ name: "", in: "08:00", out: "16:00" })}><Plus />Ajouter un horaire</button>}
                  {newPost && (
                    <form className="al-np" onSubmit={(e) => { e.preventDefault(); addPost() }}>
                      <label>Nom<input value={newPost.name} maxLength={40} autoFocus placeholder="Ménage matin" onChange={(e) => setNewPost({ ...newPost, name: e.target.value })} /></label>
                      <label>Début<input value={newPost.in} maxLength={5} inputMode="numeric" placeholder="06:00" onChange={(e) => setNewPost({ ...newPost, in: e.target.value })} /></label>
                      <label>Fin<input value={newPost.out} maxLength={5} inputMode="numeric" placeholder="14:00" onChange={(e) => setNewPost({ ...newPost, out: e.target.value })} /></label>
                      <button type="submit" className="al-add" disabled={busy}><Check />Enregistrer</button>
                      <button type="button" className="al-add ghost" onClick={() => setNewPost(null)}>Annuler</button>
                    </form>
                  )}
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
                </>
              )}
            </section>
          </div>
        )}
      </div>
    </section>
  )
}

const CSS = `
.al{display:block;font-family:inherit}
.al *{box-sizing:border-box}
.al svg{width:16px;height:16px;flex:none}
.al-box{width:100%;border-radius:28px;color:#eaf5ee;padding:26px;background:radial-gradient(circle at 1px 1px,rgba(255,255,255,.07) 1px,transparent 0) 0 0/22px 22px,linear-gradient(170deg,#1f5a34 0%,#0d2417 45%,#071710 100%);box-shadow:0 40px 90px -30px rgba(0,0,0,.8)}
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
.al-rule.sel{border-color:#bef264;box-shadow:0 0 0 2px #bef264 inset,0 14px 30px -18px rgba(190,242,100,.7);background:rgba(20,50,30,.75)}
.al-rule{cursor:pointer;display:flex;gap:14px;padding:16px;border-radius:20px;border:1px solid rgba(255,255,255,.12);background:rgba(4,18,12,.55)}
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
.al-form{margin-top:14px;background:#fff;color:#12332a;border-radius:24px;padding:22px;display:grid;gap:14px}
.al-cols{display:grid;grid-template-columns:1fr 1fr;gap:22px}.al-col{display:grid;gap:14px;align-content:start}
.al-sec h3 em{display:inline-grid;place-items:center;width:26px;height:26px;margin-right:10px;border-radius:50%;background:#bef264;color:#0d2417;font-style:normal;font-size:13px;font-weight:900}
.al-count{font-size:13px;color:#a9c4b4}.al-count b{font-size:17px;color:#fff}
.al-fold{display:flex;align-items:center;gap:10px;width:100%;padding:14px 16px;border-radius:16px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.05);color:#fff;font-size:15px;font-weight:800;cursor:pointer;text-align:left}
.al-fold small{margin-right:auto;font-size:12px;font-weight:600;color:#a9c4b4}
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
.al-pick{display:flex;flex-wrap:wrap;gap:6px;padding:12px;border:1px solid #cfe3d8;border-radius:14px}
.al-pt{display:flex;align-items:center;gap:8px;border:0;background:none;font-size:13px;font-weight:800;color:#12332a;cursor:pointer;padding:0;margin-bottom:6px}
.al-pt small{color:#6b8378;font-weight:700}
.al-pick button{display:inline-flex;align-items:center;gap:5px;padding:7px 11px;border-radius:999px;border:1px solid #b9cfc4;background:#fff;font-size:12.5px;font-weight:600;color:#12332a;cursor:pointer}
.al-pick button.on{background:#1f6f54;border-color:#1f6f54;color:#fff}
.al-pick svg{width:13px;height:13px}
.al-fa{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.al-en{display:flex!important;grid-template-columns:none;align-items:center;gap:10px;margin-right:auto;text-transform:none!important;font-size:14px!important;letter-spacing:0!important;color:#12332a!important}
.al-b{display:inline-flex;align-items:center;gap:8px;min-height:44px;padding:0 18px;border-radius:12px;border:1px solid #b9cfc4;background:#fff;font-weight:800;font-size:14px;color:#12332a;cursor:pointer}
.al-b.pri{background:#1f6f54;border-color:#1f6f54;color:#fff}.al-b:disabled{opacity:.6}
@media(max-width:900px){.al-cols{grid-template-columns:1fr}}
@media(max-width:640px){.al-box{border-radius:22px;padding:18px 14px}.al-head h2{font-size:21px}.al-rules,.al-teams{grid-template-columns:1fr}.al-search{flex:1}.al-search input{width:100%}.al-form{padding:16px}.al-row{grid-template-columns:1fr}.al-team ul{max-height:none}}
@media(prefers-reduced-motion:reduce){.al-sw,.al-sw i{transition:none}.al-spin{animation:none}}
`
