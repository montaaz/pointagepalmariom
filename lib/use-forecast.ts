"use client"

/**
 * Live pay forecast for the admin pages (Rapport, Prévision de paie, Paie, Fiche de paie).
 * One fetch gives everything; then a very small "version" request every few seconds tells whether
 * anything changed (pointage, planning, leave, corrections, rules, salaries). When it did, the data is
 * fetched again in the background: no page reload, no flicker. A change made in another tab of the
 * same browser is announced at once through a BroadcastChannel.
 */
import { useCallback, useEffect, useRef, useState } from "react"

const CHANNEL = "bey-paie"
export function announceForecastChange() {
  try { const c = new BroadcastChannel(CHANNEL); c.postMessage(Date.now()); c.close() } catch { /* old browser: the polling covers it */ }
}

export function useForecast(month: string, enabled = true, every = 4000) {
  const [data, setData] = useState<any>(null), [denied, setDenied] = useState(false), [error, setError] = useState("")
  const version = useRef(""), busy = useRef(false), wanted = useRef(month)
  wanted.current = month

  const load = useCallback(async () => {
    if (busy.current) return
    busy.current = true
    try {
      const r = await fetch(`/api/admin/espace/forecast?m=${month}`, { cache: "no-store" })
      if (r.status === 401) { setDenied(true); return }
      const d = await r.json().catch(() => null)
      if (wanted.current !== month) return
      if (d?.ok) { version.current = d.version || ""; setData(d); setDenied(false); setError("") }
      else setError(d?.message || "Les données n'ont pas pu être chargées.")
    } catch { setError("Connexion interrompue. Nouvel essai automatique…") } finally { busy.current = false }
  }, [month])

  useEffect(() => {
    if (!enabled) return
    setData(null); version.current = ""; load()
    const check = async () => {
      if (document.hidden || busy.current) return
      try {
        const d = await fetch(`/api/admin/espace/forecast/version?m=${month}`, { cache: "no-store" }).then((r) => r.json())
        if (d?.ok && d.version !== version.current) load()
      } catch { /* next tick */ }
    }
    const timer = setInterval(check, every)
    const wake = () => { if (!document.hidden) check() }
    window.addEventListener("focus", wake); document.addEventListener("visibilitychange", wake)
    let channel: BroadcastChannel | null = null
    try { channel = new BroadcastChannel(CHANNEL); channel.onmessage = () => load() } catch { /* ignore */ }
    return () => { clearInterval(timer); window.removeEventListener("focus", wake); document.removeEventListener("visibilitychange", wake); channel?.close() }
  }, [month, enabled, every, load])

  /** Call after a save: reloads here and tells the other open tabs. */
  const refresh = useCallback(async () => { await load(); announceForecastChange() }, [load])
  return { data, denied, error, refresh, byId: (id: any) => data?.rows?.find((r: any) => String(r.id) === String(id) && !r.masked) }
}
