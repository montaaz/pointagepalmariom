"use client"

/**
 * NiceDate / NiceTime: our own calendar and clock in place of the browser's date and time pickers.
 * Drop-in for <input type="date"> / <input type="time">: same value ("2026-12-11" / "07:30"),
 * same onChange (e.target.value), min / max, className, required, disabled.
 * components/ui/input.tsx sends type="date" and type="time" here, so <Input type="date" /> is covered too.
 */
import * as React from "react"
import { createPortal } from "react-dom"
import { ChevronLeft, ChevronRight } from "lucide-react"

const MONTHS = ["Janvier", "Février", "Mars", "Avril", "Mai", "Juin", "Juillet", "Août", "Septembre", "Octobre", "Novembre", "Décembre"]
const DAYS = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"]
const p2 = (n: number) => String(n).padStart(2, "0")
const iso = (d: Date) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`
const parse = (s?: string) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || ""); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null }
const ICON = (path: string) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='#0a6a45' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'>${path}</svg>`)}")`
const CAL = ICON("<rect x='3' y='4' width='18' height='18' rx='3'/><path d='M16 2v4M8 2v4M3 10h18'/>")
const CLOCK = ICON("<circle cx='12' cy='12' r='9'/><path d='M12 7v5l3 2'/>")

const CSS = `
.np-field.np-field{cursor:pointer;caret-color:transparent;background-repeat:no-repeat;background-position:right 11px center;background-size:16px 16px;padding-right:34px;text-overflow:ellipsis;font-variant-numeric:tabular-nums}
.np-field.np-field.sm{background-position:right 7px center;background-size:13px 13px;padding-right:24px}
.np-field.np-field:hover:not(:disabled){border-color:#12a86a}
.np-field.np-field.open,.np-field.np-field:focus-visible{border-color:#12a86a;box-shadow:0 0 0 3px rgba(18,168,106,.18);outline:none}
.np-field.np-field:disabled{cursor:not-allowed}
.np-veil{position:fixed;inset:0;z-index:1500;background:rgba(5,42,28,.45);-webkit-backdrop-filter:blur(3px);backdrop-filter:blur(3px);pointer-events:auto;animation:np-fade .16s ease}
.np-pop{position:fixed;z-index:1501;box-sizing:border-box;background:#fff;border:1px solid #cfe3d8;border-radius:20px;box-shadow:0 32px 64px -26px rgba(5,42,28,.6),0 2px 6px rgba(5,42,28,.06);font-family:inherit;color:#12332a;pointer-events:auto;overflow:hidden;animation:np-pop .14s ease;-webkit-user-select:none;user-select:none}
.np-pop.sheet{left:0!important;right:0;bottom:0;top:auto!important;width:auto!important;border-radius:24px 24px 0 0;border-width:1px 0 0;padding-bottom:env(safe-area-inset-bottom);animation:np-up .2s ease}
.np-pop button{font-family:inherit;cursor:pointer}
.np-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:14px 14px 12px;background:linear-gradient(140deg,#052a1c,#0b5a3c);color:#fff}
.np-head b{font-size:15.5px;font-weight:800;letter-spacing:.01em}
.np-head b small{display:block;font-size:10.5px;font-weight:800;letter-spacing:.16em;text-transform:uppercase;color:#e9c877;margin-bottom:1px}
.np-head .nav{display:flex;gap:6px}
.np-head .nav button{width:34px;height:34px;border-radius:11px;border:1px solid rgba(255,255,255,.22);background:rgba(255,255,255,.1);color:#fff;display:flex;align-items:center;justify-content:center;transition:background .12s}
.np-head .nav button:hover:not(:disabled){background:rgba(255,255,255,.24)}
.np-head .nav button:disabled{opacity:.3;cursor:not-allowed}
.np-head .nav svg{width:17px;height:17px}
.np-grid{display:grid;grid-template-columns:repeat(7,1fr);gap:3px;padding:12px 12px 6px}
.np-grid i{font-style:normal;text-align:center;font-size:10.5px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#6b8279;padding:2px 0 6px}
.np-grid i.we{color:#b08a2e}
.np-day{aspect-ratio:1;min-height:36px;border:0;border-radius:12px;background:none;font-size:14px;font-weight:700;color:#12332a;font-variant-numeric:tabular-nums;position:relative;transition:background .1s}
.np-day.out{color:#b3c4bb;font-weight:600}
.np-day:hover:not(:disabled),.np-day.cur{background:#e3f3ea}
.np-day.today{box-shadow:inset 0 0 0 2px #e9c877}
.np-day.on{background:linear-gradient(145deg,#12a86a,#0a5c3d);color:#fff;box-shadow:0 8px 14px -8px rgba(10,92,61,.9),inset 0 1px 0 rgba(255,255,255,.28)}
.np-day:disabled{color:#d3ddd7;cursor:not-allowed;text-decoration:line-through}
.np-foot{display:flex;gap:8px;padding:8px 12px 12px}
.np-foot button{flex:1;height:40px;border-radius:12px;border:1px solid #cfe3d8;background:#fff;font-size:13.5px;font-weight:800;color:#12332a;transition:border-color .12s,filter .12s}
.np-foot button:hover:not(:disabled){border-color:#12a86a}
.np-foot button:disabled{opacity:.4;cursor:not-allowed}
.np-foot button.go{border-color:#0a6a45;color:#fff;background:linear-gradient(155deg,#12a86a,#0a6a45);box-shadow:inset 0 1px 0 rgba(255,255,255,.22)}
.np-foot button.go:hover{filter:brightness(1.07)}
.np-time{display:flex;align-items:center;justify-content:center;gap:6px;flex:1}
.np-time{flex-direction:column;gap:2px}
.np-big{font-size:32px;font-weight:800;letter-spacing:.05em;font-variant-numeric:tabular-nums;line-height:1.1;border-bottom:2px solid rgba(233,200,119,.7);padding:0 8px 2px}
.np-time small{font-size:10.5px;font-weight:600;color:rgba(255,255,255,.62);margin-top:5px}
.np-cols{display:grid;grid-template-columns:1fr 1fr;gap:8px;padding:10px 12px 4px}
.np-cols>div>em{display:block;font-style:normal;text-align:center;font-size:10.5px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:#b08a2e;padding-bottom:6px}
.np-col{height:204px;overflow-y:auto;overscroll-behavior:contain;display:flex;flex-direction:column;gap:3px;padding:2px;border-radius:14px;background:#f1f8f4;border:1px solid #dcebe3;scrollbar-width:thin}
.np-col button{flex:none;height:36px;border:0;border-radius:10px;background:none;font-size:15px;font-weight:700;color:#12332a;font-variant-numeric:tabular-nums}
.np-col button:hover{background:#dff1e7}
.np-col button.on{background:linear-gradient(145deg,#12a86a,#0a5c3d);color:#fff;box-shadow:inset 0 1px 0 rgba(255,255,255,.28)}
.np-pop.sheet .np-col{height:230px}.np-pop.sheet .np-col button{height:42px;font-size:16.5px}
.np-pop.sheet .np-day{min-height:42px;font-size:15.5px}
@keyframes np-pop{from{opacity:0;transform:translateY(-4px)}to{opacity:1;transform:none}}
@keyframes np-up{from{transform:translateY(100%)}to{transform:none}}
@keyframes np-fade{from{opacity:0}to{opacity:1}}
@media print{.np-pop,.np-veil{display:none}}
`

type FieldProps = Omit<React.ComponentProps<"input">, "onChange" | "value" | "type"> & { value?: any; onChange?: (e: any) => void }

/** Shared shell: the field, the placing of the pop-up and its closing rules. */
function usePop(width: number, height: number) {
  const field = React.useRef<HTMLInputElement>(null)
  const pop = React.useRef<HTMLDivElement>(null)
  const [open, setOpen] = React.useState(false)
  const [place, setPlace] = React.useState<{ sheet: boolean; css: React.CSSProperties }>({ sheet: false, css: {} })

  const measure = React.useCallback(() => {
    const f = field.current
    if (!f) return
    const r = f.getBoundingClientRect(), vw = window.innerWidth, vh = window.innerHeight
    if (vw <= 640) return setPlace({ sheet: true, css: {} })
    const below = vh - r.bottom - 12, above = r.top - 12
    const left = Math.max(8, Math.min(r.left, vw - width - 8))
    const top = below >= height || below >= above ? Math.min(r.bottom + 6, Math.max(8, vh - height - 8)) : Math.max(8, r.top - height - 6)
    setPlace({ sheet: false, css: { left, top, width } })
  }, [width, height])

  const close = React.useCallback((focus = true) => { setOpen(false); if (focus) field.current?.focus({ preventScroll: true }) }, [])
  const show = React.useCallback(() => { if (field.current?.disabled) return; measure(); setOpen(true) }, [measure])

  React.useEffect(() => {
    if (!open) return
    const out = (e: Event) => { const t = e.target as Node; if (!pop.current?.contains(t) && !field.current?.contains(t)) close(false) }
    const move = (e: Event) => { if (!pop.current?.contains(e.target as Node)) measure() }
    document.addEventListener("pointerdown", out, true)
    window.addEventListener("resize", measure)
    window.addEventListener("scroll", move, true)
    return () => { document.removeEventListener("pointerdown", out, true); window.removeEventListener("resize", measure); window.removeEventListener("scroll", move, true) }
  }, [open, close, measure])

  // Inside a page dialog (Radix): keep it from closing, taking the focus back or blocking the scroll of our pop-up.
  React.useEffect(() => {
    const el = pop.current
    if (!open || !el) return
    const stop = (e: Event) => e.stopPropagation()
    const names = ["pointerdown", "focusin", "wheel", "touchmove"]
    names.forEach((n) => el.addEventListener(n, stop))
    return () => names.forEach((n) => el.removeEventListener(n, stop))
  }, [open, place.sheet])

  return { field, pop, open, place, show, close }
}

function Field({ kind, shown, sh, className, placeholder, onKey, ...rest }: any) {
  const small = String(className || "").split(/\s+/).some((c) => /^(h-(7|8|9)|text-xs)$/.test(c))
  return (
    <input {...rest} ref={sh.field} type="text" inputMode="none" autoComplete="off" data-slot="input" role="combobox" aria-haspopup="dialog" aria-expanded={sh.open}
      className={`np-field${small ? " sm" : ""}${sh.open ? " open" : ""}${className ? ` ${className}` : ""}`}
      style={{ ...(rest.style || {}), backgroundImage: kind === "date" ? CAL : CLOCK }}
      value={shown} placeholder={placeholder} onChange={() => {}} onPaste={(e) => e.preventDefault()} onBeforeInput={(e) => e.preventDefault()}
      onClick={() => (sh.open ? sh.close() : sh.show())}
      onKeyDown={(e) => {
        if (!sh.open && ["Enter", " ", "ArrowDown"].includes(e.key)) { e.preventDefault(); sh.show() }
        else if (sh.open && e.key === "Escape") { e.preventDefault(); e.stopPropagation(); sh.close() }
        else if (sh.open && e.key === "Tab") sh.close(false)
        else if (sh.open) onKey?.(e)
      }} />
  )
}

export function NiceDate({ value, onChange, min, max, name, required, ...rest }: FieldProps) {
  const sh = usePop(312, 400)
  const val = typeof value === "string" ? value.slice(0, 10) : ""
  const picked = parse(val)
  const today = iso(new Date())
  const [cur, setCur] = React.useState<string>(val || today)
  const lo = typeof min === "string" && min ? min.slice(0, 10) : "", hi = typeof max === "string" && max ? max.slice(0, 10) : ""
  const ok = (d: string) => (!lo || d >= lo) && (!hi || d <= hi)
  const emit = (v: string) => { const t = { value: v, name, valueAsDate: parse(v) }; onChange?.({ target: t, currentTarget: t }) }
  const choose = (d: string) => { if (!ok(d)) return; emit(d); sh.close() }

  React.useEffect(() => { if (sh.open) setCur(val && parse(val) ? val : ok(today) ? today : lo || hi || today) }, [sh.open]) // eslint-disable-line react-hooks/exhaustive-deps

  const c = parse(cur) || new Date()
  const y = c.getFullYear(), m = c.getMonth()
  const first = new Date(y, m, 1), start = new Date(y, m, 1 - ((first.getDay() + 6) % 7))
  const cells = Array.from({ length: 42 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i))
  const step = (days: number, months = 0) => { const d = parse(cur) || new Date(); if (months) { const day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + months); d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())) } else d.setDate(d.getDate() + days); setCur(iso(d)) }
  const prevOff = !!lo && iso(new Date(y, m, 0)) < lo, nextOff = !!hi && iso(new Date(y, m + 1, 1)) > hi
  const onKey = (e: React.KeyboardEvent) => {
    const k: Record<string, () => void> = { ArrowLeft: () => step(-1), ArrowRight: () => step(1), ArrowUp: () => step(-7), ArrowDown: () => step(7), PageUp: () => step(0, -1), PageDown: () => step(0, 1), Enter: () => choose(cur) }
    if (k[e.key]) { e.preventDefault(); k[e.key]() }
  }

  return (
    <>
      <style href="nice-picker" precedence="default">{CSS}</style>
      <Field {...rest} kind="date" sh={sh} required={required} onKey={onKey} placeholder={rest.placeholder || "jj/mm/aaaa"} shown={picked ? `${p2(picked.getDate())}/${p2(picked.getMonth() + 1)}/${picked.getFullYear()}` : ""} />
      {name && <input type="hidden" name={name} value={val} />}
      {sh.open && createPortal(
        <>
          {sh.place.sheet && <div className="np-veil" onClick={() => sh.close(false)} />}
          <div ref={sh.pop} className={`np-pop${sh.place.sheet ? " sheet" : ""}`} style={sh.place.css} role="dialog" aria-label="Choisir une date">
            <div className="np-head">
              <b><small>{y}</small>{MONTHS[m]}</b>
              <div className="nav">
                <button type="button" onClick={() => step(0, -1)} disabled={prevOff} aria-label="Mois précédent"><ChevronLeft /></button>
                <button type="button" onClick={() => step(0, 1)} disabled={nextOff} aria-label="Mois suivant"><ChevronRight /></button>
              </div>
            </div>
            <div className="np-grid">
              {DAYS.map((d, i) => <i key={d} className={i > 4 ? "we" : ""}>{d}</i>)}
              {cells.map((d) => {
                const s = iso(d)
                return <button type="button" key={s} tabIndex={-1} disabled={!ok(s)} onClick={() => choose(s)} aria-label={`${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`} aria-pressed={s === val}
                  className={`np-day${d.getMonth() !== m ? " out" : ""}${s === today ? " today" : ""}${s === val ? " on" : s === cur && !sh.place.sheet ? " cur" : ""}`}>{d.getDate()}</button>
              })}
            </div>
            <div className="np-foot">
              {!required && <button type="button" disabled={!val} onClick={() => { emit(""); sh.close() }}>Effacer</button>}
              <button type="button" className="go" disabled={!ok(today)} onClick={() => choose(today)}>Aujourd'hui</button>
            </div>
          </div>
        </>, document.body)}
    </>
  )
}

export function NiceTime({ value, onChange, name, required, min: _min, max: _max, ...rest }: FieldProps) {
  const sh = usePop(272, 380)
  const val = typeof value === "string" && /^\d{1,2}:\d{2}/.test(value) ? `${p2(+value.split(":")[0])}:${value.split(":")[1].slice(0, 2)}` : ""
  const [typed, setTyped] = React.useState(val)
  const hours = React.useRef<HTMLDivElement>(null), mins = React.useRef<HTMLDivElement>(null)
  const emit = (v: string) => { if (v !== val) onChange?.({ target: { value: v, name }, currentTarget: { value: v, name } }) }
  const hh = val ? val.slice(0, 2) : "", mm = val ? val.slice(3, 5) : ""

  // Digits typed while the field has the focus (0805 → 08:05), without clicking in the pop-up.
  const buf = React.useRef("")
  React.useEffect(() => { setTyped(val); buf.current = "" }, [val, sh.open])
  React.useEffect(() => {
    if (!sh.open) return
    const t = setTimeout(() => [hours.current, mins.current].forEach((c) => { const b = c?.querySelector(".on") as HTMLElement | null; if (c && b) c.scrollTop = b.offsetTop - c.offsetTop - c.clientHeight / 2 + b.clientHeight / 2 }), 20)
    return () => clearTimeout(t)
  }, [sh.open]) // eslint-disable-line react-hooks/exhaustive-deps

  const type = (raw: string) => {
    const d = raw.replace(/\D/g, "").slice(0, 4)
    setTyped(d.length > 2 ? `${d.slice(0, 2)}:${d.slice(2)}` : d)
    if (d.length === 4 && +d.slice(0, 2) < 24 && +d.slice(2) < 60) emit(`${d.slice(0, 2)}:${d.slice(2)}`)
  }
  const now = () => { const d = new Date(); emit(`${p2(d.getHours())}:${p2(d.getMinutes())}`) }

  return (
    <>
      <style href="nice-picker" precedence="default">{CSS}</style>
      <Field {...rest} kind="time" sh={sh} required={required} placeholder={rest.placeholder || "--:--"} shown={val} onKey={(e: React.KeyboardEvent) => {
        if (e.key === "Enter") { e.preventDefault(); sh.close() }
        else if (/^\d$/.test(e.key)) { e.preventDefault(); buf.current = (buf.current.length >= 4 ? "" : buf.current) + e.key; type(buf.current) }
        else if (e.key === "Backspace") { e.preventDefault(); buf.current = buf.current.slice(0, -1); type(buf.current) }
      }} />
      {name && <input type="hidden" name={name} value={val} />}
      {sh.open && createPortal(
        <>
          {sh.place.sheet && <div className="np-veil" onClick={() => sh.close(false)} />}
          <div ref={sh.pop} className={`np-pop${sh.place.sheet ? " sheet" : ""}`} style={sh.place.css} role="dialog" aria-label="Choisir une heure">
            <div className="np-head">
              <div className="np-time">
                <span className="np-big" aria-live="polite">{typed.length === 5 ? typed : (typed + "--:--".slice(typed.length))}</span>
                {!sh.place.sheet && <small>Vous pouvez taper l'heure au clavier</small>}
              </div>
            </div>
            <div className="np-cols">
              <div><em>Heure</em><div className="np-col" ref={hours}>{Array.from({ length: 24 }, (_, i) => p2(i)).map((h) => <button type="button" key={h} tabIndex={-1} className={h === hh ? "on" : ""} onClick={() => emit(`${h}:${mm || "00"}`)}>{h}</button>)}</div></div>
              <div><em>Minutes</em><div className="np-col" ref={mins}>{Array.from({ length: 60 }, (_, i) => p2(i)).map((n) => <button type="button" key={n} tabIndex={-1} className={n === mm ? "on" : ""} onClick={() => emit(`${hh || "00"}:${n}`)}>{n}</button>)}</div></div>
            </div>
            <div className="np-foot">
              {!required && <button type="button" disabled={!val} onClick={() => { emit(""); sh.close() }}>Effacer</button>}
              <button type="button" onClick={now}>Maintenant</button>
              <button type="button" className="go" onClick={() => sh.close()}>OK</button>
            </div>
          </div>
        </>, document.body)}
    </>
  )
}
