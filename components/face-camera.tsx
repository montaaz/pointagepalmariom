"use client"

/**
 * Face ID camera, shared by the employee space (/espace) and the admin page (/conges).
 * Uses the live camera when the browser allows it (https or localhost). On plain
 * http the browser blocks it, so the phone's own camera app is opened instead
 * (file input with capture), which works everywhere.
 */
import { useEffect, useRef, useState } from "react"
import { Camera, Loader2, ScanFace, X } from "lucide-react"

const CSS = `
.fc-veil{position:fixed;inset:0;z-index:95;display:flex;align-items:flex-end;justify-content:center;background:rgba(12,36,29,.8);backdrop-filter:blur(10px)}
@media (min-width:640px){.fc-veil{align-items:center}}
.fc-sheet{width:100%;max-width:28rem;background:#fff;border-radius:32px 32px 0 0;padding:24px 24px 32px;text-align:center;animation:fcSheet .45s var(--spring,cubic-bezier(.2,.8,.2,1)) both}
@media (min-width:640px){.fc-sheet{border-radius:32px}}
@keyframes fcSheet{from{transform:translateY(60px) scale(.96);opacity:0}to{transform:none;opacity:1}}
.fc-ring{position:relative;margin:24px auto;width:240px;height:240px}
.fc-scan{position:absolute;inset:-6px;border-radius:50%;border:3px solid transparent;border-top-color:#c9a227;border-right-color:#1f6f54;animation:fcSpin 1.4s linear infinite}
@keyframes fcSpin{to{transform:rotate(360deg)}}
.fc-line{position:absolute;left:8%;right:8%;height:2px;background:linear-gradient(90deg,transparent,#7ff0c4,transparent);box-shadow:0 0 14px #7ff0c4;animation:fcLine 2.2s ease-in-out infinite}
@keyframes fcLine{0%,100%{top:14%}50%{top:86%}}
.fc-btn{display:flex;width:100%;align-items:center;justify-content:center;gap:8px;padding:16px 20px;font-size:1rem;background:linear-gradient(135deg,#1f6f54,#175542);color:#fff;border-radius:16px;font-weight:700;box-shadow:0 10px 22px -10px rgba(31,111,84,.7);transition:transform .15s,opacity .15s}
.fc-btn:active{transform:scale(.98)}.fc-btn:disabled{opacity:.55}
@media (prefers-reduced-motion:reduce){.fc-sheet,.fc-scan,.fc-line{animation:none}}
`

/** Square, centered, at most 640 px, as JPEG: the same picture whatever the source. */
function squareJpeg(src: CanvasImageSource, w: number, h: number) {
  const side = Math.min(w, h), size = Math.min(640, side)
  const c = document.createElement("canvas")
  c.width = size; c.height = size
  c.getContext("2d")!.drawImage(src, (w - side) / 2, (h - side) / 2, side, side, 0, 0, size, size)
  return c.toDataURL("image/jpeg", 0.88)
}

export function FaceCamera({ title, hint, busy, error, onShot, onClose, cta = "Scanner mon visage", label = "Face ID" }: {
  title: string; hint: string; busy: boolean; error: string; onShot: (img: string) => void; onClose: () => void; cta?: string; label?: string
}) {
  const video = useRef<HTMLVideoElement>(null)
  const file = useRef<HTMLInputElement>(null)
  const [ready, setReady] = useState(false)
  const [live, setLive] = useState(true) // false: use the phone's camera app instead
  const [still, setStill] = useState<string | null>(null)

  useEffect(() => {
    let stream: MediaStream | null = null, stopped = false
    if (!navigator.mediaDevices?.getUserMedia) { setLive(false); return }
    navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 720 }, height: { ideal: 720 } }, audio: false })
      .then((s) => {
        if (stopped) { s.getTracks().forEach((t) => t.stop()); return }
        stream = s
        if (video.current) { video.current.srcObject = s; video.current.play().then(() => setReady(true)).catch(() => setReady(true)) }
      })
      .catch(() => setLive(false))
    return () => { stopped = true; stream?.getTracks().forEach((t) => t.stop()) }
  }, [])

  const shoot = () => {
    if (!live) { file.current?.click(); return }
    const v = video.current
    if (!v || !v.videoWidth) return
    onShot(squareJpeg(v, v.videoWidth, v.videoHeight))
  }

  const picked = (f: File | undefined) => {
    if (!f) return
    const url = URL.createObjectURL(f)
    const img = new Image()
    img.onload = () => {
      const shot = squareJpeg(img, img.naturalWidth, img.naturalHeight)
      URL.revokeObjectURL(url)
      setStill(shot)
      onShot(shot)
    }
    img.src = url
  }

  return (
    <div className="fc-veil" role="dialog" aria-modal="true" aria-label={title}>
      <style>{CSS}</style>
      <div className="fc-sheet">
        <div className="mb-1 flex items-center justify-between">
          <span className="text-[11px] font-black uppercase tracking-[.22em] text-[#a67c2e]">{label}</span>
          <button onClick={onClose} aria-label="Fermer" className="rounded-full bg-[#f4f8f5] p-2 text-[#12332a]"><X className="h-5 w-5" /></button>
        </div>
        <h2 className="text-xl font-bold text-[#12332a]">{title}</h2>
        <p className="mt-1 text-sm text-[#4d665d]">{hint}</p>
        <div className="fc-ring">
          {(busy || (live && !ready)) && <span className="fc-scan" />}
          <div className="relative h-full w-full overflow-hidden rounded-full border-4 border-white bg-[#0c241d] shadow-[0_18px_40px_-14px_rgba(18,51,42,.6)]">
            {live && <video ref={video} playsInline muted className="h-full w-full scale-x-[-1] object-cover" />}
            {!live && (still
              ? <img src={still} alt="" className="h-full w-full object-cover" />
              : <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-6 text-sm text-white/80"><Camera className="h-10 w-10 text-[#e6cf7a]" />Prenez une photo du visage, de face.</div>)}
            {((live && ready) || (!live && still && busy)) && <span className="fc-line" />}
          </div>
        </div>
        {error && <p className="mb-3 rounded-xl bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700" role="alert">{error}</p>}
        <input ref={file} type="file" accept="image/*" capture="user" hidden onChange={(e) => { picked(e.target.files?.[0]); e.target.value = "" }} />
        <button onClick={shoot} disabled={busy || (live && !ready)} className="fc-btn">
          {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : live ? <ScanFace className="h-5 w-5" /> : <Camera className="h-5 w-5" />}
          {busy ? "Vérification…" : live ? cta : still ? "Reprendre la photo" : "Prendre la photo"}
        </button>
        <p className="mt-3 text-xs text-[#6b8279]">Visage dégagé, face à la lumière, sans lunettes de soleil ni masque.</p>
      </div>
    </div>
  )
}
