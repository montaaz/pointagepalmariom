/**
 * MODULE CATALOGUE — the single place that defines what AxiomTech sells.
 *
 * - "base" modules are the base project (BASE_PACK_PRICE_HT, one-time) and are always on.
 *   Everything the application does today is part of the base project.
 * - "paid" modules stay locked until a signed module file (.axmod) issued by
 *   AxiomTech is uploaded on the /modules page.
 *
 * To add a new module later: add an entry here (key, routes, price), ship the
 * pages with the app update, then issue a .axmod file that contains its key.
 * This file is imported by both the browser and the server: keep it dependency-free.
 */

export type ModuleTier = "base" | "paid"

export interface ModuleDef {
  key: string
  name: string
  description: string
  tier: ModuleTier
  /** One-time price, excluding tax (DT HT). Base modules are covered by the base project price. */
  priceHT: number
  /** URL prefixes owned by this module (used to lock pages). */
  routes: string[]
  /** Other modules that must be active for this one to work. */
  requires?: string[]
  /** Short bullet list shown on the Modules page. */
  features: string[]
}

export const VENDOR = "AxiomTech"
export const CURRENCY = "DT HT"
export const PRICE_UNIT = "paiement unique"
export const BASE_PACK_NAME = "Projet de base"
export const BASE_PACK_PRICE_HT = 4000

export const MODULES: ModuleDef[] = [
  // ------------------------------------------------------------ Projet de base (4000 DT HT)
  {
    key: "dashboard", name: "Tableau de bord", tier: "base", priceHT: 0, routes: ["/"],
    description: "Vue temps réel du personnel présent, en retard, absent ou en repos.",
    features: ["Suivi en temps réel", "Indicateurs du jour"],
  },
  {
    key: "attendance", name: "Présences & Pointage", tier: "base", priceHT: 0,
    routes: ["/attendance", "/retards", "/absents"],
    description: "Pointage ZKTeco, retards et absences calculés automatiquement.",
    features: ["Pointeuse biométrique", "Retards et absences", "Historique par employé"],
  },
  {
    key: "employees", name: "Employés", tier: "base", priceHT: 0, routes: ["/employees"],
    description: "Dossier du personnel : coordonnées, CIN, CNSS, salaire de base.",
    features: ["Fiche employé", "Blocage d'accès", "Pièces d'identité"],
  },
  {
    key: "calendar", name: "Planning", tier: "base", priceHT: 0, routes: ["/calendar", "/schedule"],
    description: "Horaires fixes, shifts matin / soir, coupures et jours de repos.",
    features: ["Semaine type par employé", "Vue hebdomadaire globale"],
  },
  {
    key: "espace", name: "Espace employé & Congés", tier: "base", priceHT: 0, routes: ["/conges", "/rapport", "/planning"],
    description: "Chaque employé consulte ses présences et son planning sur son téléphone, et demande ses congés.",
    features: ["Identifiant ou Face ID", "Présences du mois", "Congés et certificat de maladie", "Planning importé d'Excel avec validation", "Rapport mensuel par employé"],
  },
  {
    key: "admin", name: "Administration", tier: "base", priceHT: 0,
    routes: ["/management", "/settings", "/notifications", "/modules", "/pointeuses"],
    description: "Comptes, permissions, notifications et paramètres.",
    features: ["Comptes gérants", "Permissions détaillées", "Notifications"],
  },
  {
    key: "payroll", name: "Paie & Fiches de paie", tier: "base", priceHT: 0,
    routes: ["/payroll"],
    description: "Calcul de la paie mensuelle, primes, extras, doublages et fiches de paie imprimables.",
    features: ["Paie mensuelle automatique", "Fiches de paie PDF", "Primes, extras, doublages", "Suivi des paiements"],
  },
  {
    key: "advances", name: "Avances sur salaire", tier: "base", priceHT: 0,
    routes: ["/advances"],
    description: "Demandes d'avance, validation et déduction automatique sur la paie.",
    features: ["Demande et validation", "Historique par employé", "Déduction sur la paie"],
  },
  {
    key: "notebook", name: "Réclamations", tier: "base", priceHT: 0,
    routes: ["/notebook"],
    description: "Carnet des événements par employé : infractions, remarques, primes.",
    features: ["Journal par employé", "Infractions et primes", "Activités récentes"],
  },
  {
    key: "finance", name: "Chiffres de paie", tier: "base", priceHT: 0,
    routes: ["/finance"],
    description: "Masse salariale, reste à payer, retenues et rapport PDF par département.",
    features: ["Masse salariale", "Analyse des retenues", "Rapport PDF"],
  },

  // ------------------------------------------------------------ Modules payants
  // New modules sold on top of the base project go here, for example:
  // {
  //   key: "conges", name: "Congés", tier: "paid", priceHT: 800,
  //   routes: ["/conges", "/rapport", "/planning"],
  //   description: "Demandes et soldes de congés.",
  //   features: ["Demande en ligne", "Validation", "Solde par employé"],
  // },
]

export const BASE_MODULE_KEYS = MODULES.filter((m) => m.tier === "base").map((m) => m.key)
export const PAID_MODULE_KEYS = MODULES.filter((m) => m.tier === "paid").map((m) => m.key)

export const getModule = (key: string) => MODULES.find((m) => m.key === key)

/** The module that owns a URL (longest matching prefix wins). */
export const moduleForPath = (pathname: string): ModuleDef | undefined => {
  let best: ModuleDef | undefined
  let bestLen = -1
  for (const m of MODULES) {
    for (const r of m.routes) {
      const match = r === "/" ? pathname === "/" : pathname === r || pathname.startsWith(r + "/")
      if (match && r.length > bestLen) { best = m; bestLen = r.length }
    }
  }
  return best
}

/**
 * API operations that belong to paid modules. An operation is allowed when ANY
 * of its modules is active. Locked queries answer with an empty result (so the
 * base pages that merely display those numbers keep working); locked mutations
 * are refused.
 */
export const OPERATION_MODULES: Record<string, string[]> = {
  // example for a future paid module:
  // getConges: ["conges"], addConge: ["conges"],
}

export const formatPrice = (n: number) =>
  `${new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 3 }).format(n).replace(/[\u202f\u00a0]/g, " ")} ${CURRENCY}`
