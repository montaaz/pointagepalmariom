"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { Lock, Package } from "lucide-react"
import { Sidebar } from "@/components/sidebar"
import { useModules } from "@/hooks/use-modules"
import { getCurrentUser } from "@/lib/mock-data"
import { moduleForPath, formatPrice, PRICE_UNIT, VENDOR } from "@/lib/modules"

/** Blocks the pages of a paid module until that module is installed. */
export function ModuleGuard({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const { ready, isPathActive } = useModules()
  const def = moduleForPath(pathname)

  if (pathname === "/login" || !def || def.tier === "base") return <>{children}</>

  if (!ready) {
    return (
      <div className="flex h-screen w-full items-center justify-center bg-[#f4f8f5]">
        <div className="h-10 w-10 animate-spin rounded-full border-4 border-[#b9cfc4] border-t-[#1f6f54]" />
      </div>
    )
  }

  if (isPathActive(pathname)) return <>{children}</>

  const isAdmin = getCurrentUser()?.role === "admin"

  return (
    <div className="flex h-screen overflow-hidden flex-col bg-[#f4f8f5] lg:flex-row">
      <Sidebar />
      <main className="flex-1 overflow-y-auto pt-24 lg:pt-0 h-full flex items-center justify-center p-4 sm:p-8">
        <div className="w-full max-w-lg rounded-3xl border border-[#b9cfc4] bg-white p-6 sm:p-10 text-center shadow-xl">
          <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-[#1f6f54] to-[#a67c2e] text-white shadow-lg">
            <Lock className="h-8 w-8" />
          </div>
          <p className="text-[10px] font-black uppercase tracking-[0.25em] text-[#a67c2e]">Module non installé</p>
          <h1 className="mt-2 font-[family-name:var(--font-heading)] text-2xl sm:text-3xl font-bold text-[#12332a]">{def.name}</h1>
          <p className="mt-3 text-sm sm:text-base text-[#4d665d]">{def.description}</p>
          <p className="mt-5 inline-block rounded-full bg-[#f4f8f5] px-4 py-2 text-sm font-bold text-[#1f6f54] border border-[#b9cfc4]/50">
            {formatPrice(def.priceHT)} <span className="font-medium text-[#4d665d]">{PRICE_UNIT}</span>
          </p>
          <p className="mt-5 text-sm text-[#4d665d]">
            {isAdmin
              ? `Demandez le fichier module à ${VENDOR}, puis installez-le depuis la page Modules.`
              : "Contactez votre administrateur pour activer ce module."}
          </p>
          {isAdmin && (
            <Link
              href="/modules"
              className="mt-6 inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#1f6f54] to-[#a67c2e] px-6 py-3 text-sm font-bold text-white shadow-lg hover:opacity-90 transition-opacity"
            >
              <Package className="h-5 w-5" /> Ouvrir la page Modules
            </Link>
          )}
        </div>
      </main>
    </div>
  )
}
