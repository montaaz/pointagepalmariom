"use client"

import { gql, useQuery } from "@apollo/client"
import { useCallback, useMemo } from "react"
import { moduleForPath } from "@/lib/modules"

export const GET_MODULES = gql`
  query GetModules {
    getModules {
      key name description tier priceHT routes features requires
      active licensed missingRequirements licenseId expiresAt
    }
  }
`

export interface AppModule {
  key: string; name: string; description: string; tier: "base" | "paid"; priceHT: number
  routes: string[]; features: string[]; requires: string[]
  active: boolean; licensed: boolean; missingRequirements: string[]
  licenseId: string | null; expiresAt: string | null
}

/** Installed-module state for the current installation. */
export function useModules() {
  const { data, loading, refetch } = useQuery(GET_MODULES, { fetchPolicy: "cache-and-network" })
  const modules: AppModule[] = data?.getModules || []
  const ready = !!data

  const activeKeys = useMemo(() => new Set(modules.filter((m) => m.active).map((m) => m.key)), [modules])

  const isActive = useCallback((key: string) => activeKeys.has(key), [activeKeys])

  /** true when the page is usable; unknown paths are never locked. */
  const isPathActive = useCallback((pathname: string) => {
    const def = moduleForPath(pathname)
    if (!def || def.tier === "base") return true
    return activeKeys.has(def.key)
  }, [activeKeys])

  return { modules, ready, loading, isActive, isPathActive, refetch }
}
