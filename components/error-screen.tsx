"use client"

import { useEffect, useState } from "react"
import { isChunkError, reloadOnce } from "@/lib/chunk-reload"

/** Écran d'erreur en français (remplace « Application error: a client-side exception… »). */
export function ErrorScreen({ error, reset }: { error: Error & { digest?: string }; reset?: () => void }) {
  const [reloading, setReloading] = useState(false)
  useEffect(() => {
    console.error(error)
    if (isChunkError(error) && reloadOnce()) setReloading(true)
  }, [error])
  return (
    <div style={{ minHeight: "100dvh", display: "flex", alignItems: "center", justifyContent: "center", padding: 24, background: "#f4f8f5", fontFamily: "system-ui, -apple-system, sans-serif" }}>
      <div style={{ maxWidth: 380, width: "100%", background: "#fff", borderRadius: 24, padding: 28, boxShadow: "0 18px 50px -20px rgba(18,51,42,.35)", textAlign: "center" }}>
        <img src="/images/logo.svg" alt="" width={64} height={64} style={{ margin: "0 auto 14px", display: "block" }} />
        <h1 style={{ fontSize: 20, fontWeight: 700, color: "#12332a", margin: 0 }}>
          {reloading ? "Mise à jour de l'application…" : "Un problème est survenu"}
        </h1>
        <p style={{ color: "#4d665d", fontSize: 15, margin: "8px 0 20px" }}>
          {reloading ? "Une nouvelle version vient d'être installée. La page se recharge." : "Cette page n'a pas pu s'afficher. Rechargez-la ; si le problème revient, prévenez l'administrateur."}
        </p>
        {!reloading && (
          <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
            <button onClick={() => window.location.reload()} style={{ background: "#1f6f54", color: "#fff", border: 0, borderRadius: 14, padding: "12px 20px", fontWeight: 600, fontSize: 15 }}>Recharger</button>
            <button onClick={() => { window.location.href = "/" }} style={{ background: "transparent", color: "#1f6f54", border: "1px solid #b9cfc4", borderRadius: 14, padding: "12px 20px", fontWeight: 600, fontSize: 15 }}>Accueil</button>
          </div>
        )}
        {error?.digest && <p style={{ color: "#8fa39a", fontSize: 11, marginTop: 16 }}>Code : {error.digest}</p>}
      </div>
    </div>
  )
}
