"use client"

/**
 * NiceSelect: a drop-in replacement for <select> with <option> children.
 * Same props (value, onChange with e.target.value, className, disabled…), but the
 * list that opens is ours (emerald, rounded, searchable when long, bottom sheet on phones)
 * instead of the browser's grey box.
 */
import * as React from "react"
import { createPortal } from "react-dom"
import { Check, ChevronDown, Search } from "lucide-react"

type Opt = { value: string; label: string; disabled: boolean }

function text(node: React.ReactNode): string {
  if (node === null || node === undefined || typeof node === "boolean") return ""
  if (typeof node === "string" || typeof node === "number") return String(node)
  if (Array.isArray(node)) return node.map(text).join("")
  if (React.isValidElement(node)) return text((node.props as any).children)
  return ""
}

function collect(children: React.ReactNode, out: Opt[]) {
  React.Children.forEach(children, (c) => {
    if (!React.isValidElement(c)) return
    const p = c.props as any
    if (c.type === "option") {
      const label = text(p.children)
      out.push({ value: p.value !== undefined ? String(p.value) : label, label, disabled: !!p.disabled })
    } else collect(p.children, out)
  })
}

const CSS = `
.ns-btn{display:inline-flex;align-items:center;justify-content:space-between;gap:8px;text-align:left;cursor:pointer;max-width:100%;font-family:inherit;transition:border-color .15s,box-shadow .15s}
.ns-btn:disabled{cursor:not-allowed;opacity:.55}
.ns-btn:hover:not(:disabled){border-color:#12a86a}
.ns-btn[aria-expanded="true"],.ns-btn:focus-visible{border-color:#12a86a;box-shadow:0 0 0 3px rgba(18,168,106,.18);outline:none}
.ns-btn .ns-val{min-width:0;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ns-btn .ns-val.ph{opacity:.6}
.ns-btn .ns-chev{flex:none;width:16px;height:16px;color:#0a6a45;transition:transform .18s}
.ns-btn[aria-expanded="true"] .ns-chev{transform:rotate(180deg)}
.ns-veil{position:fixed;inset:0;z-index:1000;background:rgba(5,42,28,.45);-webkit-backdrop-filter:blur(3px);backdrop-filter:blur(3px);animation:ns-fade .16s ease}
.ns-menu{z-index:1001;box-sizing:border-box;display:flex;flex-direction:column;background:#fff;border:1px solid #cfe3d8;border-radius:16px;box-shadow:0 28px 56px -24px rgba(5,42,28,.55),0 2px 6px rgba(5,42,28,.06);overflow:hidden;font-family:inherit;color:#12332a;pointer-events:auto;animation:ns-pop .14s ease}
.ns-menu.sheet{position:fixed;left:0;right:0;bottom:0;max-height:72dvh;border-radius:22px 22px 0 0;border-width:1px 0 0;padding-bottom:env(safe-area-inset-bottom);animation:ns-up .2s ease}
.ns-menu.sheet::before{content:"";flex:none;width:44px;height:5px;border-radius:9px;background:#cfe3d8;margin:9px auto 3px}
.ns-title{flex:none;padding:6px 18px 8px;font-size:12px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:#b08a2e}
.ns-find{flex:none;display:flex;align-items:center;gap:8px;margin:8px 8px 4px;padding:0 11px;height:38px;border-radius:11px;background:#f1f8f4;border:1px solid #dcebe3;color:#4d665d}
.ns-find svg{flex:none;width:15px;height:15px}
.ns-find input{flex:1;min-width:0;border:0;background:none;outline:none;font:inherit;font-size:14px;color:#12332a}
.ns-list{overflow-y:auto;overscroll-behavior:contain;padding:6px;display:flex;flex-direction:column;gap:2px}
.ns-opt{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:9px 12px;border-radius:10px;font-size:14px;font-weight:600;line-height:1.3;cursor:pointer;border:0;background:none;text-align:left;color:inherit;font-family:inherit;width:100%}
.ns-menu.sheet .ns-opt{padding:13px 14px;font-size:15.5px}
.ns-opt span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ns-opt svg{flex:none;width:16px;height:16px;color:#e9c877}
.ns-opt.act{background:#eaf6ef}
.ns-opt.on{background:linear-gradient(135deg,#0a4a32,#0f7a50);color:#fff}
.ns-opt.off{opacity:.45;cursor:not-allowed}
.ns-none{padding:16px 12px;text-align:center;font-size:13.5px;color:#6b8279}
@keyframes ns-pop{from{opacity:0;transform:translateY(-4px)}to{opacity:1;transform:none}}
@keyframes ns-up{from{transform:translateY(100%)}to{transform:none}}
@keyframes ns-fade{from{opacity:0}to{opacity:1}}
@media print{.ns-menu,.ns-veil{display:none}}
`

type Props = Omit<React.SelectHTMLAttributes<HTMLSelectElement>, "onChange" | "value" | "defaultValue"> & {
  value?: string | number
  defaultValue?: string | number
  onChange?: (e: any) => void
  placeholder?: string
}

export function NiceSelect({ value, defaultValue, onChange, children, className, style, disabled, name, id, title, placeholder, ...rest }: Props) {
  const opts = React.useMemo(() => { const o: Opt[] = []; collect(children, o); return o }, [children])
  const [inner, setInner] = React.useState<string | undefined>(defaultValue !== undefined ? String(defaultValue) : undefined)
  const current = value !== undefined ? String(value) : inner !== undefined ? inner : opts[0]?.value
  const chosen = opts.find((o) => o.value === current)

  const btn = React.useRef<HTMLButtonElement>(null)
  const menu = React.useRef<HTMLDivElement>(null)
  const [open, setOpen] = React.useState(false)
  const [q, setQ] = React.useState("")
  const [act, setAct] = React.useState(0)
  const [place, setPlace] = React.useState<{ host: HTMLElement; sheet: boolean; css: React.CSSProperties } | null>(null)

  const searchable = opts.length > 8
  const shown = React.useMemo(() => {
    const k = q.trim().toLowerCase()
    return k ? opts.filter((o) => o.label.toLowerCase().includes(k)) : opts
  }, [opts, q])

  const measure = React.useCallback(() => {
    const b = btn.current
    if (!b) return
    const r = b.getBoundingClientRect()
    const dialog = b.closest('[role="dialog"],[role="alertdialog"]') as HTMLElement | null
    const vw = window.innerWidth, vh = window.innerHeight
    if (!dialog && vw <= 640) { setPlace({ host: document.body, sheet: true, css: {} }); return }
    const box = dialog ? dialog.getBoundingClientRect() : { left: 0, top: 0, right: vw, bottom: vh }
    const below = Math.min(vh, box.bottom) - r.bottom - 14, above = r.top - Math.max(0, box.top) - 14
    const up = below < 190 && above > below
    const width = Math.min(Math.max(r.width, 240), box.right - box.left - 16)
    const left = Math.max(box.left + 8, Math.min(r.left, box.right - width - 8))
    const maxHeight = Math.max(140, Math.min(340, up ? above : below))
    const css: React.CSSProperties = dialog
      ? { position: "absolute", left: left - box.left + dialog.scrollLeft, width, maxHeight, ...(up ? { bottom: box.bottom - r.top + 6 - dialog.scrollTop } : { top: r.bottom - box.top + 6 + dialog.scrollTop }) }
      : { position: "fixed", left, width, maxHeight, ...(up ? { bottom: vh - r.top + 6 } : { top: r.bottom + 6 }) }
    setPlace({ host: dialog || document.body, sheet: false, css })
  }, [])

  const close = React.useCallback((focus = true) => { setOpen(false); setQ(""); if (focus) btn.current?.focus() }, [])
  const show = () => {
    if (disabled) return
    measure(); setQ(""); setAct(Math.max(0, opts.findIndex((o) => o.value === current))); setOpen(true)
  }
  const pick = (o: Opt) => {
    if (o.disabled) return
    if (value === undefined) setInner(o.value)
    close()
    if (o.value !== current) onChange?.({ target: { value: o.value, name }, currentTarget: { value: o.value, name } })
  }

  React.useEffect(() => {
    if (!open) return
    const out = (e: Event) => { const t = e.target as Node; if (!menu.current?.contains(t) && !btn.current?.contains(t)) close(false) }
    const move = (e: Event) => { if (!menu.current?.contains(e.target as Node)) measure() }
    document.addEventListener("pointerdown", out, true)
    window.addEventListener("resize", measure)
    window.addEventListener("scroll", move, true)
    return () => { document.removeEventListener("pointerdown", out, true); window.removeEventListener("resize", measure); window.removeEventListener("scroll", move, true) }
  }, [open, close, measure])

  React.useEffect(() => { if (open) menu.current?.querySelector(".ns-opt.act")?.scrollIntoView({ block: "nearest" }) }, [open, act])
  React.useEffect(() => { setAct(0) }, [q])

  const keys = (e: React.KeyboardEvent) => {
    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) { e.preventDefault(); show() }
      return
    }
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close() }
    else if (e.key === "Tab") close(false)
    else if (e.key === "ArrowDown") { e.preventDefault(); setAct((i) => Math.min(shown.length - 1, i + 1)) }
    else if (e.key === "ArrowUp") { e.preventDefault(); setAct((i) => Math.max(0, i - 1)) }
    else if (e.key === "Home") { e.preventDefault(); setAct(0) }
    else if (e.key === "End") { e.preventDefault(); setAct(shown.length - 1) }
    else if (e.key === "Enter" || (e.key === " " && !searchable)) { e.preventDefault(); if (shown[act]) pick(shown[act]) }
  }

  const label = (rest as any)["aria-label"] || title
  return (
    <>
      <style href="nice-select" precedence="default">{CSS}</style>
      <button ref={btn} type="button" id={id} title={title} disabled={disabled} role="combobox" aria-haspopup="listbox" aria-expanded={open} aria-label={label}
        className={`ns-btn${className ? ` ${className}` : ""}`} style={style} onClick={() => (open ? close() : show())} onKeyDown={keys}>
        <span className={`ns-val${chosen ? "" : " ph"}`}>{chosen ? chosen.label : placeholder || "Choisir…"}</span>
        <ChevronDown className="ns-chev" aria-hidden />
      </button>
      {name && <input type="hidden" name={name} value={current ?? ""} />}
      {open && place && createPortal(
        <>
          {place.sheet && <div className="ns-veil" onClick={() => close(false)} />}
          <div ref={menu} className={`ns-menu${place.sheet ? " sheet" : ""}`} style={place.css} role="listbox" onKeyDown={keys}>
            {place.sheet && label && <div className="ns-title">{label}</div>}
            {searchable && (
              <label className="ns-find"><Search aria-hidden /><input autoFocus={!place.sheet} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Chercher…" aria-label="Chercher dans la liste" /></label>
            )}
            <div className="ns-list">
              {shown.length === 0 && <div className="ns-none">Aucun résultat</div>}
              {shown.map((o, i) => (
                <button type="button" key={`${o.value}-${i}`} role="option" aria-selected={o.value === current} tabIndex={-1}
                  className={`ns-opt${o.value === current ? " on" : i === act ? " act" : ""}${o.disabled ? " off" : ""}`}
                  onMouseEnter={() => setAct(i)} onClick={() => pick(o)}>
                  <span>{o.label}</span>{o.value === current && <Check aria-hidden />}
                </button>
              ))}
            </div>
          </div>
        </>, place.host)}
    </>
  )
}
