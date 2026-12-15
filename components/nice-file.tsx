"use client"

/**
 * Our own file dialog, shown before (and mostly instead of) the system's file window:
 *   const f = await pickFile({ title: "Importer le planning", accept: ".xlsx", hint: "Classeur Excel .xlsx" })
 * Drop a file, paste an image, or press « Parcourir » (only that button opens the system window,
 * which no web page can restyle). Shows the name, size and a preview, checks type and size, then confirms.
 * <NiceFile /> is mounted once in components/providers.tsx.
 */
import * as React from "react"
import { Camera, FileSpreadsheet, FileText, FolderOpen, ImageIcon, RefreshCw, UploadCloud, X } from "lucide-react"

export type PickOptions = { title?: string; hint?: string; accept?: string; maxMb?: number; camera?: boolean }
type Ask = PickOptions & { id: number; done: (f: File | null) => void }

let current: Ask | null = null
let seq = 1
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

export const pickFile = (opts: PickOptions = {}) =>
  new Promise<File | null>((resolve) => {
    if (typeof window === "undefined") return resolve(null)
    current?.done(null)
    current = { ...opts, id: seq++, done: resolve }
    emit()
  })

const size = (n: number) => (n < 1024 ? `${n} octets` : n < 1048576 ? `${(n / 1024).toFixed(n < 10240 ? 1 : 0).replace(".", ",")} Ko` : `${(n / 1048576).toFixed(1).replace(".", ",")} Mo`)
const accepted = (f: File, accept?: string) => {
  const rules = (accept || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean)
  if (!rules.length) return true
  const name = f.name.toLowerCase(), type = (f.type || "").toLowerCase()
  return rules.some((r) => (r.startsWith(".") ? name.endsWith(r) : r.endsWith("/*") ? type.startsWith(r.slice(0, -1)) : type === r))
}

const CSS = `
.nf-veil{position:fixed;inset:0;z-index:1900;display:flex;align-items:center;justify-content:center;padding:18px;background:rgba(5,42,28,.5);-webkit-backdrop-filter:blur(5px);backdrop-filter:blur(5px);pointer-events:auto;animation:nf-fade .16s ease}
.nf-box{width:100%;max-width:470px;max-height:calc(100dvh - 36px);overflow-y:auto;box-sizing:border-box;background:#fff;border:1px solid #cfe3d8;border-radius:24px;box-shadow:0 40px 80px -30px rgba(5,42,28,.7);font-family:inherit;color:#12332a;animation:nf-pop .62s var(--spring,ease) backwards,nf-blur .3s ease-out backwards}
.nf-box button{font-family:inherit;cursor:pointer}
.nf-head{display:flex;align-items:center;gap:12px;padding:16px 16px 16px 20px;background:linear-gradient(140deg,#052a1c,#0b5a3c);color:#fff;border-radius:23px 23px 0 0}
.nf-head>span{flex:none;width:42px;height:42px;border-radius:14px;display:flex;align-items:center;justify-content:center;background:rgba(255,255,255,.12);border:1px solid rgba(255,255,255,.2);color:#e9c877}
.nf-head>span svg{width:21px;height:21px}
.nf-head div{flex:1;min-width:0}
.nf-head small{display:block;font-size:10.5px;font-weight:800;letter-spacing:.16em;text-transform:uppercase;color:#e9c877}
.nf-head b{display:block;font-size:17px;font-weight:800;line-height:1.25;overflow-wrap:anywhere}
.nf-head>button{flex:none;width:34px;height:34px;border-radius:11px;border:1px solid rgba(255,255,255,.22);background:rgba(255,255,255,.1);color:#fff;display:flex;align-items:center;justify-content:center}
.nf-head>button:hover{background:rgba(255,255,255,.24)}
.nf-head>button svg{width:17px;height:17px}
.nf-body{padding:18px 20px 6px}
.nf-drop{display:flex;flex-direction:column;align-items:center;gap:4px;text-align:center;padding:26px 16px 22px;border:2px dashed #a9d8c0;border-radius:20px;background:linear-gradient(180deg,#f4fbf7,#eaf6ef);transition:border-color .15s,background .15s,transform .15s}
.nf-drop.over{border-color:#12a86a;background:linear-gradient(180deg,#e3f6ec,#d3efe0);transform:scale(1.01)}
.nf-drop>svg{width:44px;height:44px;color:#12a86a;margin-bottom:6px}
.nf-drop b{font-size:16px;font-weight:800}
.nf-drop em{font-style:normal;font-size:13px;color:#4d665d}
.nf-drop i{font-style:normal;font-size:11px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:#b08a2e;margin:10px 0 8px}
.nf-btns{display:flex;flex-wrap:wrap;justify-content:center;gap:8px}
.nf-btns button{display:inline-flex;align-items:center;gap:8px;height:44px;padding:0 18px;border-radius:13px;border:1px solid #0a6a45;color:#fff;background:linear-gradient(155deg,#12a86a,#0a6a45);font-size:14.5px;font-weight:800;box-shadow:0 12px 22px -12px rgba(10,106,69,.9),inset 0 1px 0 rgba(255,255,255,.22);transition:filter .12s,transform .12s}
.nf-btns button.alt{border-color:#cfe3d8;background:#fff;color:#12332a;box-shadow:none}
.nf-btns button:hover{filter:brightness(1.07);transform:translateY(-1px)}
.nf-btns svg{width:17px;height:17px}
.nf-file{display:flex;align-items:center;gap:14px;padding:14px;border:1px solid #cfe3d8;border-radius:18px;background:#f6fbf8}
.nf-thumb{flex:none;width:74px;height:74px;border-radius:15px;overflow:hidden;display:flex;align-items:center;justify-content:center;background:linear-gradient(145deg,#12a86a,#0a5c3d);color:#fff;box-shadow:0 10px 18px -12px rgba(10,92,61,.9)}
.nf-thumb img{width:100%;height:100%;object-fit:cover}
.nf-thumb svg{width:32px;height:32px}
.nf-file div{flex:1;min-width:0}
.nf-file b{display:block;font-size:15px;font-weight:800;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.nf-file em{display:block;font-style:normal;font-size:13px;color:#4d665d;margin-top:2px}
.nf-file button{margin-top:7px;display:inline-flex;align-items:center;gap:6px;border:0;background:none;padding:0;font-size:13px;font-weight:800;color:#0a6a45}
.nf-file button svg{width:14px;height:14px}
.nf-file button:hover{text-decoration:underline}
.nf-bad{margin:12px 0 0;padding:10px 13px;border-radius:13px;background:#fef1f0;border:1px solid #f3b9b3;color:#8f1d14;font-size:13.5px;font-weight:600;line-height:1.4}
.nf-tip{margin:10px 2px 0;font-size:12px;color:#6b8279;text-align:center}
.nf-foot{display:flex;gap:10px;padding:14px 20px 20px}
.nf-foot button{flex:1;height:48px;border-radius:14px;font-size:15px;font-weight:800;border:1px solid #cfe3d8;background:#fff;color:#12332a;transition:transform .12s,filter .12s,border-color .12s}
.nf-foot button:hover:not(:disabled){border-color:#12a86a;transform:translateY(-1px)}
.nf-foot button.go{border-color:#0a6a45;color:#fff;background:linear-gradient(155deg,#12a86a,#0a6a45);box-shadow:0 12px 22px -12px rgba(10,106,69,.9),inset 0 1px 0 rgba(255,255,255,.22)}
.nf-foot button.go:disabled{opacity:.4;cursor:not-allowed;box-shadow:none}
.nf-foot button:focus-visible,.nf-btns button:focus-visible{outline:3px solid rgba(233,200,119,.9);outline-offset:2px}
@media (max-width:520px){.nf-veil{align-items:flex-end;padding:0}.nf-box{max-width:none;border-radius:24px 24px 0 0;border-width:1px 0 0;max-height:92dvh;animation:nf-up .6s var(--spring,ease) backwards}.nf-foot{padding-bottom:calc(16px + env(safe-area-inset-bottom))}.nf-drop{padding:20px 12px 18px}.nf-tip{display:none}}
@keyframes nf-fade{from{opacity:0}to{opacity:1}}
@keyframes nf-pop{from{transform:scale(.7) translateY(18px)}}
@keyframes nf-blur{from{opacity:0;filter:blur(12px)}}
@keyframes nf-up{from{transform:translateY(100%)}}
@media print{.nf-veil{display:none}}
`

export function NiceFile() {
  const [, tick] = React.useReducer((n: number) => n + 1, 0)
  const ask = current
  const veil = React.useRef<HTMLDivElement>(null)
  const browse = React.useRef<HTMLInputElement>(null)
  const shoot = React.useRef<HTMLInputElement>(null)
  const [file, setFile] = React.useState<File | null>(null)
  const [url, setUrl] = React.useState("")
  const [over, setOver] = React.useState(false)
  const [touch, setTouch] = React.useState(false)

  React.useEffect(() => { listeners.add(tick); setTouch(window.matchMedia("(pointer: coarse)").matches); return () => { listeners.delete(tick) } }, [])
  React.useEffect(() => { setFile(null); setOver(false) }, [ask?.id])
  React.useEffect(() => {
    if (!file || !file.type.startsWith("image/")) { setUrl(""); return }
    const u = URL.createObjectURL(file); setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [file])

  const finish = React.useCallback((f: File | null) => {
    const a = current
    if (!a) return
    current = null; emit(); a.done(f)
  }, [])

  const wrongType = !!file && !accepted(file, ask?.accept)
  const tooBig = !!file && !!ask?.maxMb && file.size > ask.maxMb * 1048576
  const usable = !!file && !wrongType && !tooBig

  // Keep an open page dialog (Radix) from closing or taking the focus; Escape, Enter and paste.
  React.useEffect(() => {
    const el = veil.current
    if (!ask || !el) return
    const stop = (e: Event) => e.stopPropagation()
    const names = ["pointerdown", "focusin", "wheel", "touchmove"]
    names.forEach((n) => el.addEventListener(n, stop))
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); finish(null) } }
    const paste = (e: ClipboardEvent) => { const f = e.clipboardData?.files?.[0]; if (f) { e.preventDefault(); setFile(f) } }
    document.addEventListener("keydown", key, true); document.addEventListener("paste", paste, true)
    return () => { names.forEach((n) => el.removeEventListener(n, stop)); document.removeEventListener("keydown", key, true); document.removeEventListener("paste", paste, true) }
  }, [ask?.id, finish]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!ask) return null
  const take = (e: React.ChangeEvent<HTMLInputElement>) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) setFile(f) }
  const images = /image\//.test(ask.accept || "")
  const sheet = /xlsx|sheet|csv/.test(ask.accept || "")
  const Icon = images ? ImageIcon : sheet ? FileSpreadsheet : FileText
  return (
    <>
      <style href="nice-file" precedence="default">{CSS}</style>
      <div ref={veil} className="nf-veil" onClick={(e) => { if (e.target === e.currentTarget) finish(null) }}
        onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={(e) => { if (e.target === e.currentTarget) setOver(false) }}
        onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files?.[0]; if (f) setFile(f) }}>
        <div className="nf-box" role="dialog" aria-modal="true" aria-label={ask.title || "Choisir un fichier"}>
          <div className="nf-head">
            <span><Icon /></span>
            <div><small>Fichier</small><b>{ask.title || "Choisir un fichier"}</b></div>
            <button type="button" onClick={() => finish(null)} aria-label="Fermer"><X /></button>
          </div>
          <div className="nf-body">
            <input ref={browse} type="file" accept={ask.accept} hidden onChange={take} />
            <input ref={shoot} type="file" accept="image/*" capture="environment" hidden onChange={take} />
            {!file ? (
              <div className={`nf-drop${over ? " over" : ""}`}>
                <UploadCloud />
                <b>{touch ? "Choisissez votre fichier" : "Glissez votre fichier ici"}</b>
                {ask.hint && <em>{ask.hint}</em>}
                <i>{touch ? "" : "ou"}</i>
                <div className="nf-btns">
                  {ask.camera && touch && <button type="button" onClick={() => shoot.current?.click()}><Camera />Prendre une photo</button>}
                  <button type="button" className={ask.camera && touch ? "alt" : ""} onClick={() => browse.current?.click()}><FolderOpen />Parcourir…</button>
                </div>
              </div>
            ) : (
              <div className="nf-file">
                <span className="nf-thumb">{url ? <img src={url} alt="" /> : <Icon />}</span>
                <div>
                  <b title={file.name}>{file.name}</b>
                  <em>{size(file.size)}</em>
                  <button type="button" onClick={() => setFile(null)}><RefreshCw />Choisir un autre fichier</button>
                </div>
              </div>
            )}
            {wrongType && <p className="nf-bad" role="alert">Ce type de fichier ne convient pas ici.{ask.hint ? ` Attendu : ${ask.hint}.` : ""}</p>}
            {!wrongType && tooBig && <p className="nf-bad" role="alert">Fichier trop lourd : {size(file!.size)}. Maximum {String(ask.maxMb).replace(".", ",")} Mo.</p>}
            {!file && images && <p className="nf-tip">Astuce : vous pouvez aussi coller une image copiée (Ctrl + V).</p>}
          </div>
          <div className="nf-foot">
            <button type="button" onClick={() => finish(null)}>Annuler</button>
            <button type="button" className="go" disabled={!usable} onClick={() => finish(file)}>Utiliser ce fichier</button>
          </div>
        </div>
      </div>
    </>
  )
}
