"use client"

import { useEffect } from "react"
import { isChunkError, reloadOnce } from "@/lib/chunk-reload"

/** Surveille les fichiers de page qui ne se chargent pas (version périmée) et recharge une fois. */
export function ChunkGuard() {
  useEffect(() => {
    const onError = (ev: ErrorEvent | Event) => {
      const t = (ev as Event).target as HTMLElement | null
      const src = t && ((t as HTMLScriptElement).src || (t as HTMLLinkElement).href)
      if ((src && /\/_next\/static\//.test(src)) || isChunkError((ev as ErrorEvent).error || (ev as ErrorEvent).message)) reloadOnce()
    }
    const onRejection = (ev: PromiseRejectionEvent) => { if (isChunkError(ev.reason)) reloadOnce() }
    window.addEventListener("error", onError, true)
    window.addEventListener("unhandledrejection", onRejection)
    return () => {
      window.removeEventListener("error", onError, true)
      window.removeEventListener("unhandledrejection", onRejection)
    }
  }, [])
  return null
}
