"use client"

/**
 * Notifications push sur cet appareil (comme Facebook).
 *  - usePush(kind)   : état + activer / désactiver / tester.
 *  - <PushCard />    : réglage complet (page Notifications, Profil de l'Espace employé).
 *  - <PushPrompt />  : petite invitation flottante, une fois, tant que rien n'est choisi.
 * kind = "staff" (admin, manager) ou "employee" (Espace employé).
 */
import { useCallback, useEffect, useState } from "react"
import { Bell, BellOff, BellRing, Check, Loader2, Share, Smartphone, X } from "lucide-react"

export type PushKind = "staff" | "employee"
type State = "loading" | "insecure" | "ios-install" | "unsupported" | "denied" | "off" | "on"

const LATER_KEY = "palmarium_push_later"

const b64ToBytes = (b64: string) => {
  const s = (b64 + "=".repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/")
  const raw = atob(s)
  const out = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}
const isIOS = () => typeof navigator !== "undefined" &&
  (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1))
const isStandalone = () => typeof window !== "undefined" &&
  (window.matchMedia?.("(display-mode: standalone)").matches || (navigator as any).standalone === true)

async function api(path: string, body?: any) {
  const res = await fetch(`/api/push/${path}`, body === undefined ? { cache: "no-store" } : {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), cache: "no-store",
  })
  const data = await res.json().catch(() => ({ ok: false, message: "Erreur réseau." }))
  if (!res.ok || data.ok === false) throw new Error(data.message || "Erreur.")
  return data
}
/** Message clair à la place des erreurs techniques du navigateur. */
function explain(e: any) {
  const msg = String(e?.message || e || "")
  if (/push service|Registration failed|AbortError|not available/i.test(msg) || e?.name === "AbortError") {
    if ((navigator as any).brave) return "Brave bloque les notifications. Ouvrez brave://settings/privacy, activez « Utiliser les services Google pour la messagerie push », redémarrez Brave puis réessayez."
    return "Le service de notifications du navigateur ne répond pas. Réessayez dans un instant, ou utilisez Chrome, Edge, Firefox ou Safari."
  }
  return msg || "Activation impossible."
}

async function registration() {
  const existing = await navigator.serviceWorker.getRegistration("/")
  const reg = existing || await navigator.serviceWorker.register("/sw.js", { scope: "/" })
  await navigator.serviceWorker.ready
  return reg
}

export function usePush(kind: PushKind) {
  const [state, setState] = useState<State>("loading")
  const [machine, setMachineState] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [tested, setTested] = useState(false)

  const refresh = useCallback(async () => {
    try {
      if (!window.isSecureContext) return setState("insecure")
      if (isIOS() && !isStandalone()) return setState("ios-install")
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return setState("unsupported")
      if (Notification.permission === "denied") return setState("denied")
      const reg = await navigator.serviceWorker.getRegistration("/")
      const sub = await reg?.pushManager.getSubscription()
      if (!sub || Notification.permission !== "granted") return setState("off")
      const st = await api("status", { kind, endpoint: sub.endpoint }).catch(() => ({ subscribed: false }))
      setMachineState(!!st.machine)
      setState(st.subscribed ? "on" : "off")
    } catch {
      setState("off")
    }
  }, [kind])

  useEffect(() => { refresh() }, [refresh])

  const enable = useCallback(async (withMachine = machine) => {
    setBusy(true); setError("")
    try {
      // Demandé tout de suite, dans le geste de l'utilisateur (obligatoire sur iPhone / Safari).
      const perm = await Notification.requestPermission()
      if (perm !== "granted") { setState(perm === "denied" ? "denied" : "off"); return false }
      const reg = await registration()
      const { publicKey } = await api("key")
      let sub = await reg.pushManager.getSubscription()
      const key = b64ToBytes(publicKey)
      if (sub && sub.options?.applicationServerKey) {
        const cur = new Uint8Array(sub.options.applicationServerKey as ArrayBuffer)
        if (cur.length !== key.length || cur.some((v, i) => v !== key[i])) { await sub.unsubscribe(); sub = null }
      }
      sub = sub || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key })
      await api("subscribe", { kind, subscription: sub.toJSON(), machine: withMachine })
      setMachineState(withMachine)
      setState("on")
      localStorage.removeItem(LATER_KEY)
      return true
    } catch (e: any) {
      setError(explain(e))
      return false
    } finally {
      setBusy(false)
    }
  }, [kind, machine])

  const disable = useCallback(async () => {
    setBusy(true); setError("")
    try {
      const reg = await navigator.serviceWorker.getRegistration("/")
      const sub = await reg?.pushManager.getSubscription()
      if (sub) {
        await api("unsubscribe", { kind, endpoint: sub.endpoint }).catch(() => { })
        await sub.unsubscribe().catch(() => { })
      }
      setState("off")
    } catch (e: any) {
      setError(e?.message || "Erreur.")
    } finally {
      setBusy(false)
    }
  }, [kind])

  const test = useCallback(async () => {
    setBusy(true); setError(""); setTested(false)
    try {
      const reg = await navigator.serviceWorker.getRegistration("/")
      const sub = await reg?.pushManager.getSubscription()
      if (!sub) throw new Error("Cet appareil n'est plus abonné : réactivez les notifications.")
      await api("test", { kind, endpoint: sub.endpoint })
      setTested(true)
      setTimeout(() => setTested(false), 4000)
    } catch (e: any) {
      setError(e?.message || "Erreur.")
    } finally {
      setBusy(false)
    }
  }, [kind])

  const setMachine = useCallback(async (v: boolean) => {
    setMachineState(v)
    if (state === "on") await enable(v)
  }, [state, enable])

  return { state, machine, busy, error, tested, enable, disable, test, setMachine, refresh }
}

// ------------------------------------------------------------------ aide selon l'appareil
function Help({ state }: { state: State }) {
  if (state === "insecure") return (
    <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
      Les notifications ne marchent qu'avec l'adresse sécurisée <b>https://</b> de l'application. Ouvrez-la par son nom de domaine, pas par l'adresse IP.
    </p>
  )
  if (state === "ios-install") return (
    <div className="text-sm text-[#12332a] bg-[#f4f8f5] border border-[#b9cfc4] rounded-xl px-3 py-2.5 space-y-1.5">
      <p className="font-semibold flex items-center gap-1.5"><Smartphone className="h-4 w-4" /> Sur iPhone, installez d'abord l'application :</p>
      <ol className="list-decimal pl-5 space-y-0.5">
        <li>Touchez <Share className="inline h-3.5 w-3.5 -mt-0.5" /> <b>Partager</b> en bas de Safari</li>
        <li>Choisissez <b>« Sur l'écran d'accueil »</b></li>
        <li>Ouvrez l'application depuis la nouvelle icône, puis revenez ici pour activer</li>
      </ol>
    </div>
  )
  if (state === "denied") return (
    <p className="text-sm text-red-800 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
      Les notifications sont bloquées pour ce site. Touchez le cadenas 🔒 à côté de l'adresse → <b>Autorisations</b> → <b>Notifications : Autoriser</b>, puis rechargez la page.
    </p>
  )
  if (state === "unsupported") return (
    <p className="text-sm text-[#4d665d] bg-[#f4f8f5] border border-[#b9cfc4] rounded-xl px-3 py-2">
      Ce navigateur ne reçoit pas les notifications. Utilisez Chrome, Edge, Firefox ou Safari à jour.
    </p>
  )
  return null
}

// ------------------------------------------------------------------ carte de réglage
export function PushCard({ kind, className = "" }: { kind: PushKind; className?: string }) {
  const p = usePush(kind)
  const on = p.state === "on"
  const text = kind === "staff"
    ? "Recevez sur cet appareil les demandes de congé, retards, absences et actions de l'équipe, même quand l'application est fermée."
    : "Soyez prévenu sur ce téléphone quand votre congé ou votre changement de planning est accepté ou refusé."
  return (
    <div className={`rounded-2xl border border-[#b9cfc4]/60 bg-white p-4 sm:p-5 shadow-sm ${className}`}>
      <div className="flex items-start gap-3">
        <div className={`h-11 w-11 shrink-0 rounded-2xl grid place-items-center ${on ? "bg-[#1f6f54] text-white" : "bg-[#f4f8f5] text-[#1f6f54]"}`}>
          {on ? <BellRing className="h-5 w-5" /> : <Bell className="h-5 w-5" />}
        </div>
        <div className="flex-1 min-w-0 space-y-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-bold text-[#12332a]">Notifications sur cet appareil</h3>
              {on && <span className="text-[11px] font-bold uppercase tracking-wide text-[#1f6f54] bg-[#1f6f54]/10 rounded-full px-2 py-0.5">Activées</span>}
            </div>
            <p className="text-sm text-[#4d665d] mt-0.5">{text}</p>
          </div>
          <Help state={p.state} />
          {kind === "staff" && (p.state === "on" || p.state === "off") && (
            <label className="flex items-center gap-2 text-sm text-[#12332a] cursor-pointer select-none">
              <input type="checkbox" className="h-4 w-4 accent-[#1f6f54]" checked={p.machine} disabled={p.busy}
                onChange={(e) => p.setMachine(e.target.checked)} />
              Recevoir chaque pointage des machines (entrées et sorties)
            </label>
          )}
          <div className="flex flex-wrap gap-2">
            {p.state === "loading" && <span className="text-sm text-[#8fa39a] flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> Vérification…</span>}
            {p.state === "off" && (
              <button onClick={() => p.enable()} disabled={p.busy}
                className="inline-flex items-center gap-2 rounded-xl bg-[#1f6f54] px-4 py-2 text-sm font-semibold text-white hover:bg-[#175542] disabled:opacity-60 whitespace-nowrap">
                {p.busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Bell className="h-4 w-4" />} Activer les notifications
              </button>
            )}
            {on && (<>
              <button onClick={p.test} disabled={p.busy}
                className="inline-flex items-center gap-2 rounded-xl border border-[#1f6f54]/30 px-4 py-2 text-sm font-semibold text-[#1f6f54] hover:bg-[#f4f8f5] disabled:opacity-60 whitespace-nowrap">
                {p.busy ? <Loader2 className="h-4 w-4 animate-spin" /> : p.tested ? <Check className="h-4 w-4" /> : <BellRing className="h-4 w-4" />}
                {p.tested ? "Envoyée !" : "Envoyer un essai"}
              </button>
              <button onClick={p.disable} disabled={p.busy}
                className="inline-flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium text-[#4d665d] hover:bg-[#f4f8f5] disabled:opacity-60 whitespace-nowrap">
                <BellOff className="h-4 w-4" /> Désactiver
              </button>
            </>)}
          </div>
          {p.error && <p className="text-sm text-red-700">{p.error}</p>}
        </div>
      </div>
    </div>
  )
}

// ------------------------------------------------------------------ invitation flottante
export function PushPrompt({ kind, raised = false }: { kind: PushKind; raised?: boolean }) {
  const p = usePush(kind)
  const [hidden, setHidden] = useState(true)
  const [done, setDone] = useState(false)

  useEffect(() => {
    const later = Number(localStorage.getItem(LATER_KEY) || 0)
    const permissionOpen = typeof Notification !== "undefined" && Notification.permission === "default"
    // Seulement si rien n'a encore été choisi, et pas plus d'une fois par semaine.
    setHidden(!(p.state === "off" && permissionOpen && Date.now() - later > 7 * 86400000))
  }, [p.state])

  if (hidden && !done) return null
  const later = () => { localStorage.setItem(LATER_KEY, String(Date.now())); setHidden(true) }
  const yes = async () => {
    if (await p.enable()) { setDone(true); setTimeout(() => { setDone(false); setHidden(true) }, 2200) }
    else if (Notification.permission === "denied") later()
  }
  return (
    <div role="dialog" aria-label="Activer les notifications"
      className={`fixed z-[60] left-3 right-3 ${raised ? "bottom-[calc(96px+env(safe-area-inset-bottom))]" : "bottom-3"} sm:left-auto sm:right-5 sm:bottom-5 sm:w-[380px] rounded-2xl bg-white shadow-[0_18px_50px_-12px_rgba(18,51,42,0.45)] border border-[#b9cfc4]/70 p-4 animate-in slide-in-from-bottom-4 fade-in duration-300`}>
      {done ? (
        <div className="flex items-center gap-3 text-[#1f6f54] font-semibold"><span className="h-9 w-9 rounded-full bg-[#1f6f54] text-white grid place-items-center"><Check className="h-5 w-5" /></span> Notifications activées</div>
      ) : (
        <div className="flex gap-3">
          <div className="h-10 w-10 shrink-0 rounded-2xl bg-[#1f6f54] text-white grid place-items-center"><BellRing className="h-5 w-5" /></div>
          <div className="flex-1 min-w-0">
            <div className="flex items-start justify-between gap-2">
              <p className="font-bold text-[#12332a] leading-tight">Activer les notifications ?</p>
              <button onClick={later} aria-label="Fermer" className="-mt-1 -mr-1 p-1 rounded-lg text-[#8fa39a] hover:bg-[#f4f8f5]"><X className="h-4 w-4" /></button>
            </div>
            <p className="text-sm text-[#4d665d] mt-1">
              {kind === "staff" ? "Soyez prévenu tout de suite des demandes et des retards, même application fermée." : "Soyez prévenu dès que votre congé ou votre planning est validé."}
            </p>
            <div className="flex gap-2 mt-3">
              <button onClick={yes} disabled={p.busy}
                className="inline-flex items-center gap-2 rounded-xl bg-[#1f6f54] px-4 py-2 text-sm font-semibold text-white hover:bg-[#175542] disabled:opacity-60">
                {p.busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Bell className="h-4 w-4" />} Activer
              </button>
              <button onClick={later} className="rounded-xl px-3 py-2 text-sm font-medium text-[#4d665d] hover:bg-[#f4f8f5]">Plus tard</button>
            </div>
            {p.error && <p className="text-sm text-red-700 mt-2">{p.error}</p>}
          </div>
        </div>
      )}
    </div>
  )
}

/** Invitation pour l'admin / le manager connecté, hors connexion et Espace employé. */
export function StaffPushPrompt() {
  const [ok, setOk] = useState(false)
  useEffect(() => {
    const check = () => {
      const path = window.location.pathname
      let role = ""
      try { role = JSON.parse(localStorage.getItem("palmariom_user") || "{}")?.role || "" } catch { }
      setOk((role === "admin" || role === "manager") && path !== "/login" && !path.startsWith("/espace"))
    }
    check()
    const t = setInterval(check, 3000)
    return () => clearInterval(t)
  }, [])
  return ok ? <PushPrompt kind="staff" /> : null
}
