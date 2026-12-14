"use client"
/**
 * A manager account sees only the teams the admin gave it. Until it has one, every list is empty:
 * this notice says why, on every admin page.
 */
import { useEffect, useState } from "react"
import { usePathname } from "next/navigation"

export function NoTeamNotice() {
  const path = usePathname() || ""
  const [show, setShow] = useState(false)
  useEffect(() => {
    if (path.startsWith("/espace") || path.startsWith("/login")) { setShow(false); return }
    let alive = true
    fetch("/api/admin/espace/session", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (alive) setShow(!!d?.admin && d.admin.role === "manager" && Array.isArray(d.admin.departments) && d.admin.departments.length === 0) })
      .catch(() => { })
    return () => { alive = false }
  }, [path])
  if (!show) return null
  return (
    <div role="status" style={{
      position: "fixed", left: 12, right: 12, bottom: 12, zIndex: 60, margin: "0 auto", maxWidth: 620,
      background: "#04261a", color: "#eaf6ef", border: "1px solid #e9c877", borderRadius: 16,
      padding: "12px 16px", fontSize: 14, lineHeight: 1.45, boxShadow: "0 12px 30px rgba(4,38,26,.35)",
    }}>
      <b style={{ color: "#e9c877" }}>Aucune équipe ne vous est encore confiée.</b>{" "}
      Vous ne voyez donc aucun employé. L&apos;administrateur peut vous donner vos équipes dans « Congés &amp; Accès », onglet « Comptes &amp; équipes ».
    </div>
  )
}
