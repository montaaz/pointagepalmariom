"use client"

/**
 * Our own confirmation and message boxes, in place of the browser's confirm() / alert().
 *   if (!(await askConfirm("Supprimer ce retard ?"))) return
 * <NiceDialogs /> is mounted once (components/providers.tsx); it also redirects window.alert
 * to the same box, so every existing alert(...) in the pages gets the new look.
 */
import * as React from "react"
import { AlertTriangle, CheckCircle2, HelpCircle, Info, Trash2 } from "lucide-react"

type Box = { id: number; kind: "confirm" | "alert" | "text"; message: string; done: (yes: any) => void; initial?: string; placeholder?: string }

let queue: Box[] = []
let seq = 1
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())
const push = (kind: Box["kind"], message: string) =>
  new Promise<boolean>((resolve) => { queue = [...queue, { id: seq++, kind, message: String(message ?? ""), done: resolve }]; emit() })

export const askConfirm = (message: string) => (typeof window === "undefined" ? Promise.resolve(false) : push("confirm", message))
export const notify = (message: string) => { if (typeof window !== "undefined") void push("alert", message) }
/** Same box as notify(), for the code that waits until it is closed. */
export const notifyAsync = (message: string) => (typeof window === "undefined" ? Promise.resolve(true) : push("alert", message))
/** Our own input box, in place of the browser's prompt(): resolves the text typed, or null when cancelled. */
export const askText = (message: string, opts: { initial?: string; placeholder?: string } = {}) =>
  typeof window === "undefined" ? Promise.resolve<string | null>(null)
    : new Promise<string | null>((resolve) => { queue = [...queue, { id: seq++, kind: "text", message: String(message ?? ""), done: resolve, ...opts }]; emit() })

const DANGER = /supprim|désinstall|desinstall|désactiv|annuler|bloquer|quand même|ne proposera plus/i
const BAD = /erreur|impossible|échec|echec|refus|invalide|incorrect|introuvable|interdit|obligatoire|veuillez|doit |n'est pas|ne peut/i
const GOOD = /succès|succes|enregistr|réussi|envoy|créé|mis à jour|terminé/i

const CSS = `
.nd-veil{position:fixed;inset:0;z-index:2000;display:flex;align-items:center;justify-content:center;padding:18px;background:rgba(5,42,28,.5);-webkit-backdrop-filter:blur(5px);backdrop-filter:blur(5px);pointer-events:auto;animation:nd-fade .16s ease}
.nd-box{width:100%;max-width:420px;box-sizing:border-box;background:#fff;border:1px solid #cfe3d8;border-radius:24px;padding:26px 24px 20px;box-shadow:0 40px 80px -30px rgba(5,42,28,.7);text-align:center;font-family:inherit;color:#12332a;animation:nd-pop .62s var(--spring,ease) backwards,nd-blur .3s ease-out backwards}
.nd-ico{width:58px;height:58px;margin:0 auto 14px;border-radius:19px;display:flex;align-items:center;justify-content:center;background:linear-gradient(145deg,#12a86a,#0a5c3d);color:#fff;box-shadow:0 14px 24px -14px rgba(10,92,61,.9),inset 0 1px 0 rgba(255,255,255,.28)}
.nd-ico svg{width:27px;height:27px}
.nd-ico.red{background:linear-gradient(145deg,#ef5b4d,#b3261a);box-shadow:0 14px 24px -14px rgba(179,38,26,.9),inset 0 1px 0 rgba(255,255,255,.28)}
.nd-ico.gold{background:linear-gradient(145deg,#f0d58c,#c9a03d);color:#3d2f05;box-shadow:0 14px 24px -14px rgba(176,138,46,.9),inset 0 1px 0 rgba(255,255,255,.4)}
.nd-eye{margin:0 0 6px;font-size:11px;font-weight:800;letter-spacing:.16em;text-transform:uppercase;color:#b08a2e}
.nd-msg{margin:0;font-size:16.5px;font-weight:700;line-height:1.45;white-space:pre-line;overflow-wrap:anywhere;max-height:50dvh;overflow-y:auto}
.nd-msg.long{font-size:14.5px;font-weight:600;text-align:left}
.nd-field{display:block;width:100%;box-sizing:border-box;height:48px;margin-top:16px;padding:0 14px;border:1px solid #cfe3d8;border-radius:14px;font:inherit;font-size:16px;font-weight:700;color:#12332a;background:#f6fbf8;outline:0}
.nd-field:focus{border-color:#0f7a50;box-shadow:0 0 0 3px #d9f5e6;background:#fff}
.nd-row{display:flex;gap:10px;margin-top:22px}
.nd-row button{flex:1;height:48px;border-radius:14px;font:inherit;font-size:15px;font-weight:800;cursor:pointer;border:1px solid #cfe3d8;background:#fff;color:#12332a;transition:transform .12s,filter .12s,border-color .12s}
.nd-row button:hover{border-color:#12a86a;transform:translateY(-1px)}
.nd-row button.go{border-color:#0a6a45;color:#fff;background:linear-gradient(155deg,#12a86a,#0a6a45);box-shadow:0 12px 22px -12px rgba(10,106,69,.9),inset 0 1px 0 rgba(255,255,255,.22)}
.nd-row button.go.red{border-color:#b3261a;background:linear-gradient(155deg,#ef5b4d,#b3261a);box-shadow:0 12px 22px -12px rgba(179,38,26,.9),inset 0 1px 0 rgba(255,255,255,.22)}
.nd-row button.go:hover{filter:brightness(1.07)}
.nd-row button:focus-visible{outline:3px solid rgba(233,200,119,.9);outline-offset:2px}
@media (max-width:480px){.nd-veil{align-items:flex-end;padding:10px}.nd-box{max-width:none;border-radius:24px;padding-bottom:calc(16px + env(safe-area-inset-bottom));animation:nd-up .6s var(--spring,ease) backwards}}
@keyframes nd-fade{from{opacity:0}to{opacity:1}}
@keyframes nd-pop{from{transform:scale(.7) translateY(18px)}}
@keyframes nd-blur{from{opacity:0;filter:blur(12px)}}
@keyframes nd-up{from{transform:translateY(110%)}}
@media print{.nd-veil{display:none}}
`

export function NiceDialogs() {
  const [, tick] = React.useReducer((n: number) => n + 1, 0)
  const veil = React.useRef<HTMLDivElement>(null)
  const go = React.useRef<HTMLButtonElement>(null)
  const box = queue[0]

  React.useEffect(() => {
    listeners.add(tick)
    const native = window.alert
    window.alert = (m?: any) => notify(m)
    return () => { listeners.delete(tick); window.alert = native }
  }, [])

  const field = React.useRef<HTMLInputElement>(null)
  const answer = React.useCallback((yes: boolean) => {
    const b = queue[0]
    if (!b) return
    const typed = field.current?.value ?? ""
    queue = queue.slice(1); emit(); b.done(b.kind === "text" ? (yes ? typed : null) : yes)
  }, [])

  // Keep an open page dialog (Radix) from closing or stealing the focus while our box is up.
  React.useEffect(() => {
    const el = veil.current
    if (!box || !el) return
    const stop = (e: Event) => e.stopPropagation()
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); answer(false) } }
    el.addEventListener("pointerdown", stop); el.addEventListener("focusin", stop)
    document.addEventListener("keydown", key, true)
    const t = setTimeout(() => (field.current || go.current)?.focus(), 30)
    return () => { el.removeEventListener("pointerdown", stop); el.removeEventListener("focusin", stop); document.removeEventListener("keydown", key, true); clearTimeout(t) }
  }, [box?.id, answer]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!box) return null
  const ask = box.kind === "confirm" || box.kind === "text"
  const danger = ask && DANGER.test(box.message)
  const bad = !ask && BAD.test(box.message), good = !ask && !bad && GOOD.test(box.message)
  const del = danger && /supprim/i.test(box.message)
  return (
    <>
      <style href="nice-dialogs" precedence="default">{CSS}</style>
      <div ref={veil} className="nd-veil" onClick={(e) => { if (e.target === e.currentTarget) answer(false) }}>
        <div className="nd-box" role="alertdialog" aria-modal="true" aria-label={ask ? "Confirmation" : "Message"}>
          <div className={`nd-ico${danger || bad ? " red" : ask ? " gold" : ""}`}>
            {del ? <Trash2 /> : danger || bad ? <AlertTriangle /> : ask ? <HelpCircle /> : good ? <CheckCircle2 /> : <Info />}
          </div>
          <p className="nd-eye">{box.kind === "text" ? "À compléter" : ask ? "Confirmation" : bad ? "Attention" : "Information"}</p>
          <p className={`nd-msg${box.message.length > 140 ? " long" : ""}`}>{box.message}</p>
          {box.kind === "text" && (
            <input key={box.id} ref={field} className="nd-field" defaultValue={box.initial || ""} placeholder={box.placeholder || ""}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); answer(true) } }} />
          )}
          <div className="nd-row">
            {ask && <button type="button" onClick={() => answer(false)}>Annuler</button>}
            <button ref={go} type="button" className={`go${danger ? " red" : ""}`} onClick={() => answer(true)}>{box.kind === "text" ? "Valider" : ask ? (del ? "Supprimer" : "Confirmer") : "OK"}</button>
          </div>
        </div>
      </div>
    </>
  )
}
