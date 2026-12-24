"use client"

import { Home, Users, Clock, DollarSign, Calendar, Settings, LogOut, BarChart3, Menu, X, BookOpen, FileText, XCircle, Lock, Package, Palmtree, FileSpreadsheet, ClipboardList, Fingerprint } from "lucide-react"
import { useModules } from "@/hooks/use-modules"
import Link from "next/link"
import Image from "next/image"
import { usePathname, useRouter } from "next/navigation"
import { cn } from "@/lib/utils"
import { getCurrentUser, mockUsers, setCurrentUser } from "@/lib/mock-data"
import { useEffect, useState } from "react"
import { ChevronsLeft, ChevronsRight, BellRing } from "lucide-react"

export function Sidebar() {
  const pathname = usePathname()
  const router = useRouter()
  const [user, setUser] = useState<any>(getCurrentUser() || {})
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false)
  const [isCollapsed, setIsCollapsed] = useState<boolean>(() => {
    if (typeof window !== "undefined") {
      return localStorage.getItem("sidebarCollapsed") === "true"
    }
    return false
  })
  const [isHovered, setIsHovered] = useState(false)

  // Effective reduced state (only reduced if manually collapsed AND not currently hovered)
  const isReduced = isCollapsed && !isHovered

  // Sync state if localStorage changes (optional but good for multi-tab)
  useEffect(() => {
    const handleStorage = (e: StorageEvent) => {
      if (e.key === "sidebarCollapsed") {
        setIsCollapsed(e.newValue === "true")
      }
    }
    window.addEventListener("storage", handleStorage)
    return () => window.removeEventListener("storage", handleStorage)
  }, [])

  const toggleSidebar = () => {
    const newState = !isCollapsed
    setIsCollapsed(newState)
    localStorage.setItem("sidebarCollapsed", String(newState))
  }

  const [permissions, setPermissions] = useState<any>({});

  useEffect(() => {
    const handleUserChange = () => {
      const u = getCurrentUser();
      setUser(u || {});

      if (u?.permissions) {
        try {
          setPermissions(JSON.parse(u.permissions) || {});
        } catch (e) { setPermissions({}) }
      } else {
        setPermissions({})
      }
    }
    window.addEventListener("userChanged", handleUserChange)

    // Initial load
    handleUserChange()

    return () => window.removeEventListener("userChanged", handleUserChange)
  }, [])

  const navigation: { name: string; href: string; icon: any; roles: string[]; permKey?: string; section?: string }[] = [
    { name: "Tableau de bord", href: "/", icon: Home, roles: ["admin", "manager", "user"], permKey: "dashboard", section: "Principal" },
    { name: "Présences", href: "/attendance", icon: Clock, roles: ["admin", "manager", "user"], permKey: "attendance" },
    { name: "Employés", href: "/employees", icon: Users, roles: ["admin", "manager"], permKey: "employees" },
    { name: "Calendrier", href: "/calendar/all", icon: Calendar, roles: ["admin", "manager", "user"], permKey: "calendar" },
    { name: "Planning Excel", href: "/planning", icon: FileSpreadsheet, roles: ["admin", "manager"], permKey: "planning_excel" },
    { name: "Congés & Accès", href: "/conges", icon: Palmtree, roles: ["admin", "manager"], permKey: "conges" },
    { name: "Rapport mensuel", href: "/rapport", icon: ClipboardList, roles: ["admin", "manager"], permKey: "rapport" },
    { name: "Suivi notifications", href: "/suivi", icon: BellRing, roles: ["admin", "manager"] },
    { name: "Paie", href: "/payroll", icon: DollarSign, roles: ["admin", "manager"], permKey: "payroll", section: "Paie" },
    { name: "Fiche de Présence", href: "/payroll/fiche", icon: FileText, roles: ["admin", "manager"], permKey: "fiche_payroll" },
    { name: "Reclamations", href: "/notebook", icon: BookOpen, roles: ["admin", "manager"], permKey: "notebook" },
    { name: "Chiffres de Paie", href: "/finance", icon: BarChart3, roles: ["admin", "manager"], permKey: "finance" },
    { name: "Avances", href: "/advances", icon: BarChart3, roles: ["admin", "manager", "user"], permKey: "advances" },

    // Admin only - no dynamic permission needed (or hardcoded true)
    { name: "Gestion Accès", href: "/management", icon: Users, roles: ["admin"], section: "Administration" },
    { name: "Pointeuses", href: "/pointeuses", icon: Fingerprint, roles: ["admin"] },
    { name: "Modules", href: "/modules", icon: Package, roles: ["admin"] },
    { name: "Paramètres", href: "/settings", icon: Settings, roles: ["admin", "manager", "user"] },
  ]

  // Paid modules that are not installed: hidden for everyone except the admin,
  // who sees them with a lock so he knows what can be activated.
  const { ready: modulesReady, isPathActive } = useModules()
  const isLocked = (href: string) => modulesReady && !isPathActive(href)

  const filteredNav = navigation.filter((item) => {
    if (isLocked(item.href) && user?.role !== "admin") return false;

    // 1. Role Check
    const hasRole = item.roles.includes(user?.role || "user");
    if (!hasRole) return false;

    // 2. Permission Check (if applicable)
    // For managers/users/admins, check dynamic permissions if permKey exists
    if (item.permKey) {
      // Default to true if no permission object exists yet? 
      // Request implies we need to control visibility.
      // Let's assume safely: if permissions exist, check them. If not, default to true (backward compat) OR false?
      // Given the request "make sidebar can see it or not", likely default to TRUE until configured.

      if (!permissions || !permissions.sidebar) return true; // No config found, show all
      return permissions.sidebar[item.permKey] !== false; // Show unless explicitly set to false
    }

    return true;
  })

  const handleLogout = () => {
    fetch("/api/admin/espace/session/close", { method: "POST" }).catch(() => { })
    setCurrentUser(null)
    router.push("/login")
  }

  const handleNavClick = () => {
    setIsMobileMenuOpen(false)
  }

  const currentPage = navigation.find((item) => {
    if (item.href === "/") return pathname === "/"
    if (item.href === "/calendar" && pathname.startsWith("/schedule")) return true
    return pathname.startsWith(item.href)
  }) || (pathname === "/retards" ? { name: "Retards" } : pathname === "/absents" ? { name: "Absents" } : null)

  const currentPageName = currentPage?.name || ""

  return (
    <>
      <div className="glass-bar fixed left-0 right-0 top-0 z-50 flex h-20 items-center justify-between px-4 sm:px-6 lg:hidden print:hidden">
        <Link href="/" className="flex items-center gap-3 min-w-0">
          <Image src="/images/logo.svg" alt="Palmarium Holding Logo" width={44} height={44} className="rounded-full shrink-0" />
          <div className="flex flex-col min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-base font-semibold tracking-tight text-[#12332a] truncate">
                {currentPageName}
              </span>
            </div>
            <span className="text-xs text-[#1f6f54] font-medium uppercase tracking-wider">Palmarium <span className="text-[10px] opacity-50">Holding</span></span>
          </div>
        </Link>
        <button
          onClick={() => setIsMobileMenuOpen(true)}
          aria-label="Ouvrir le menu"
          className="shrink-0 rounded-full p-2.5 text-[#12332a] bg-white/70 border border-white shadow-sm active:scale-95 transition-transform"
        >
          <Menu className="h-6 w-6" />
        </button>
      </div>

      {isMobileMenuOpen && (
        <div className="fixed inset-0 z-[55] bg-[#0c241d]/40 backdrop-blur-sm lg:hidden" onClick={() => setIsMobileMenuOpen(false)} />
      )}

      <div
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
        className={cn(
          "glass-sidebar fixed left-0 top-0 z-[60] lg:z-30 flex h-dvh flex-col transition-all duration-300 ease-in-out lg:relative lg:translate-x-0 lg:m-3 lg:h-[calc(100dvh-1.5rem)] lg:rounded-[28px] lg:shrink-0 print:hidden",
          isMobileMenuOpen ? "translate-x-0" : "-translate-x-full",
          isReduced ? "lg:w-20 w-72 sm:w-80" : "w-72 sm:w-80 lg:w-64 xl:w-72 2xl:w-80"
        )}
      >
        {/* Close Button - Mobile Only - Absolute Position */}
        <button
          onClick={() => setIsMobileMenuOpen(false)}
          aria-label="Fermer le menu"
          className="lg:hidden absolute top-4 right-4 z-50 p-2 text-[#12332a] bg-white/70 border border-white shadow-sm rounded-full active:scale-95 transition-transform"
        >
          <X className="h-5 w-5" />
        </button>

        {/* Toggle Button for Desktop */}
        <button
          onClick={toggleSidebar}
          className="hidden lg:flex absolute -right-3 top-9 z-[60] h-7 w-7 items-center justify-center rounded-full border border-white bg-white text-[#12332a] shadow-md hover:scale-105 transition-transform"
        >
          {isCollapsed ? <ChevronsRight className="h-4 w-4" /> : <ChevronsLeft className="h-4 w-4" />}
        </button>

        {/* Logo Header - Hidden for Managers */}
        {user.role !== "manager" && (
          <div className={cn(
            "transition-all duration-300",
            isReduced ? "lg:p-4" : "p-5 pb-3"
          )}>
            <div className="flex items-center">
              <Link href="/" className={cn(
                "flex items-center gap-4 hover:opacity-80 transition-opacity",
                isReduced && "justify-center"
              )}>
                <div className={cn(
                  "relative rounded-2xl bg-white p-0.5 shadow-sm border border-white transition-all duration-300 shrink-0",
                  "h-11 w-11"
                )}>
                  <div className="h-full w-full rounded-full bg-white flex items-center justify-center overflow-hidden">
                    <Image
                      src="/images/logo.svg"
                      alt="Palmarium Holding Logo"
                      width={80}
                      height={80}
                      className="rounded-full object-cover"
                    />
                  </div>
                </div>
                <div className={cn(
                  "flex flex-col transition-all duration-300",
                  isReduced ? "lg:hidden" : "flex"
                )}>
                  <span className="font-[family-name:var(--font-heading)] text-base font-semibold tracking-tight text-[#12332a] leading-tight">
                    Palmarium
                  </span>
                  <span className="text-[11px] text-[#4d665d] font-medium">Holding · RH</span>
                </div>
              </Link>

            </div>
          </div>
        )}

        {/* User Profile Card */}
        <div className={cn(
          "transition-all duration-300",
          isReduced ? "lg:px-4 lg:py-2" : "px-3 py-2"
        )}>
          <div className={cn(
            "flex items-center gap-3 rounded-2xl",
            isReduced ? "justify-center" : "bg-white/45 border border-white/60 px-3 py-2.5"
          )}>
            <div className={cn(
              "flex-shrink-0 rounded-full bg-[#12332a] shadow-sm flex items-center justify-center overflow-hidden border-2 border-white transition-all duration-300",
              "h-9 w-9"
            )}>
              {user.avatar ? (
                <img
                  src={user.avatar}
                  alt={user.name}
                  className="h-full w-full object-cover"
                />
              ) : (
                <span className={cn(
                  "font-semibold text-white uppercase transition-all duration-300",
                  "text-sm"
                )}>
                  {user.name ? user.name.charAt(0) : "U"}
                </span>
              )}
            </div>
            <div className={cn(
              "min-w-0 flex-1 transition-all duration-300",
              isReduced ? "lg:hidden" : "block"
            )}>
              <p className="truncate text-sm font-semibold text-[#12332a] leading-tight">{user.name}</p>
              <p className="text-[11px] text-[#4d665d] font-medium">
                {user.role === "admin" ? "Administrateur" : user.role === "manager" ? "Gérant" : "Employé"}
              </p>
            </div>
          </div>
        </div>

        {/* Navigation */}
        <nav className={cn(
          "flex-1 overflow-y-auto space-y-0.5 transition-all duration-300",
          "p-3"
        )}>
          {filteredNav.map((item, idx) => {
            const isActive = pathname === item.href || (item.href === "/calendar" && pathname.startsWith("/schedule"))
            const sectionOf = (n: typeof item) =>
              navigation.slice(0, navigation.indexOf(n) + 1).reverse().find((x) => x.section)?.section
            const sectionLabel = sectionOf(item)
            const showLabel = !!sectionLabel && (idx === 0 || sectionOf(filteredNav[idx - 1]) !== sectionLabel)
            return (
              <div key={item.name}>
              {showLabel && (
                <p className={cn(
                  "px-3.5 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#12332a]/45",
                  idx === 0 ? "pt-1" : "pt-4",
                  isReduced && "lg:hidden"
                )}>
                  {sectionLabel}
                </p>
              )}
              <Link
                href={item.href}
                onClick={handleNavClick}
                title={isReduced ? item.name : ""}
                className={cn(
                  "group flex items-center transition-all duration-200 rounded-xl",
                  isReduced ? "justify-center h-11 w-full px-0" : "gap-3 px-3.5 py-2.5 lg:py-2 text-sm font-medium",
                  isActive
                    ? "nav-on bg-white text-[#12332a] shadow-[0_4px_14px_rgba(18,51,42,0.10)]"
                    : "text-[#12332a]/70 hover:bg-white/50 hover:text-[#12332a]",
                )}
              >
                <item.icon
                  className={cn(
                    "shrink-0",
                    "h-[18px] w-[18px]",
                    isActive ? "text-[#1f6f54]" : "text-[#12332a]/60",
                  )}
                />
                <span className={cn(
                  "truncate transition-all duration-300",
                  isReduced ? "lg:hidden" : "block",
                  isActive && "font-semibold"
                )}>
                  {item.name}
                </span>
                {isLocked(item.href) && !isReduced && (
                  <Lock className="ml-auto h-3.5 w-3.5 shrink-0 opacity-50" />
                )}
              </Link>
              </div>
            )
          })}
        </nav>

        {/* Logout Button */}
        <div className={cn(
          "transition-all duration-300",
          "p-3"
        )}>
          <button
            onClick={handleLogout}
            title={isReduced ? "Déconnexion" : ""}
            className={cn(
              "flex items-center justify-center transition-all rounded-full font-medium bg-white/45 border border-white/60 text-[#12332a]/80 hover:bg-white hover:text-red-600",
              isReduced ? "h-11 w-full px-0" : "w-full gap-2.5 px-4 py-2.5 text-sm",
            )}
          >
            <LogOut className={cn(
              "shrink-0 h-[18px] w-[18px]"
            )} />
            <span className={cn(
              "transition-all duration-300",
              isReduced ? "lg:hidden" : "block"
            )}>
              Déconnexion
            </span>
          </button>
        </div>

      </div>
    </>
  )
}