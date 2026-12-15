"use client"

/**
 * Face ID camera, in the style of the iPhone set-up screen. Shared by the
 * employee space (/espace) and the admin page (/conges).
 *
 *  - enroll: intro → live scan. A ring of ticks lights up as the head turns in
 *    a circle (the server tells where the face is and how it is turned, from
 *    each frame). One facing photo plus a few turned ones are sent; the server
 *    averages their signatures.
 *  - verify: live camera, the photo is taken by itself as soon as the face is
 *    centred and facing.
 *  - Without the live camera (plain http blocks it), the phone's camera app
 *    takes one photo instead.
 */
import { useCallback, useEffect, useRef, useState } from "react"
import { Camera, Loader2, X } from "lucide-react"

export type FaceProbe = { face: boolean; message?: string; yaw: number; pitch: number; cx: number; cy: number; size: number; dark?: boolean }

const N = 72                 // ticks around the circle
const DONE_AT = 0.86         // share of lit ticks that completes the scan
const YAW = 0.13, PITCH = 0.08 // head turn (from the straight position) that lights a tick

function squareJpeg(src: CanvasImageSource, w: number, h: number, max = 640, q = 0.88) {
  const side = Math.min(w, h), size = Math.min(max, side)
  const c = document.createElement("canvas")
  c.width = size; c.height = size
  c.getContext("2d")!.drawImage(src, (w - side) / 2, (h - side) / 2, side, side, 0, 0, size, size)
  return c.toDataURL("image/jpeg", q)
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

function Ring({ lit, state }: { lit: boolean[]; state: "idle" | "scan" | "busy" | "done" | "error" }) {
  return (
    <svg className={`fx-ring ${state}`} viewBox="0 0 300 300" aria-hidden>
      {Array.from({ length: N }, (_, i) => {
        const a = (i / N) * 360
        return <line key={i} className={lit[i] ? "on" : ""} x1="150" y1="9" x2="150" y2="25" transform={`rotate(${a} 150 150)`} style={{ ["--i" as any]: i }} />
      })}
    </svg>
  )
}

function Glyph({ done }: { done?: boolean }) {
  return done ? (
    <svg className="fx-glyph ok" viewBox="0 0 100 100" aria-hidden><circle cx="50" cy="50" r="44" /><path d="M30 52 l13 13 l27 -30" /></svg>
  ) : (
    <svg className="fx-glyph" viewBox="0 0 100 100" aria-hidden>
      <circle cx="50" cy="50" r="44" />
      <path d="M36 38 v8 M64 38 v8 M51 38 v17 q0 4 -5 4 M36 68 q14 11 28 0" />
    </svg>
  )
}

export function FaceCamera({ mode = "enroll", title, hint, busy, error, done, onShot, onClose, probe, cta = "Démarrer", label = "Face ID", password }: {
  mode?: "enroll" | "verify"
  title: string; hint: string; busy: boolean; error: string; done?: boolean
  onShot: (image: string, images?: string[]) => void
  onClose: () => void
  probe?: (image: string) => Promise<FaceProbe | null>
  cta?: string; label?: string
  /** Asked on the first screen, before the scan (turning Face ID on needs the password). */
  password?: { value: string; onChange: (v: string) => void }
}) {
  const video = useRef<HTMLVideoElement>(null)
  const file = useRef<HTMLInputElement>(null)
  const stream = useRef<MediaStream | null>(null)
  const [live, setLive] = useState<boolean | null>(null) // null: still asking the browser
  const [ready, setReady] = useState(false)
  const [phase, setPhase] = useState<"intro" | "scan" | "sent">(mode === "verify" ? "scan" : "intro")
  const [lit, setLit] = useState<boolean[]>(() => new Array(N).fill(false))
  const [tip, setTip] = useState("")
  const [still, setStill] = useState<string | null>(null)
  const [canFinish, setCanFinish] = useState(false)
  const [round, setRound] = useState(0)
  const run = useRef(0)
  const shots = useRef<{ front: string | null; sectors: Map<number, string> }>({ front: null, sectors: new Map() })

  // camera
  useEffect(() => {
    let stopped = false
    if (!navigator.mediaDevices?.getUserMedia) { setLive(false); return }
    navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 960 }, height: { ideal: 960 } }, audio: false })
      .then((s) => {
        if (stopped) { s.getTracks().forEach((t) => t.stop()); return }
        stream.current = s; setLive(true)
      })
      .catch(() => setLive(false))
    return () => { stopped = true; run.current++; stream.current?.getTracks().forEach((t) => t.stop()) }
  }, [])
  // attach the stream whenever the <video> is on screen
  useEffect(() => {
    const v = video.current
    if (!v || !stream.current || v.srcObject === stream.current) return
    v.srcObject = stream.current
    v.play().then(() => setReady(true)).catch(() => setReady(true))
  })

  const frame = (max: number, q: number) => {
    const v = video.current
    if (!v || !v.videoWidth) return null
    return squareJpeg(v, v.videoWidth, v.videoHeight, max, q)
  }

  const finish = useCallback(() => {
    const s = shots.current
    run.current++
    const front = s.front || frame(640, 0.88)
    if (!front) return
    // up to four turned photos, spread around the circle
    const order = [0, 4, 2, 6, 1, 5, 3, 7]
    const extra = order.map((k) => s.sectors.get(k)).filter(Boolean).slice(0, 4) as string[]
    setPhase("sent")
    onShot(front, [front, ...extra])
  }, [onShot]) // eslint-disable-line react-hooks/exhaustive-deps

  // live scan loop
  useEffect(() => {
    if (phase !== "scan" || !live || !ready) return
    const me = ++run.current
    const alive = () => run.current === me
    const base: { yaw: number; pitch: number }[] = []
    let prev: number | null = null, good = 0
    const started = Date.now()
    const litNow = new Array(N).fill(false)
    shots.current = { front: null, sectors: new Map() }
    setLit(litNow.slice()); setCanFinish(false)
    setTip(mode === "verify" ? "Regardez l'écran" : "Placez votre visage dans le cercle")

    ;(async () => {
      while (alive()) {
        const t0 = Date.now()
        const img = frame(480, 0.72)
        let r: FaceProbe | null = null
        if (img && probe) { try { r = await probe(img) } catch { r = null } }
        if (!alive()) return
        if (!probe) { setTip(""); return } // no guidance available: manual button
        if (!r) { setTip("Connexion au service Face ID…") }
        else if (!r.face) { setTip(r.message || "Placez votre visage dans le cercle"); good = 0 }
        else if (r.dark) setTip("Trop sombre : placez-vous face à la lumière")
        else if (r.size < 0.24) setTip("Rapprochez-vous")
        else if (r.size > 0.8) setTip("Reculez un peu")
        else if (Math.abs(r.cx - 0.5) > 0.2 || Math.abs(r.cy - 0.5) > 0.22) setTip("Centrez votre visage dans le cercle")
        else if (mode === "verify") {
          // glance: two good frames in a row and the photo goes by itself
          if (++good >= 2) { run.current++; setPhase("sent"); onShot(frame(640, 0.88)!); return }
          setTip("Ne bougez plus…")
        } else if (img) {
          if (base.length < 3) {
            base.push({ yaw: r.yaw, pitch: r.pitch })
            if (!shots.current.front || base.length === 2) shots.current.front = frame(640, 0.88)
            setTip("Gardez la tête droite…")
          } else {
            const y0 = base.map((b) => b.yaw).sort((a, b) => a - b)[1], p0 = base.map((b) => b.pitch).sort((a, b) => a - b)[1]
            const nx = -(r.yaw - y0) / YAW, ny = (r.pitch - p0) / PITCH // the picture is shown mirrored
            setTip("Bougez lentement la tête pour compléter le cercle.")
            if (Math.hypot(nx, ny) >= 1) {
              let ang = (Math.atan2(ny, nx) * 180) / Math.PI + 90 // 0° at the top, clockwise
              ang = (ang + 360) % 360
              const mark = (deg: number) => { for (let i = 0; i < N; i++) { const a = (i / N) * 360; let d = Math.abs(a - deg) % 360; if (d > 180) d = 360 - d; if (d <= 20) litNow[i] = true } }
              mark(ang)
              if (prev !== null) { // fill the arc travelled since the last frame
                let d = ang - prev; if (d > 180) d -= 360; if (d < -180) d += 360
                if (Math.abs(d) <= 110) for (let k = 1; k < 6; k++) mark(prev + (d * k) / 6)
              }
              prev = ang
              const sector = Math.round(ang / 45) % 8
              if (!shots.current.sectors.has(sector)) shots.current.sectors.set(sector, frame(640, 0.88)!)
              setLit(litNow.slice())
              const share = litNow.filter(Boolean).length / N
              if (share >= DONE_AT) { setLit(new Array(N).fill(true)); await sleep(350); if (alive()) finish(); return }
            } else prev = null
            const spent = Date.now() - started
            if ((spent > 18000 && litNow.filter(Boolean).length / N >= 0.4) || spent > 28000) setCanFinish(true)
          }
        }
        const wait = 260 - (Date.now() - t0)
        if (wait > 0) await sleep(wait)
      }
    })()
    return () => { run.current++ }
  }, [phase, live, ready, round]) // eslint-disable-line react-hooks/exhaustive-deps

  // an error from the server: back to scanning
  useEffect(() => { if (error && phase === "sent") setPhase("intro") }, [error]) // eslint-disable-line react-hooks/exhaustive-deps

  const picked = (f: File | undefined) => {
    if (!f) return
    const url = URL.createObjectURL(f)
    const img = new Image()
    img.onload = () => {
      const shot = squareJpeg(img, img.naturalWidth, img.naturalHeight)
      URL.revokeObjectURL(url)
      setStill(shot); setPhase("sent")
      onShot(shot, [shot])
    }
    img.src = url
  }

  const showVideo = live && (phase === "scan" || (phase === "sent" && !still))
  const ringState: "idle" | "scan" | "busy" | "done" | "error" = done ? "done" : (busy || (phase === "sent" && !error)) ? "busy" : phase === "scan" ? "scan" : error ? "error" : "idle"
  const lines = done
    ? [mode === "verify" ? "Reconnu" : "Face ID est configuré", mode === "verify" ? "Ouverture de votre espace…" : "Le visage est enregistré."]
    : ringState === "busy" ? ["Analyse du visage…", "Un instant."]
    : phase === "scan" ? [tip || hint, mode === "enroll" ? "Faites un cercle avec la tête pour capturer tous les angles du visage." : ""]
    : error ? ["Réessayez", error]
    : [title, hint]

  return (
    <div className="fx-veil" role="dialog" aria-modal="true" aria-label={title}>
      <style>{CSS}</style>
      <div className="fx">
        <div className="fx-top">
          <button type="button" className="fx-close" onClick={onClose} aria-label="Fermer"><X /></button>
          <span className="fx-label">{label}</span>
          <span className="fx-sp" />
        </div>

        <div className={`fx-stage ${ringState}`}>
          <Ring lit={done ? new Array(N).fill(true) : lit} state={ringState} />
          <div className={`fx-eye${showVideo || still ? " cam" : ""}`}>
            {showVideo && <video ref={video} playsInline muted className="fx-video" />}
            {!showVideo && still && <img src={still} alt="" className="fx-video still" />}
            {(showVideo || still) && !done && <><span className="fx-cross h" /><span className="fx-cross v" /><span className="fx-sweep" /></>}
            {(!(showVideo || still) || done) && <Glyph done={done} />}
          </div>
        </div>

        <div className="fx-text" aria-live="polite">
          <h2 key={lines[0]}>{lines[0]}</h2>
          {lines[1] && <p>{lines[1]}</p>}
        </div>

        <div className="fx-acts">
          <input ref={file} type="file" accept="image/*" capture="user" hidden onChange={(e) => { picked(e.target.files?.[0]); e.target.value = "" }} />
          {done ? null : ringState === "busy" ? (
            <button type="button" className="fx-btn ghost" disabled><Loader2 className="fx-spin" />Vérification…</button>
          ) : phase === "intro" ? (
            <>
            {password && (
              <label className="fx-pw">
                <span>Mot de passe</span>
                <input type="password" autoComplete="current-password" value={password.value} onChange={(e) => password.onChange(e.target.value)} placeholder="Confirmez votre mot de passe" autoFocus />
              </label>
            )}
            {password && !password.value ? <button type="button" className="fx-btn" disabled>{live === false ? "Prendre la photo" : error ? "Recommencer" : cta}</button>
            : live === null ? <button type="button" className="fx-btn" disabled><Loader2 className="fx-spin" />Caméra…</button>
            : live ? <button type="button" className="fx-btn" onClick={() => { setStill(null); setPhase("scan") }}>{error ? "Recommencer" : cta}</button>
            : <>
                <button type="button" className="fx-btn" onClick={() => file.current?.click()}><Camera />{error ? "Reprendre la photo" : "Prendre la photo"}</button>
                <p className="fx-note">La caméra en direct demande une connexion sécurisée (https) : l'appareil photo du téléphone est utilisé.</p>
              </>}
            </>
          ) : phase === "scan" ? (
            <>
              {(!probe || canFinish) && <button type="button" className="fx-btn" onClick={() => mode === "verify" ? (run.current++, setPhase("sent"), onShot(frame(640, 0.88)!)) : finish()}>{mode === "verify" ? "Prendre la photo" : "Terminer le scan"}</button>}
              <button type="button" className="fx-btn ghost" onClick={() => { run.current++; setLit(new Array(N).fill(false)); setRound((r) => r + 1) }}>Recommencer</button>
            </>
          ) : null}
        </div>
      </div>
    </div>
  )
}

const CSS = `
.fx-veil{position:fixed;inset:0;z-index:95;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.62);backdrop-filter:blur(12px);animation:fxFade .25s ease both}
@keyframes fxFade{from{opacity:0}}
.fx{position:relative;display:flex;flex-direction:column;align-items:center;width:min(430px,100vw);min-height:min(760px,100dvh);max-height:100dvh;padding:18px 24px max(26px,env(safe-area-inset-bottom));background:#000;color:#fff;border-radius:44px;box-shadow:0 40px 100px -20px rgba(0,0,0,.8),inset 0 0 0 1px rgba(255,255,255,.07);
  font-family:-apple-system,BlinkMacSystemFont,"SF Pro Display","Segoe UI",Inter,system-ui,sans-serif;animation:fxIn .6s var(--spring,cubic-bezier(.2,.8,.2,1)) both;overflow:hidden}
@keyframes fxIn{from{opacity:0;transform:translateY(30px) scale(.96)}to{opacity:1;transform:none}}
@media (max-width:520px){.fx{width:100vw;min-height:100dvh;border-radius:0;padding-top:max(16px,env(safe-area-inset-top))}}
.fx-top{width:100%;display:flex;align-items:center;justify-content:space-between}
.fx-close{width:44px;height:44px;border-radius:50%;border:0;background:#1c1c1e;color:#fff;display:flex;align-items:center;justify-content:center;cursor:pointer}
.fx-close svg{width:22px;height:22px}
.fx-label{font-size:12px;font-weight:600;letter-spacing:.14em;text-transform:uppercase;color:#8e8e93;text-align:center;max-width:62%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fx-sp{width:44px}
.fx-stage{position:relative;width:min(78vw,330px);aspect-ratio:1;margin:clamp(18px,5vh,46px) 0 clamp(18px,4vh,34px)}
.fx-ring{position:absolute;inset:0;width:100%;height:100%;overflow:visible}
.fx-ring line{stroke:#8e8e93;stroke-width:4.2;stroke-linecap:round;opacity:.55;transform-box:view-box;transition:stroke .25s,opacity .25s}
.fx-ring line.on{stroke:#30d158;opacity:1;stroke-width:5.2}
.fx-ring.idle line{animation:fxShim 2.4s linear infinite;animation-delay:calc(var(--i) * -33.3ms)}
@keyframes fxShim{0%,100%{opacity:.28}12%{opacity:.95}}
.fx-ring.busy line{animation:fxShim 1.1s linear infinite;animation-delay:calc(var(--i) * -15.2ms)}
.fx-ring.busy line.on{animation:none}
.fx-ring.done line{stroke:#30d158;opacity:1;animation:fxDone .5s cubic-bezier(.2,.8,.2,1) both;animation-delay:calc(var(--i) * 6ms)}
@keyframes fxDone{from{opacity:.3}to{opacity:1}}
.fx-eye{position:absolute;inset:13%;border-radius:50%;overflow:hidden;display:flex;align-items:center;justify-content:center;transition:transform .5s var(--spring,ease)}
.fx-eye.cam{background:#0a0a0c;box-shadow:0 0 0 1px rgba(255,255,255,.06)}
.fx-video{width:100%;height:100%;object-fit:cover;transform:scaleX(-1);animation:fxOpen .7s var(--spring,cubic-bezier(.2,.8,.2,1)) both}
.fx-video.still{transform:none}
@keyframes fxOpen{from{opacity:0;transform:scaleX(-1) scale(1.25);filter:blur(10px)}to{opacity:1}}
.fx-cross{position:absolute;background:rgba(120,170,255,.38);box-shadow:0 0 8px rgba(120,170,255,.6);pointer-events:none}
.fx-cross.h{left:0;right:0;top:50%;height:1px}.fx-cross.v{top:0;bottom:0;left:50%;width:1px}
.fx-sweep{position:absolute;left:0;right:0;height:38%;background:linear-gradient(180deg,transparent,rgba(48,209,88,.16) 70%,rgba(48,209,88,.45));pointer-events:none;animation:fxSweep 2.4s cubic-bezier(.45,0,.55,1) infinite}
@keyframes fxSweep{0%{top:-40%}100%{top:105%}}
.fx-stage.busy .fx-eye{transform:scale(.97)}
.fx-stage.done .fx-eye{transform:scale(.9)}
.fx-glyph{width:58%;height:58%;fill:none;stroke:#d1d1d6;stroke-width:4.2;stroke-linecap:round;stroke-linejoin:round;animation:fxPop .6s var(--spring-bouncy,ease) both}
.fx-glyph.ok{stroke:#30d158;stroke-width:5}
.fx-glyph.ok path{stroke-dasharray:70;stroke-dashoffset:70;animation:fxCheck .5s .25s ease-out forwards}
@keyframes fxCheck{to{stroke-dashoffset:0}}
@keyframes fxPop{from{opacity:0;transform:scale(.6)}to{opacity:1;transform:none}}
.fx-text{text-align:center;max-width:340px;min-height:110px}
.fx-text h2{margin:0;font-size:clamp(20px,5.4vw,24px);font-weight:700;letter-spacing:-.01em;line-height:1.25;animation:fxTxt .35s ease both}
@keyframes fxTxt{from{opacity:0;transform:translateY(6px)}}
.fx-text p{margin:8px 0 0;font-size:16px;line-height:1.4;color:#8e8e93}
.fx-acts{margin-top:auto;width:100%;display:flex;flex-direction:column;gap:12px;padding-top:12px}
.fx-btn{display:flex;align-items:center;justify-content:center;gap:9px;width:100%;height:56px;border-radius:999px;border:0;background:#0a84ff;color:#fff;font:inherit;font-size:17px;font-weight:600;cursor:pointer;transition:transform .15s,opacity .15s,background .15s}
.fx-btn:active{transform:scale(.98)}.fx-btn:disabled{opacity:.6;cursor:default}
.fx-btn svg{width:20px;height:20px}
.fx-btn.ghost{background:#1c1c1e;box-shadow:inset 0 0 0 1px rgba(255,255,255,.08)}
.fx-pw{display:flex;flex-direction:column;gap:6px;text-align:left;animation:fxTxt .35s ease both}
.fx-pw span{font-size:13px;font-weight:600;color:#8e8e93;padding-left:16px}
.fx-pw input{height:52px;border-radius:14px;border:0;background:#1c1c1e;color:#fff;padding:0 16px;font:inherit;font-size:17px;outline:none;box-shadow:inset 0 0 0 1px rgba(255,255,255,.08)}
.fx-pw input:focus{box-shadow:inset 0 0 0 2px #0a84ff}
.fx-pw input::placeholder{color:#636366}
.fx-note{margin:0;text-align:center;font-size:12px;line-height:1.4;color:#636366}
.fx-spin{animation:fxSpin 1s linear infinite}@keyframes fxSpin{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){.fx,.fx-veil,.fx-ring line,.fx-sweep,.fx-video,.fx-glyph,.fx-text h2{animation:none!important}}
`
