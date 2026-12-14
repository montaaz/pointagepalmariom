"use client"

/**
 * ESPACE EMPLOYÉ — the employee's own space, made for the phone.
 * Sign-in with identifiant + mot de passe or Face ID, month dashboard,
 * planning, leave requests, profile. Talks only to /api/espace/*.
 */
import { pickFile } from "@/components/nice-file"
import { NiceDate } from "@/components/ui/nice-picker"
import { askConfirm } from "@/components/nice-dialogs"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import Image from "next/image"
import {
  Home, CalendarDays, Palmtree, UserRound, ScanFace, LogOut, ChevronLeft, ChevronRight, Clock, Check, X,
  Eye, EyeOff, Loader2, Plus, ShieldCheck, KeyRound, AlarmClock, CalendarX2, Timer, Sparkles, Moon, Sun, FileUp,
} from "lucide-react"

type Me = { id: number; name: string; department: string; login: string; mustChange: boolean; hasFace: boolean; deviceTrusted: boolean }
type Day = { date: string; status: string; label: string; in: string | null; out: string | null; late: number; worked: number }

const api = async (path: string, body?: any) => {
  let res: Response
  try {
    res = await fetch(`/api/espace/${path}`, body === undefined ? { cache: "no-store" } : {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    })
  } catch {
    // No network: an answer is still returned, so no screen stays on its spinner.
    return { status: 0, ok: false, message: "Connexion impossible. Vérifiez votre réseau, puis réessayez." }
  }
  const data = await res.json().catch(() => ({ ok: false, message: "Erreur du serveur." }))
  // Session ended while the space was open: back to the sign-in screen.
  if (res.status === 401 && typeof window !== "undefined" && !/^(me|login|face-login|logout)$/.test(path) && /^Session expirée/.test(String(data?.message || ""))) window.location.reload()
  return { status: res.status, ...data }
}

const MONTHS = ["Janvier", "Février", "Mars", "Avril", "Mai", "Juin", "Juillet", "Août", "Septembre", "Octobre", "Novembre", "Décembre"]
const WD = ["L", "M", "M", "J", "V", "S", "D"]
const frDate = (s: string, long = false) => {
  const [y, m, d] = s.split("-").map(Number)
  return new Date(y, m - 1, d).toLocaleDateString("fr-FR", long ? { weekday: "long", day: "numeric", month: "long" } : { day: "numeric", month: "short" })
}
const hours = (min: number) => `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, "0")}`
const TONE: Record<string, { tile: string; dot: string; chip: string; name: string }> = {
  present: { tile: "pt-present bg-emerald-100 text-emerald-800", dot: "bg-emerald-500", chip: "bg-emerald-50 text-emerald-700 border-emerald-200", name: "Présent" },
  late: { tile: "pt-late bg-amber-100 text-amber-800", dot: "bg-amber-500", chip: "bg-amber-50 text-amber-700 border-amber-200", name: "Retard" },
  absent: { tile: "pt-absent bg-rose-100 text-rose-800", dot: "bg-rose-500", chip: "bg-rose-50 text-rose-700 border-rose-200", name: "Absent" },
  justified: { tile: "pt-justified bg-sky-100 text-sky-800", dot: "bg-sky-500", chip: "bg-sky-50 text-sky-700 border-sky-200", name: "Justifié" },
  sick: { tile: "pt-sick bg-sky-100 text-sky-800", dot: "bg-sky-500", chip: "bg-sky-50 text-sky-700 border-sky-200", name: "Maladie" },
  leave: { tile: "pt-leave bg-violet-100 text-violet-800", dot: "bg-violet-500", chip: "bg-violet-50 text-violet-700 border-violet-200", name: "Congé" },
  rest: { tile: "pt-rest bg-slate-100 text-slate-400", dot: "bg-slate-300", chip: "bg-slate-50 text-slate-500 border-slate-200", name: "Repos" },
  pending: { tile: "pt-pending bg-[#fbf6e6] text-[#8a6a14]", dot: "bg-[#c9a227]", chip: "bg-[#fbf6e6] text-[#8a6a14] border-[#ead9a0]", name: "Aujourd'hui" },
  planned: { tile: "pt-planned bg-white text-[#9fb3aa] border border-[#e6efe9]", dot: "bg-transparent", chip: "bg-white text-[#4d665d] border-[#dbe7e0]", name: "Prévu" },
  none: { tile: "pt-none bg-white/60 text-[#c2d0c9]", dot: "bg-transparent", chip: "bg-white text-slate-400 border-slate-100", name: "" },
}
const STATUS_CHIP: Record<string, string> = {
  "En attente": "bg-[#fbf6e6] text-[#8a6a14] border-[#ead9a0]",
  "Approuvé": "bg-emerald-50 text-emerald-700 border-emerald-200",
  "Refusé": "bg-rose-50 text-rose-700 border-rose-200",
  "Annulé": "bg-slate-50 text-slate-500 border-slate-200",
  "Validé": "bg-emerald-50 text-emerald-700 border-emerald-200",
}

const CSS = `
.pe{min-height:100dvh;background:radial-gradient(1200px 600px at 80% -10%,#dcebe3 0%,transparent 60%),radial-gradient(900px 500px at -10% 30%,#f3ead2 0%,transparent 55%),#f4f8f5;color:#12332a}
.pe-hero{background:linear-gradient(145deg,#0c241d 0%,#175542 55%,#1f6f54 100%);position:relative;overflow:hidden}
.pe-hero:before{content:"";position:absolute;inset:-40% -20% auto auto;width:420px;height:420px;border-radius:50%;background:radial-gradient(closest-side,rgba(201,162,39,.35),transparent);filter:blur(8px)}
.pe-hero:after{content:"";position:absolute;inset:0;background-image:linear-gradient(rgba(255,255,255,.05) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.05) 1px,transparent 1px);background-size:28px 28px;mask-image:linear-gradient(180deg,rgba(0,0,0,.7),transparent)}
.pe-card{background:rgba(255,255,255,.86);backdrop-filter:blur(14px);border:1px solid rgba(255,255,255,.9);box-shadow:0 10px 30px -14px rgba(18,51,42,.28);border-radius:24px}
.pe-gold{background:linear-gradient(135deg,#c9a227,#a67c2e)}
.pe-btn{background:linear-gradient(135deg,#1f6f54,#175542);color:#fff;border-radius:16px;font-weight:700;box-shadow:0 10px 22px -10px rgba(31,111,84,.7);transition:transform .15s,opacity .15s}
.pe-btn:active{transform:scale(.98)}.pe-btn:disabled{opacity:.55}
.pe-in{width:100%;border-radius:14px;border:1px solid #cfe0d7;background:#fff;padding:13px 14px;font-size:16px;outline:none;transition:border .15s,box-shadow .15s}
.pe-in:focus{border-color:#1f6f54;box-shadow:0 0 0 4px rgba(31,111,84,.12)}
.pe-rise{animation:peRise .45s cubic-bezier(.2,.8,.2,1) both}
@keyframes peRise{from{opacity:0;transform:translateY(12px)}to{opacity:1;transform:none}}
.pe-scan{position:absolute;inset:-6px;border-radius:50%;border:3px solid transparent;border-top-color:#c9a227;border-right-color:#1f6f54;animation:peSpin 1.4s linear infinite}
@keyframes peSpin{to{transform:rotate(360deg)}}
.pe-line{position:absolute;left:8%;right:8%;height:2px;background:linear-gradient(90deg,transparent,#7ff0c4,transparent);box-shadow:0 0 14px #7ff0c4;animation:peLine 2.2s ease-in-out infinite}
@keyframes peLine{0%,100%{top:14%}50%{top:86%}}
.pe-sheet{animation:peSheet .3s cubic-bezier(.2,.8,.2,1) both}
@keyframes peSheet{from{transform:translateY(40px);opacity:0}to{transform:none;opacity:1}}
.pe-ring{transition:stroke-dashoffset 1s cubic-bezier(.2,.8,.2,1)}
.pe-wrap{max-width:1152px;margin:0 auto}
.pe-head{padding:22px 16px 56px}
.pe-glass{background:rgba(255,255,255,.09);border:1px solid rgba(255,255,255,.14);border-radius:24px;padding:12px 14px 14px;backdrop-filter:blur(10px)}
.pe-d,.pe-d-block{display:none}
.pe-cols{display:grid;grid-template-columns:minmax(0,1fr);gap:12px;padding:0 14px 120px;margin-top:-40px}
.pe-col{display:contents}
.pe-o1{order:1}.pe-o2{order:2}.pe-o3{order:3}.pe-o4{order:4}.pe-o5{order:5}
.pe-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}
.pe-stat{padding:10px;border-radius:18px}
.pe-days{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:5px}
.pe-day{background:rgba(255,255,255,.9);border:1px solid #dbe7e0;border-radius:16px;padding:8px 2px;text-align:center;color:#12332a;overflow:hidden}
.pe-day-on{background:#12332a;border-color:#12332a;color:#fff;box-shadow:0 10px 20px -10px rgba(18,51,42,.7)}
.pe-day-rest{background:transparent;border-style:dashed;color:#9fb3aa}
.pe-tile{height:38px;border-radius:12px;display:flex;align-items:center;justify-content:center;transition:transform .15s}
.pe-tile:active{transform:scale(.94)}
.pe-bars{display:flex;align-items:flex-end;gap:10px;height:92px}
.pe-barcol{flex:1;height:100%;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;gap:4px}
.pe-bar{width:100%;max-width:56px;border-radius:10px;background:linear-gradient(0deg,#175542,#39a57e);transition:height .7s cubic-bezier(.2,.8,.2,1)}
@media (max-width:359px){.pe-day p:last-child{font-size:9px}}
@media (min-width:1024px){
.pe-wrap{padding:24px 24px 0}
.pe-head{border-radius:32px;padding:40px 40px 96px}
.pe-m{display:none}.pe-d{display:flex}.pe-d-block{display:block}
.pe-cols{grid-template-columns:minmax(0,1.08fr) minmax(0,.92fr);gap:20px;align-items:start;padding:0 24px 130px;margin-top:-64px}
.pe-col{display:flex;flex-direction:column;gap:20px;min-width:0}
.pe-stats{gap:14px}.pe-stat{padding:16px;border-radius:24px}
.pe-day{padding:12px 4px}.pe-tile{height:50px;border-radius:16px}
.pe-bars{height:150px}
.pe-col .pe-o4{order:1}.pe-col .pe-o2{order:2}
}
@media (prefers-reduced-motion:reduce){.pe-rise,.pe-scan,.pe-line,.pe-sheet{animation:none}}
/* ── Emerald & gold finish: same colours as the admin pages (#04261a → #0b5a3c, #12a86a, gold #e9c877) ── */
.pe{background:radial-gradient(1200px 600px at 85% -10%,#d3efe0 0%,transparent 60%),radial-gradient(900px 500px at -10% 30%,#f6ecd0 0%,transparent 55%),#f1f8f4}
.pe-hero{background:linear-gradient(150deg,#04261a 0%,#0b5a3c 62%,#0f7a50 100%)}
.pe-hero:before{background:radial-gradient(closest-side,rgba(233,200,119,.4),transparent)}
.pe-card{background:#fff;backdrop-filter:none;border:1px solid #cfe3d8;box-shadow:0 1px 2px rgba(5,42,28,.04),0 18px 40px -30px rgba(5,42,28,.5)}
.pe-gold{background:linear-gradient(145deg,#f0d58c,#c9a03d);color:#3d2f05;box-shadow:0 10px 18px -12px rgba(176,138,46,.9),inset 0 1px 0 rgba(255,255,255,.4)}
.pe-btn{background:linear-gradient(155deg,#12a86a,#0a6a45);border:1px solid #0a6a45;box-shadow:0 12px 22px -12px rgba(10,106,69,.9),inset 0 1px 0 rgba(255,255,255,.22);font-weight:800}
.pe-btn:hover:not(:disabled){filter:brightness(1.07)}
.pe-in{border-color:#cfe3d8}
.pe-in:focus{border-color:#12a86a;box-shadow:0 0 0 3px rgba(18,168,106,.18)}
.pe-glass{background:rgba(255,255,255,.1);border-color:rgba(255,255,255,.18)}
.pe-day{border-color:#cfe3d8;background:#fff}
.pe-day-on{background:linear-gradient(145deg,#0a4a32,#0f7a50);border-color:#0a4a32;color:#fff;box-shadow:0 12px 22px -12px rgba(10,74,50,.95),inset 0 1px 0 rgba(255,255,255,.16)}
.pe-day-rest{background:transparent;border-style:dashed;border-color:#cfe3d8}
.pe-bar{background:linear-gradient(0deg,#0a5c3d,#12a86a);box-shadow:inset 0 1px 0 rgba(255,255,255,.28)}
.pe .pe-tile{font-weight:800;font-variant-numeric:tabular-nums}
.pe .pe-tile.pt-present{background:linear-gradient(145deg,#12a86a,#0a5c3d);color:#fff;box-shadow:inset 0 1px 0 rgba(255,255,255,.28)}
.pe .pe-tile.pt-late{background:linear-gradient(145deg,#f7d06a,#e0a22a);color:#4a3203;box-shadow:inset 0 1px 0 rgba(255,255,255,.4)}
.pe .pe-tile.pt-absent{background:linear-gradient(145deg,#ef5b4d,#b3261a);color:#fff;box-shadow:inset 0 1px 0 rgba(255,255,255,.25)}
.pe .pe-tile.pt-leave{background:linear-gradient(145deg,#2bb6a8,#0f7f77);color:#fff;box-shadow:inset 0 1px 0 rgba(255,255,255,.25)}
.pe .pe-tile.pt-sick,.pe .pe-tile.pt-justified{background:linear-gradient(145deg,#5aa9e6,#2b6fb3);color:#fff;box-shadow:inset 0 1px 0 rgba(255,255,255,.25)}
.pe .pe-tile.pt-rest{background:#eef2f0;color:#9aaba3}
.pe .pe-tile.pt-planned{background:#d9f5e6;color:#0a6a45;border:0}
.pe .pe-tile.pt-pending{background:#fff;color:#0a4a32}
.pe .pe-tile.pt-none{background:rgba(255,255,255,.6);color:#c2d0c9}
.pe .pe-tile.pt-today{--tw-ring-color:#e9c877;box-shadow:0 0 0 2.5px #e9c877}
.pe .pe-tile.pt-on{background:linear-gradient(145deg,#04261a,#0b5a3c);color:#fff;box-shadow:0 0 0 2.5px #e9c877,0 10px 18px -10px rgba(5,42,28,.9)}
.pe-nav{border-color:#cfe3d8;box-shadow:0 18px 40px -14px rgba(5,42,28,.5)}
.pe-tab.on{background:linear-gradient(135deg,#0a4a32,#0f7a50);box-shadow:0 12px 22px -14px rgba(10,74,50,.95),inset 0 1px 0 rgba(255,255,255,.16)}
.pe-tab.on svg{color:#e9c877}
.pe-tab:not(.on):hover{background:#eaf6ef;color:#0a6a45}
.pe ::selection{background:#bdf0d5;color:#052a1c}
.pe span.bg-violet-500{background:#1aa79a}
`

// ------------------------------------------------------------- Face camera
function FaceCamera({ title, hint, busy, error, onShot, onClose }: {
  title: string; hint: string; busy: boolean; error: string; onShot: (img: string) => void; onClose: () => void
}) {
  const video = useRef<HTMLVideoElement>(null)
  const [ready, setReady] = useState(false)
  const [camError, setCamError] = useState("")

  useEffect(() => {
    let stream: MediaStream | null = null, stopped = false
    if (!navigator.mediaDevices?.getUserMedia) { setCamError("La caméra n'est pas disponible sur ce navigateur (une connexion sécurisée https est nécessaire)."); return }
    navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 720 }, height: { ideal: 720 } }, audio: false })
      .then((s) => {
        if (stopped) { s.getTracks().forEach((t) => t.stop()); return }
        stream = s
        if (video.current) { video.current.srcObject = s; video.current.play().then(() => setReady(true)).catch(() => setReady(true)) }
      })
      .catch(() => setCamError("Autorisez l'accès à la caméra pour utiliser Face ID."))
    return () => { stopped = true; stream?.getTracks().forEach((t) => t.stop()) }
  }, [])

  const shoot = () => {
    const v = video.current
    if (!v || !v.videoWidth) return
    const side = Math.min(v.videoWidth, v.videoHeight), size = Math.min(640, side)
    const c = document.createElement("canvas")
    c.width = size; c.height = size
    c.getContext("2d")!.drawImage(v, (v.videoWidth - side) / 2, (v.videoHeight - side) / 2, side, side, 0, 0, size, size)
    onShot(c.toDataURL("image/jpeg", 0.88))
  }

  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-[#0c241d]/80 backdrop-blur-md sm:items-center" role="dialog" aria-modal="true" aria-label={title}>
      <div className="pe-sheet w-full max-w-md rounded-t-[32px] bg-white p-6 pb-8 text-center sm:rounded-[32px]">
        <div className="mb-1 flex items-center justify-between">
          <span className="text-[11px] font-black uppercase tracking-[.22em] text-[#a67c2e]">Face ID</span>
          <button onClick={onClose} aria-label="Fermer" className="rounded-full bg-[#f4f8f5] p-2 text-[#12332a]"><X className="h-5 w-5" /></button>
        </div>
        <h2 className="text-xl font-bold">{title}</h2>
        <p className="mt-1 text-sm text-[#4d665d]">{hint}</p>
        <div className="relative mx-auto my-6 h-60 w-60">
          {(busy || !ready) && !camError && <span className="pe-scan" />}
          <div className="relative h-full w-full overflow-hidden rounded-full border-4 border-white bg-[#0c241d] shadow-[0_18px_40px_-14px_rgba(18,51,42,.6)]">
            <video ref={video} playsInline muted className="h-full w-full scale-x-[-1] object-cover" />
            {ready && !camError && <span className="pe-line" />}
            {camError && <div className="absolute inset-0 flex items-center justify-center p-6 text-sm text-white/80">{camError}</div>}
          </div>
        </div>
        {error && <p className="mb-3 rounded-xl bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700" role="alert">{error}</p>}
        <button onClick={shoot} disabled={!ready || busy || !!camError} className="pe-btn flex w-full items-center justify-center gap-2 px-5 py-4 text-base">
          {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <ScanFace className="h-5 w-5" />}
          {busy ? "Vérification…" : "Scanner mon visage"}
        </button>
        <p className="mt-3 text-xs text-[#6b8279]">Regardez l'écran, visage dégagé, face à la lumière.</p>
      </div>
    </div>
  )
}

// ------------------------------------------------------------------ Login
function Login({ device, onDone }: { device: { name: string } | null; onDone: () => void }) {
  const [login, setLogin] = useState(""), [password, setPassword] = useState(""), [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false), [error, setError] = useState("")
  const [face, setFace] = useState(false), [faceBusy, setFaceBusy] = useState(false), [faceError, setFaceError] = useState("")

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError("")
    const r = await api("login", { login, password })
    setBusy(false)
    if (r.ok) onDone(); else setError(r.message || "Connexion impossible.")
  }
  const shot = async (image: string) => {
    setFaceBusy(true); setFaceError("")
    const r = await api("face-login", { image })
    setFaceBusy(false)
    if (r.ok) onDone(); else setFaceError(r.message || "Visage non reconnu.")
  }

  return (
    <div className="pe flex min-h-dvh flex-col">
      <div className="pe-hero px-6 pb-16 pt-12 text-white">
        <div className="relative z-10 mx-auto max-w-md">
          <div className="flex items-center gap-3">
            <div className="rounded-2xl bg-white p-1.5 shadow-lg"><Image src="/images/logo.svg" alt="" width={40} height={40} /></div>
            <div><p className="text-[11px] font-bold uppercase tracking-[.25em] text-[#e6cf7a]">Palmariom Holding</p><p className="text-sm text-white/70">Espace employé</p></div>
          </div>
          <h1 className="mt-10 text-3xl font-bold leading-tight">{device ? `Bonjour ${device.name},` : "Bienvenue,"}<br /><span className="text-[#e6cf7a]">votre travail en un coup d'œil.</span></h1>
          <p className="mt-3 text-sm text-white/70">Présences du mois, planning et demandes de congé.</p>
        </div>
      </div>
      <div className="relative z-10 mx-auto -mt-8 w-full max-w-md flex-1 px-5 pb-10">
        <div className="pe-card pe-rise p-6">
          {device && (
            <>
              <button onClick={() => { setFaceError(""); setFace(true) }} className="flex w-full items-center gap-4 rounded-2xl border border-[#ead9a0] bg-gradient-to-r from-[#fbf6e6] to-white p-4 text-left active:scale-[.99]">
                <span className="pe-gold flex h-12 w-12 items-center justify-center rounded-2xl text-white shadow-md"><ScanFace className="h-6 w-6" /></span>
                <span className="flex-1"><span className="block font-bold">Ouvrir avec Face ID</span><span className="text-sm text-[#4d665d]">Un regard suffit</span></span>
                <ChevronRight className="h-5 w-5 text-[#a67c2e]" />
              </button>
              <div className="my-5 flex items-center gap-3 text-xs font-semibold uppercase tracking-widest text-[#8aa398]"><span className="h-px flex-1 bg-[#dbe7e0]" />ou<span className="h-px flex-1 bg-[#dbe7e0]" /></div>
            </>
          )}
          <form onSubmit={submit} className="space-y-4">
            <label className="block"><span className="mb-1.5 block text-sm font-semibold">Identifiant ou téléphone</span>
              <input className="pe-in" autoComplete="username" autoCapitalize="none" value={login} onChange={(e) => setLogin(e.target.value)} required />
            </label>
            <label className="block"><span className="mb-1.5 block text-sm font-semibold">Mot de passe</span>
              <span className="relative block">
                <input className="pe-in pr-12" type={show ? "text" : "password"} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
                <button type="button" onClick={() => setShow(!show)} aria-label={show ? "Masquer" : "Afficher"} className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-[#6b8279]">{show ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}</button>
              </span>
            </label>
            {error && <p className="rounded-xl bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700" role="alert">{error}</p>}
            <button className="pe-btn flex w-full items-center justify-center gap-2 px-5 py-4 text-base" disabled={busy}>{busy && <Loader2 className="h-5 w-5 animate-spin" />}Se connecter</button>
          </form>
          <p className="mt-5 text-center text-xs text-[#6b8279]">Identifiant oublié ? Demandez-le à votre responsable.</p>
        </div>
      </div>
      {face && <FaceCamera title="Regardez l'écran" hint="Placez votre visage dans le cercle." busy={faceBusy} error={faceError} onShot={shot} onClose={() => setFace(false)} />}
    </div>
  )
}

// --------------------------------------------------------- First password
function PasswordForm({ first, onDone }: { first?: boolean; onDone: () => void }) {
  const [current, setCurrent] = useState(""), [next, setNext] = useState(""), [again, setAgain] = useState("")
  const [busy, setBusy] = useState(false), [error, setError] = useState("")
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setError("")
    if (next !== again) { setError("Les deux mots de passe ne sont pas identiques."); return }
    setBusy(true)
    const r = await api("password", { current, next })
    setBusy(false)
    if (r.ok) onDone(); else setError(r.message || "Erreur.")
  }
  return (
    <form onSubmit={submit} className="space-y-3">
      <input className="pe-in" type="password" placeholder={first ? "Mot de passe reçu" : "Mot de passe actuel"} autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required />
      <input className="pe-in" type="password" placeholder="Nouveau mot de passe" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} required />
      <input className="pe-in" type="password" placeholder="Répétez le nouveau mot de passe" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} required />
      <p className="text-xs text-[#6b8279]">Au moins 8 caractères, avec des lettres et des chiffres.</p>
      {error && <p className="rounded-xl bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700" role="alert">{error}</p>}
      <button className="pe-btn flex w-full items-center justify-center gap-2 px-5 py-3.5" disabled={busy}>{busy && <Loader2 className="h-5 w-5 animate-spin" />}Enregistrer</button>
    </form>
  )
}

// ------------------------------------------------------------------- Ring
function Ring({ value, size = 132, label, sub }: { value: number; size?: number; label: string; sub: string }) {
  const r = (size - 14) / 2, c = 2 * Math.PI * r
  const [shown, setShown] = useState(0)
  useEffect(() => { const t = setTimeout(() => setShown(Math.max(0, Math.min(1, value))), 80); return () => clearTimeout(t) }, [value])
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <defs><linearGradient id="peG" x1="0" x2="1" y1="0" y2="1"><stop offset="0" stopColor="#e6cf7a" /><stop offset="1" stopColor="#7ff0c4" /></linearGradient></defs>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(255,255,255,.16)" strokeWidth="10" />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="url(#peG)" strokeWidth="10" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - shown)} className="pe-ring" />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-white"><span className="text-2xl font-bold">{label}</span><span className="text-[11px] text-white/70">{sub}</span></div>
    </div>
  )
}

// ------------------------------------------------------------------- Home
function HomeTab({ me }: { me: Me }) {
  const now = new Date()
  const thisMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`
  const [month, setMonth] = useState(thisMonth)
  const [data, setData] = useState<any>(null), [pick, setPick] = useState<Day | null>(null), [plan, setPlan] = useState<any>(null)
  useEffect(() => {
    let on = true; setData(null); setPick(null)
    api(`month?m=${month}`).then((r) => { if (on && r.ok) { setData(r); setPick(r.days.find((d: Day) => d.date === r.today) || null) } })
    return () => { on = false }
  }, [month])
  useEffect(() => { api("planning").then((r) => r.ok && setPlan(r)) }, [])
  const [y, m] = month.split("-").map(Number)
  const move = (d: number) => { const t = new Date(y, m - 1 + d, 1); setMonth(`${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}`) }
  const isCurrent = month === thisMonth
  const t = data?.totals
  const todayRow: Day | undefined = data?.days.find((d: Day) => d.date === data.today)
  const counted = t ? t.present + t.absent + t.justified : 0
  const rate = counted ? t.present / counted : 0
  const onTime = t?.present ? Math.round(((t.present - t.late) / t.present) * 100) : null
  const lead = (new Date(y, m - 1, 1).getDay() + 6) % 7
  const hello = now.getHours() < 18 ? "Bonjour" : "Bonsoir"
  const shiftToday = plan?.next?.[0]
  // hours worked, week by week
  const weeks: { label: string; min: number }[] = []
  for (const d of (data?.days || []) as Day[]) {
    const i = Math.floor((Number(d.date.slice(8)) + lead - 1) / 7)
    weeks[i] = weeks[i] || { label: `S${i + 1}`, min: 0 }
    weeks[i].min += d.worked || 0
  }
  const maxWeek = Math.max(1, ...weeks.map((w) => w?.min || 0))
  const todayTone = todayRow?.status === "present" ? "#10b981,#059669" : todayRow?.status === "late" ? "#f59e0b,#d97706"
    : todayRow?.status === "absent" ? "#f43f5e,#e11d48" : ["rest", "leave", "sick"].includes(todayRow?.status || "") ? "#94a3b8,#64748b" : "#c9a227,#a67c2e"
  const tiles = [
    { Icon: Check, v: t?.present ?? "–", l: "Jours présents", s: counted ? `sur ${counted} jours comptés` : "", bar: rate, c: "text-emerald-600 bg-emerald-50", b: "bg-emerald-500" },
    { Icon: AlarmClock, v: t?.late ?? "–", l: "Retards", s: t?.lateMinutes ? `${hours(t.lateMinutes)} au total` : "aucune minute perdue", bar: t?.present ? t.late / t.present : 0, c: "text-amber-600 bg-amber-50", b: "bg-amber-500" },
    { Icon: CalendarX2, v: t ? t.absent + t.justified : "–", l: "Absences", s: t?.justified ? `dont ${t.justified} justifiée${t.justified > 1 ? "s" : ""}` : "non justifiées", bar: counted ? (t.absent + t.justified) / counted : 0, c: "text-rose-600 bg-rose-50", b: "bg-rose-500" },
    { Icon: Palmtree, v: t ? t.leave + t.sick : "–", l: "Jours de congé", s: t?.sick ? `dont ${t.sick} maladie` : "ce mois-ci", bar: 0, c: "text-violet-600 bg-violet-50", b: "bg-violet-500" },
  ]

  const initials = me.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase()
  const figures: [string, string, string][] = [
    [t ? String(t.present) : "–", "jours", `jour${t?.present > 1 ? "s" : ""} travaillé${t?.present > 1 ? "s" : ""}`],
    [t ? `${Math.round(t.workedMinutes / 60)} h` : "–", "pointées", "de présence pointée"],
    [onTime === null ? "–" : `${onTime} %`, "à l'heure", "d'arrivées à l'heure"],
  ]
  const monthSwitch = (
    <div className="inline-flex items-center gap-1 rounded-full bg-white/10 p-1 backdrop-blur">
      <button onClick={() => move(-1)} aria-label="Mois précédent" className="rounded-full p-2 transition hover:bg-white/15"><ChevronLeft className="h-4 w-4" /></button>
      <span className="min-w-[124px] text-center text-sm font-bold">{MONTHS[m - 1]} {y}</span>
      <button onClick={() => move(1)} disabled={isCurrent} aria-label="Mois suivant" className="rounded-full p-2 transition hover:bg-white/15 disabled:opacity-30"><ChevronRight className="h-4 w-4" /></button>
    </div>
  )

  return (
    <div className="pe-wrap">
      <div className="pe-hero pe-head text-white">
        {/* phone */}
        <div className="pe-m relative z-10">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="flex items-center gap-1.5 text-xs text-white/70">{now.getHours() < 18 ? <Sun className="h-3.5 w-3.5 text-[#e6cf7a]" /> : <Moon className="h-3.5 w-3.5 text-[#e6cf7a]" />}{hello}</p>
              <h1 className="truncate text-xl font-bold leading-tight">{me.name}</h1>
              <p className="text-xs text-white/60">{me.department}</p>
            </div>
            <span className="pe-gold flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-sm font-black text-white shadow-lg">{initials}</span>
          </div>
          <div className="pe-glass mt-4">
            <div className="flex justify-center">{monthSwitch}</div>
            <div className="mt-3 flex items-center gap-4">
              <Ring size={92} value={rate} label={counted ? `${Math.round(rate * 100)} %` : "—"} sub="présence" />
              <div className="grid flex-1 grid-cols-3 gap-1 text-center">
                {figures.map(([v, l], i) => <div key={i}><p className="whitespace-nowrap text-lg font-bold leading-tight">{v}</p><p className="text-[10px] font-semibold uppercase tracking-wide text-white/60">{l}</p></div>)}
              </div>
            </div>
          </div>
        </div>
        {/* desktop */}
        <div className="pe-d relative z-10 items-center justify-between gap-8">
          <div className="min-w-0">
            <p className="flex items-center gap-2 text-sm text-white/70">{now.getHours() < 18 ? <Sun className="h-4 w-4 text-[#e6cf7a]" /> : <Moon className="h-4 w-4 text-[#e6cf7a]" />}{hello}</p>
            <h1 className="mt-1 text-4xl font-bold leading-tight">{me.name}</h1>
            <p className="mt-2"><span className="inline-flex rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-white/80">{me.department}</span></p>
            <div className="mt-5">{monthSwitch}</div>
          </div>
          <div className="flex items-center gap-8">
            <Ring value={rate} label={counted ? `${Math.round(rate * 100)} %` : "—"} sub="présence" />
            <div className="grid w-64 gap-2.5 text-sm">
              {figures.map(([v, , l], i) => <div key={i} className="flex items-baseline gap-2 rounded-2xl bg-white/[.08] px-3.5 py-2 backdrop-blur"><b className="whitespace-nowrap text-lg">{v}</b><span className="text-white/65">{l}</span></div>)}
            </div>
          </div>
        </div>
      </div>

      <div className="pe-cols relative z-10">
        <div className="pe-col">
          {isCurrent && (
            <div className="pe-card pe-rise pe-o1 overflow-hidden">
              <div className="flex items-center gap-3 p-4">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-white shadow-lg" style={{ background: `linear-gradient(135deg,${todayTone})` }}><Clock className="h-6 w-6" /></span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[10px] font-black uppercase tracking-[.14em] text-[#8aa398]">Aujourd'hui{data?.today ? ` · ${frDate(data.today, true)}` : ""}</p>
                  <p className="truncate text-base font-bold">{todayRow?.label || "—"}</p>
                  <p className="truncate text-sm text-[#4d665d]">{data?.punches?.length ? `Pointages : ${data.punches.join(" · ")}` : shiftToday ? (shiftToday.rest ? "Jour de repos prévu" : shiftToday.leave ? shiftToday.shift : `Poste prévu : ${shiftToday.slots?.length ? shiftToday.slots.join(" · ") : shiftToday.shift}`) : " "}</p>
                </div>
              </div>
            </div>
          )}

          <div className="pe-stats pe-o3">
            {tiles.map(({ Icon, v, l, s, bar, c, b }, i) => (
              <div key={i} className="pe-card pe-rise pe-stat" style={{ animationDelay: `${i * 60}ms` }}>
                <span className={`flex h-8 w-8 items-center justify-center rounded-xl ${c}`}><Icon className="h-4 w-4" /></span>
                <p className="mt-2 text-2xl font-bold leading-none tabular-nums">{v}</p>
                <p className="mt-1 truncate text-[11px] font-bold text-[#4d665d]">{l.replace("Jours présents", "Présents").replace("Jours de congé", "Congés")}</p>
                <p className="pe-d-block truncate text-[11px] text-[#8aa398]">{s || " "}</p>
                <div className="mt-2 h-1 overflow-hidden rounded-full bg-[#e9f1ec]"><div className={`h-full rounded-full ${b}`} style={{ width: `${Math.round(Math.min(1, bar || 0) * 100)}%`, transition: "width .7s" }} /></div>
              </div>
            ))}
          </div>

          <div className="pe-card pe-rise pe-o5 p-4">
            <div className="flex items-center justify-between">
              <p className="flex items-center gap-2 text-sm font-bold"><Timer className="h-4 w-4 text-[#1f6f54]" />Heures par semaine</p>
              <p className="text-sm font-bold text-[#1f6f54]">{t ? hours(t.workedMinutes) : "–"}</p>
            </div>
            <div className="pe-bars mt-3">
              {(weeks.length ? weeks : Array.from({ length: 5 }, (_, i) => ({ label: `S${i + 1}`, min: 0 }))).map((w, i) => (
                <div key={i} className="pe-barcol">
                  <span className="text-[11px] font-bold tabular-nums text-[#4d665d]">{w?.min ? `${Math.round(w.min / 60)} h` : ""}</span>
                  <div className="pe-bar" style={{ height: `${Math.max(5, ((w?.min || 0) / maxWeek) * 100)}%`, opacity: w?.min ? 1 : .15 }} />
                  <span className="text-[11px] font-bold text-[#8aa398]">{w?.label || `S${i + 1}`}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="pe-col">
          {plan?.next?.length > 0 && (
            <div className="pe-rise pe-o2 min-w-0">
              <p className="mb-2 px-1 text-[11px] font-black uppercase tracking-[.14em] text-[#8aa398]">Mes prochains jours</p>
              <div className="pe-days">
                {plan.next.slice(0, 7).map((d: any, i: number) => (
                  <div key={d.date} className={`pe-day ${i === 0 ? "pe-day-on" : d.rest ? "pe-day-rest" : ""}`}>
                    <p className="text-[10px] font-black uppercase tracking-wider opacity-60">{i === 0 ? "Auj." : d.day.slice(0, 3)}</p>
                    <p className="text-lg font-bold leading-tight">{Number(d.date.slice(8))}</p>
                    <p className="mt-1 whitespace-nowrap text-[10px] font-bold leading-tight">{d.rest ? "Repos" : d.leave ? "Congé" : d.slots?.length ? d.slots[0].replace(/:00/g, " h").replace(" – ", "–").replace(/ h(?=–)/, "h").replace(/ h$/, "h").replace(/(\d) h/g, "$1h") : d.shift}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="pe-card pe-rise pe-o4 p-4">
            <div className="mb-3 flex items-center justify-between">
              <p className="text-sm font-bold">Mon mois</p>
              <div className="flex flex-wrap justify-end text-[10px] font-semibold text-[#4d665d]" style={{ gap: "2px 10px" }}>
                {(["present", "late", "absent", "leave"] as const).map((k) => <span key={k} className="flex items-center gap-1"><span className={`h-2 w-2 rounded-full ${TONE[k].dot}`} />{TONE[k].name}</span>)}
              </div>
            </div>
            <div className="grid grid-cols-7 gap-1.5 text-center">
              {WD.map((d, i) => <span key={i} className="pb-0.5 text-[10px] font-black text-[#8aa398]">{d}</span>)}
              {Array.from({ length: lead }).map((_, i) => <span key={`e${i}`} />)}
              {(data?.days || Array.from({ length: new Date(y, m, 0).getDate() }, (_, i) => ({ date: `${month}-${String(i + 1).padStart(2, "0")}`, status: "none" }))).map((d: Day) => {
                const tone = TONE[d.status] || TONE.none, isToday = d.date === data?.today, on = pick?.date === d.date
                return (
                  <button key={d.date} onClick={() => setPick(d)} disabled={!data} aria-label={`${frDate(d.date, true)} ${d.label || ""}`}
                    className={`pe-tile text-sm font-bold ${on ? "pt-on bg-[#12332a] text-white shadow-lg" : tone.tile} ${isToday && !on ? "pt-today ring-2 ring-[#c9a227]" : ""}`}>
                    {Number(d.date.slice(8))}
                  </button>
                )
              })}
            </div>
            {pick && (
              <div className="pe-rise mt-3 rounded-2xl bg-[#f4f8f5] p-3" key={pick.date}>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-bold capitalize">{frDate(pick.date, true)}</p>
                  <span className={`whitespace-nowrap rounded-full border px-2.5 py-1 text-[11px] font-bold ${(TONE[pick.status] || TONE.none).chip}`}>{pick.label || "Aucune donnée"}</span>
                </div>
                {(pick.in || pick.out) ? (
                  <div className="mt-2 grid grid-cols-3 gap-2 text-center text-sm">
                    <div className="rounded-xl bg-white p-2"><p className="text-[10px] text-[#6b8279]">Entrée</p><p className="font-bold tabular-nums">{pick.in || "—"}</p></div>
                    <div className="rounded-xl bg-white p-2"><p className="text-[10px] text-[#6b8279]">Sortie</p><p className="font-bold tabular-nums">{pick.out || "—"}</p></div>
                    <div className="rounded-xl bg-white p-2"><p className="text-[10px] text-[#6b8279]">Durée</p><p className="font-bold tabular-nums">{pick.worked ? hours(pick.worked) : "—"}</p></div>
                  </div>
                ) : null}
                {pick.late > 0 && <p className="mt-2 text-xs font-semibold text-amber-700">Retard de {pick.late} min</p>}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

// --------------------------------------------------------------- Planning
function PlanningTab() {
  const [data, setData] = useState<any>(null)
  const load = useCallback(() => api("planning").then((r) => r.ok && setData(r)), [])
  useEffect(() => { load() }, [load])
  const [open, setOpen] = useState(false), [req, setReq] = useState({ day: "lun", shift: "Repos", reason: "" })
  const [busy, setBusy] = useState(false), [error, setError] = useState("")
  const send = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError("")
    const r = await api("planning-request", req)
    setBusy(false)
    if (r.ok) { setOpen(false); setReq({ day: "lun", shift: "Repos", reason: "" }); load() } else setError(r.message || "Erreur.")
  }
  const today = data?.next?.[0]
  return (
    <div className="mx-auto max-w-3xl space-y-4 px-4 pb-28 pt-6">
      <h1 className="text-2xl font-bold">Mon planning</h1>
      {!data && <div className="pe-card flex justify-center p-10"><Loader2 className="h-6 w-6 animate-spin text-[#1f6f54]" /></div>}
      {today && (
        <div className="pe-hero pe-rise rounded-[28px] p-6 text-white">
          <div className="relative z-10">
            <p className="text-xs font-bold uppercase tracking-[.2em] text-[#e6cf7a]">Aujourd'hui · {today.day}</p>
            <p className="mt-2 text-3xl font-bold">{today.rest ? "Repos" : today.slots.length ? today.slots.join("  ·  ") : today.shift}</p>
            <p className="mt-1 text-sm text-white/70">{today.rest ? "Profitez de votre journée." : today.leave ? "Vous êtes en congé." : `Poste : ${today.shift}`}</p>
          </div>
        </div>
      )}
      {data && (
        <>
          <div className="pe-card pe-rise p-4">
            <p className="mb-3 font-bold">Les 14 prochains jours</p>
            <div className="space-y-2">
              {data.next.map((d: any, i: number) => (
                <div key={d.date} className={`flex items-center gap-3 rounded-2xl p-3 ${i === 0 ? "bg-[#fbf6e6]" : "bg-white/70"}`}>
                  <div className="w-12 shrink-0 text-center"><p className="text-[11px] font-bold uppercase text-[#8aa398]">{d.day.slice(0, 3)}</p><p className="text-lg font-bold leading-none">{Number(d.date.slice(8))}</p></div>
                  <div className={`h-9 w-1 rounded-full ${d.leave ? "bg-violet-400" : d.rest ? "bg-slate-300" : "bg-[#1f6f54]"}`} />
                  <div className="min-w-0 flex-1"><p className="truncate font-semibold">{d.rest ? "Repos" : d.shift}</p>{d.slots.length > 0 && <p className="text-sm text-[#4d665d]">{d.slots.join(" · ")}</p>}</div>
                </div>
              ))}
            </div>
          </div>
          <div className="pe-card pe-rise p-4">
            <p className="mb-3 font-bold">Ma semaine type</p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {[1, 2, 3, 4, 5, 6, 0].map((i) => { const d = data.week[i]; return (
                <div key={d.key} className={`rounded-2xl border p-3 ${d.rest ? "border-slate-200 bg-slate-50 text-slate-500" : "border-[#dbe7e0] bg-white"}`}>
                  <p className="text-xs font-bold uppercase tracking-wider text-[#8aa398]">{d.name}</p>
                  <p className="mt-1 font-bold">{d.rest ? "Repos" : d.shift}</p>
                  <p className="text-xs text-[#4d665d]">{d.slots.join(" · ") || " "}</p>
                </div>
              ) })}
            </div>
            <p className="mt-3 text-xs text-[#6b8279]">Le planning est défini par votre responsable.</p>
          </div>
          <button onClick={() => { setError(""); setOpen(true) }} className="pe-btn flex w-full items-center justify-center gap-2 px-5 py-4"><Plus className="h-5 w-5" />Demander un changement</button>
          {data.requests?.length > 0 && (
            <div className="pe-card pe-rise p-4">
              <p className="mb-3 font-bold">Mes demandes de changement</p>
              <div className="space-y-2">{data.requests.map((c: any) => (
                <div key={c.id} className="rounded-2xl border border-[#dbe7e0] bg-white p-4">
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-bold">{c.day} : {c.from} → {c.to}</p>
                    <span className={`shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-bold ${STATUS_CHIP[c.status] || STATUS_CHIP["Approuvé"]}`}>{c.status}</span>
                  </div>
                  {c.reason && <p className="mt-1 text-sm text-[#4d665d]">« {c.reason} »</p>}
                  {c.note && <p className="mt-2 rounded-xl bg-[#f4f8f5] p-2.5 text-sm"><b>Réponse :</b> {c.note}</p>}
                </div>
              ))}</div>
            </div>
          )}
          {open && (
            <div className="fixed inset-0 z-[70] flex items-end justify-center bg-[#0c241d]/60 backdrop-blur-sm sm:items-center" role="dialog" aria-modal="true" aria-label="Demander un changement" onClick={(e) => e.target === e.currentTarget && setOpen(false)}>
              <form onSubmit={send} className="pe-sheet max-h-[92dvh] w-full max-w-md space-y-4 overflow-y-auto rounded-t-[32px] bg-white p-6 pb-8 sm:rounded-[32px]">
                <div className="flex items-center justify-between"><h2 className="text-xl font-bold">Changer un jour</h2><button type="button" onClick={() => setOpen(false)} aria-label="Fermer" className="rounded-full bg-[#f4f8f5] p-2"><X className="h-5 w-5" /></button></div>
                <div><span className="mb-1.5 block text-sm font-semibold">Quel jour ?</span>
                  <div className="grid grid-cols-4 gap-2">{[1, 2, 3, 4, 5, 6, 0].map((i) => { const d = data.week[i]; return (
                    <button type="button" key={d.key} onClick={() => setReq({ ...req, day: d.key })} className={`rounded-2xl border p-2.5 text-sm font-semibold ${req.day === d.key ? "border-[#1f6f54] bg-[#e9f1ec]" : "border-[#dbe7e0] text-[#4d665d]"}`}>{d.name.slice(0, 3)}<span className="block text-[10px] font-normal text-[#8aa398]">{d.rest ? "Repos" : d.shift}</span></button>
                  ) })}</div>
                </div>
                <div><span className="mb-1.5 block text-sm font-semibold">Je souhaite</span>
                  <div className="grid grid-cols-3 gap-2">{["Repos", "Matin", "Soir"].map((sft) => (
                    <button type="button" key={sft} onClick={() => setReq({ ...req, shift: sft })} className={`rounded-2xl border p-3 text-sm font-semibold ${req.shift === sft ? "border-[#1f6f54] bg-[#e9f1ec]" : "border-[#dbe7e0] text-[#4d665d]"}`}>{sft}</button>
                  ))}</div>
                </div>
                <label className="block"><span className="mb-1.5 block text-sm font-semibold">Pourquoi ?</span><textarea className="pe-in min-h-20" maxLength={300} value={req.reason} onChange={(e) => setReq({ ...req, reason: e.target.value })} required /></label>
                <p className="text-xs text-[#6b8279]">Rien ne change tant que votre responsable n'a pas validé.</p>
                {error && <p className="rounded-xl bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700" role="alert">{error}</p>}
                <button className="pe-btn flex w-full items-center justify-center gap-2 px-5 py-4" disabled={busy}>{busy && <Loader2 className="h-5 w-5 animate-spin" />}Envoyer la demande</button>
              </form>
            </div>
          )}
        </>
      )}
    </div>
  )
}

// ----------------------------------------------------------------- Leaves
function LeavesTab() {
  const [data, setData] = useState<any>(null), [open, setOpen] = useState(false)
  const [form, setForm] = useState({ type: "Congé annuel", start: "", end: "", reason: "" })
  const [cert, setCert] = useState<{ name: string; data: string } | null>(null)
  const pickCert = (f?: File) => {
    if (!f) return
    if (f.size > 4 * 1024 * 1024) { setError("Certificat trop lourd (4 Mo maximum)."); return }
    const reader = new FileReader()
    reader.onload = () => { setError(""); setCert({ name: f.name, data: String(reader.result) }) }
    reader.readAsDataURL(f)
  }
  const openCert = async (id: number) => {
    const r = await api(`leaves/${id}/certificate`)
    if (!r.ok) return
    const blob = await (await fetch(r.file)).blob()
    window.open(URL.createObjectURL(blob), "_blank")
  }
  const [busy, setBusy] = useState(false), [error, setError] = useState("")
  const load = useCallback(() => api("leaves").then((r) => r.ok && setData(r)), [])
  useEffect(() => { load() }, [load])
  const send = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError("")
    if (form.type === "Congé maladie" && !cert) { setBusy(false); setError("Ajoutez la photo ou le PDF de votre certificat médical."); return }
    const r = await api("leaves", form.type === "Congé maladie" ? { ...form, certificate: cert?.data, certificateName: cert?.name } : form)
    setBusy(false)
    if (r.ok) { setOpen(false); setCert(null); setForm({ type: "Congé annuel", start: "", end: "", reason: "" }); load() } else setError(r.message || "Erreur.")
  }
  const cancel = async (id: number) => { if (!await askConfirm("Annuler cette demande ?")) return; const r = await api(`leaves/${id}/cancel`, {}); if (!r.ok) alert(r.message); load() }
  const b = data?.balance
  const todayIso = new Date().toISOString().slice(0, 10)
  return (
    <div className="mx-auto max-w-3xl space-y-4 px-4 pb-28 pt-6">
      <h1 className="text-2xl font-bold">Mes congés</h1>
      <div className="pe-hero pe-rise rounded-[28px] p-6 text-white">
        <div className="relative z-10 flex items-center gap-5">
          <Ring value={b?.entitlement ? Math.max(0, b.remaining) / b.entitlement : 0} size={116} label={b?.remaining != null ? String(Math.max(0, b.remaining)) : "—"} sub={b?.remaining != null ? "jours restants" : "solde"} />
          <div className="text-sm text-white/80">
            <p className="text-xs font-bold uppercase tracking-[.2em] text-[#e6cf7a]">Congé annuel {b?.year || ""}</p>
            {b?.entitlement != null
              ? <p className="mt-2"><b className="text-white">{b.taken}</b> pris sur {b.entitlement}{b.pending > 0 && <><br /><b className="text-white">{b.pending}</b> en attente de réponse</>}</p>
              : <p className="mt-2">Votre solde n'est pas encore défini. Vous pouvez quand même envoyer une demande.</p>}
          </div>
        </div>
      </div>
      <button onClick={() => { setError(""); setOpen(true) }} className="pe-btn flex w-full items-center justify-center gap-2 px-5 py-4"><Plus className="h-5 w-5" />Demander un congé</button>

      <div className="pe-card pe-rise p-4">
        <p className="mb-3 font-bold">Mes demandes</p>
        {!data ? <div className="flex justify-center p-6"><Loader2 className="h-6 w-6 animate-spin text-[#1f6f54]" /></div>
          : data.items.length === 0 ? <p className="py-6 text-center text-sm text-[#6b8279]">Aucune demande pour l'instant.</p>
            : <div className="space-y-2">{data.items.map((l: any) => (
              <div key={l.id} className="rounded-2xl border border-[#dbe7e0] bg-white p-4">
                <div className="flex items-start justify-between gap-2">
                  <div><p className="font-bold">{l.type}</p><p className="text-sm text-[#4d665d]">{l.start === l.end ? frDate(l.start) : `${frDate(l.start)} → ${frDate(l.end)}`} · {l.days} jour{l.days > 1 ? "s" : ""}</p></div>
                  <span className={`shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-bold ${STATUS_CHIP[l.status]}`}>{l.status}</span>
                </div>
                {l.reason && <p className="mt-2 text-sm text-[#4d665d]">« {l.reason} »</p>}
                {l.note && <p className="mt-2 rounded-xl bg-[#f4f8f5] p-2.5 text-sm"><b>Réponse :</b> {l.note}</p>}
                {l.hasCertificate && <button onClick={() => openCert(l.id)} className="mr-4 mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-[#1f6f54]"><FileUp className="h-4 w-4" />Voir mon certificat</button>}
                {l.status === "En attente" && <button onClick={() => cancel(l.id)} className="mt-3 text-sm font-semibold text-rose-600">Annuler la demande</button>}
              </div>
            ))}</div>}
      </div>

      {open && (
        <div className="fixed inset-0 z-[70] flex items-end justify-center bg-[#0c241d]/60 backdrop-blur-sm sm:items-center" role="dialog" aria-modal="true" aria-label="Demander un congé" onClick={(e) => e.target === e.currentTarget && setOpen(false)}>
          <form onSubmit={send} className="pe-sheet max-h-[92dvh] w-full max-w-md space-y-4 overflow-y-auto rounded-t-[32px] bg-white p-6 pb-8 sm:rounded-[32px]">
            <div className="flex items-center justify-between"><h2 className="text-xl font-bold">Demander un congé</h2><button type="button" onClick={() => setOpen(false)} aria-label="Fermer" className="rounded-full bg-[#f4f8f5] p-2"><X className="h-5 w-5" /></button></div>
            <div className="grid grid-cols-2 gap-2">
              {(data?.types || []).map((t: string) => (
                <button type="button" key={t} onClick={() => setForm({ ...form, type: t })} className={`rounded-2xl border p-3 text-left text-sm font-semibold transition ${form.type === t ? "border-[#1f6f54] bg-[#e9f1ec] text-[#12332a]" : "border-[#dbe7e0] bg-white text-[#4d665d]"}`}>{t}</button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="block"><span className="mb-1.5 block text-sm font-semibold">Du</span><NiceDate className="pe-in" min={form.type === "Congé maladie" ? undefined : todayIso} value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value, end: form.end && form.end >= e.target.value ? form.end : e.target.value })} required /></label>
              <label className="block"><span className="mb-1.5 block text-sm font-semibold">Au</span><NiceDate className="pe-in" min={form.start || todayIso} value={form.end} onChange={(e) => setForm({ ...form, end: e.target.value })} required /></label>
            </div>
            {form.type === "Congé maladie" && (
              <button type="button" onClick={async () => pickCert((await pickFile({ title: "Certificat médical", accept: "image/jpeg,image/png,image/webp,application/pdf", hint: "Photo ou PDF, 4 Mo maximum", maxMb: 4, camera: true })) || undefined)} className="block w-full cursor-pointer rounded-2xl border-2 border-dashed border-[#b9cfc4] bg-[#f4f8f5] p-4 text-center">
                <FileUp className="mx-auto mb-1 h-6 w-6 text-[#1f6f54]" />
                <span className="block text-sm font-bold">{cert ? cert.name : "Ajouter le certificat médical"}</span>
                <span className="text-xs text-[#6b8279]">{cert ? "Touchez pour le remplacer" : "Photo ou PDF, 4 Mo maximum (obligatoire)"}</span>
              </button>
            )}
            <label className="block"><span className="mb-1.5 block text-sm font-semibold">Motif (facultatif)</span><textarea className="pe-in min-h-20" maxLength={500} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} /></label>
            <p className="text-xs text-[#6b8279]">Vos jours de repos ne sont pas décomptés. La demande est envoyée à votre responsable.</p>
            {error && <p className="rounded-xl bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700" role="alert">{error}</p>}
            <button className="pe-btn flex w-full items-center justify-center gap-2 px-5 py-4" disabled={busy}>{busy && <Loader2 className="h-5 w-5 animate-spin" />}Envoyer la demande</button>
          </form>
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------- Profile
function ProfileTab({ me, reload, onLogout }: { me: Me; reload: () => void; onLogout: (forget: boolean) => void }) {
  const [photo, setPhoto] = useState<string | null>(null)
  const [pw, setPw] = useState(false), [saved, setSaved] = useState("")
  const [step, setStep] = useState<"" | "password" | "camera">(""), [facePw, setFacePw] = useState("")
  const [busy, setBusy] = useState(false), [error, setError] = useState("")
  useEffect(() => { api("photo").then((r) => r.ok && setPhoto(r.photo)) }, [])
  const enroll = async (image: string) => {
    setBusy(true); setError("")
    const r = await api("face", { image, password: facePw })
    setBusy(false)
    if (r.ok) { setStep(""); setFacePw(""); setSaved("Face ID est activé sur ce téléphone."); reload() }
    else { setError(r.message || "Erreur."); if (r.status === 401) setStep("password") }
  }
  const removeFace = async () => { if (!await askConfirm("Désactiver Face ID ?")) return; await api("face/remove", {}); setSaved("Face ID est désactivé."); reload() }
  const initials = me.name.split(" ").map((p) => p[0]).slice(0, 2).join("")
  return (
    <div className="mx-auto max-w-3xl space-y-4 px-4 pb-28 pt-6">
      <div className="pe-card pe-rise flex items-center gap-4 p-5">
        {photo ? <img src={photo} alt="" className="h-16 w-16 rounded-2xl object-cover" /> : <span className="pe-gold flex h-16 w-16 items-center justify-center rounded-2xl text-xl font-bold text-white">{initials}</span>}
        <div className="min-w-0"><p className="truncate text-lg font-bold">{me.name}</p><p className="text-sm text-[#4d665d]">{me.department}</p><p className="text-xs text-[#8aa398]">Identifiant : {me.login}</p></div>
      </div>
      {saved && <p className="rounded-2xl bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-700" role="status">{saved}</p>}

      <div className="pe-card pe-rise p-5">
        <div className="flex items-center gap-4">
          <span className={`flex h-12 w-12 items-center justify-center rounded-2xl text-white ${me.hasFace ? "bg-emerald-500" : "pe-gold"}`}><ScanFace className="h-6 w-6" /></span>
          <div className="flex-1"><p className="font-bold">Face ID</p><p className="text-sm text-[#4d665d]">{me.hasFace ? "Activé. Ouvrez votre espace d'un regard sur ce téléphone." : "Ouvrez votre espace sans taper de mot de passe."}</p></div>
        </div>
        {step === "password" ? (
          <form onSubmit={(e) => { e.preventDefault(); setError(""); setStep("camera") }} className="mt-4 space-y-3">
            <input className="pe-in" type="password" placeholder="Confirmez votre mot de passe" autoComplete="current-password" value={facePw} onChange={(e) => setFacePw(e.target.value)} required autoFocus />
            {error && <p className="rounded-xl bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700" role="alert">{error}</p>}
            <div className="flex gap-2"><button type="button" onClick={() => { setStep(""); setError("") }} className="flex-1 rounded-2xl border border-[#dbe7e0] py-3 font-semibold">Annuler</button><button className="pe-btn flex-1 py-3">Continuer</button></div>
          </form>
        ) : (
          <div className="mt-4 flex gap-2">
            <button onClick={() => { setSaved(""); setError(""); setStep("password") }} className="pe-btn flex-1 py-3">{me.hasFace ? "Refaire le scan" : "Activer Face ID"}</button>
            {me.hasFace && <button onClick={removeFace} className="rounded-2xl border border-rose-200 px-4 py-3 font-semibold text-rose-600">Désactiver</button>}
          </div>
        )}
        <p className="mt-3 flex items-start gap-2 text-xs text-[#6b8279]"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#1f6f54]" />Votre photo n'est pas conservée : seule une signature numérique de votre visage est enregistrée. Face ID fonctionne uniquement sur un téléphone où vous vous êtes déjà connecté avec votre mot de passe.</p>
      </div>

      <div className="pe-card pe-rise p-5">
        <button onClick={() => setPw(!pw)} className="flex w-full items-center gap-4 text-left">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#e9f1ec] text-[#1f6f54]"><KeyRound className="h-6 w-6" /></span>
          <span className="flex-1"><span className="block font-bold">Mot de passe</span><span className="text-sm text-[#4d665d]">Changer mon mot de passe</span></span>
          <ChevronRight className={`h-5 w-5 text-[#8aa398] transition ${pw ? "rotate-90" : ""}`} />
        </button>
        {pw && <div className="mt-4"><PasswordForm onDone={() => { setPw(false); setSaved("Mot de passe modifié."); reload() }} /></div>}
      </div>

      <button onClick={() => onLogout(false)} className="flex w-full items-center justify-center gap-2 rounded-2xl border border-[#dbe7e0] bg-white py-4 font-bold text-[#12332a]"><LogOut className="h-5 w-5" />Se déconnecter</button>
      <button onClick={async () => await askConfirm("Ce téléphone ne proposera plus Face ID. Continuer ?") && onLogout(true)} className="w-full py-2 text-sm font-semibold text-[#6b8279]">Se déconnecter et oublier ce téléphone</button>
      {step === "camera" && <FaceCamera title="Enregistrez votre visage" hint="Placez votre visage dans le cercle, sans lunettes de soleil ni masque." busy={busy} error={error} onShot={enroll} onClose={() => setStep("")} />}
    </div>
  )
}

// -------------------------------------------------------------------- App
const TABS = [
  { id: "home", label: "Accueil", Icon: Home },
  { id: "planning", label: "Planning", Icon: CalendarDays },
  { id: "leaves", label: "Congés", Icon: Palmtree },
  { id: "profile", label: "Profil", Icon: UserRound },
] as const

export default function EspacePage() {
  const [state, setState] = useState<{ loaded: boolean; user: Me | null; device: { name: string } | null }>({ loaded: false, user: null, device: null })
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("home")
  const load = useCallback(async () => { const r = await api("me"); setState({ loaded: true, user: r.user || null, device: r.device || null }) }, [])
  useEffect(() => {
    load()
    const h = window.location.hash.replace("#", "")
    if (TABS.some((t) => t.id === h)) setTab(h as any)
  }, [load])
  const go = (id: (typeof TABS)[number]["id"]) => { setTab(id); history.replaceState(null, "", `#${id}`); window.scrollTo({ top: 0 }) }
  const logout = async (forgetDevice: boolean) => { await api("logout", { forgetDevice }); await load(); setTab("home") }
  const body = useMemo(() => {
    const me = state.user
    if (!me) return null
    if (tab === "planning") return <PlanningTab />
    if (tab === "leaves") return <LeavesTab />
    if (tab === "profile") return <ProfileTab me={me} reload={load} onLogout={logout} />
    return <HomeTab me={me} />
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, state.user])

  return (
    <>
      <style>{CSS}</style>
      {!state.loaded ? (
        <div className="pe flex min-h-dvh items-center justify-center"><Loader2 className="h-8 w-8 animate-spin text-[#1f6f54]" /></div>
      ) : !state.user ? (
        <Login device={state.device} onDone={load} />
      ) : state.user.mustChange ? (
        <div className="pe flex min-h-dvh items-center justify-center p-5">
          <div className="pe-card pe-rise w-full max-w-md p-6">
            <span className="pe-gold mb-4 flex h-12 w-12 items-center justify-center rounded-2xl text-white"><Sparkles className="h-6 w-6" /></span>
            <h1 className="text-xl font-bold">Bienvenue {state.user.name.split(" ")[0]}</h1>
            <p className="mb-5 mt-1 text-sm text-[#4d665d]">Pour protéger votre espace, choisissez votre mot de passe personnel.</p>
            <PasswordForm first onDone={load} />
            <button onClick={() => logout(true)} className="mt-4 w-full text-sm font-semibold text-[#6b8279]">Se déconnecter</button>
          </div>
        </div>
      ) : (
        <div className="pe">
          <main key={tab}>{body}</main>
          <nav aria-label="Navigation" className="fixed inset-x-0 bottom-0 z-50 px-3 pb-[max(12px,env(safe-area-inset-bottom))]">
            <div className="pe-nav mx-auto grid max-w-md grid-cols-4 rounded-[26px] border border-white bg-white/90 p-1.5 shadow-[0_16px_40px_-12px_rgba(18,51,42,.45)] backdrop-blur-xl">
              {TABS.map(({ id, label, Icon }) => (
                <button key={id} onClick={() => go(id)} aria-current={tab === id ? "page" : undefined}
                  className={`pe-tab flex flex-col items-center gap-0.5 rounded-[20px] py-2.5 text-[11px] font-bold transition ${tab === id ? "on bg-[#12332a] text-white" : "text-[#6b8279]"}`}>
                  <Icon className="h-5 w-5" />{label}
                </button>
              ))}
            </div>
          </nav>
        </div>
      )}
    </>
  )
}
