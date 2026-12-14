import { randomUUID } from "node:crypto"
import createPool from "./db"
import { verifyModuleFile, LicenseError } from "./license"
import { BASE_MODULE_KEYS, MODULES, getModule } from "./modules"

const pool = createPool()

let initPromise: Promise<void> | null = null
export const ensureModuleTables = () => {
  if (initPromise) return initPromise
  initPromise = (async () => {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS public.app_settings (
        key        VARCHAR(100) PRIMARY KEY,
        value      TEXT NOT NULL,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )`)
    await pool.query(`
      CREATE TABLE IF NOT EXISTS public.module_licenses (
        id            SERIAL PRIMARY KEY,
        license_id    VARCHAR(64) NOT NULL UNIQUE,
        client        VARCHAR(255) NOT NULL,
        modules       TEXT[] NOT NULL,
        issued_at     TIMESTAMP NOT NULL,
        expires_at    TIMESTAMP,
        max_employees INTEGER,
        payload       TEXT NOT NULL,
        signature     TEXT NOT NULL,
        installed_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        installed_by  VARCHAR(255)
      )`)
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_module_licenses_expires ON public.module_licenses (expires_at)`)
    await pool.query(
      `INSERT INTO public.app_settings (key, value) VALUES ('installation_id', $1) ON CONFLICT (key) DO NOTHING`,
      [randomUUID()]
    )
  })().catch((e) => { initPromise = null; throw e })
  return initPromise
}

export const getInstallationId = async (): Promise<string> => {
  await ensureModuleTables()
  const res = await pool.query(`SELECT value FROM public.app_settings WHERE key = 'installation_id'`)
  return res.rows[0].value
}

// ---- active modules (cached: this is checked on every gated API call) ----
interface ActiveState { keys: Set<string>; byModule: Map<string, any>; at: number }
let cache: ActiveState | null = null
const TTL = 30_000
export const invalidateModuleCache = () => { cache = null }

const loadState = async (): Promise<ActiveState> => {
  if (cache && Date.now() - cache.at < TTL) return cache
  await ensureModuleTables()
  const res = await pool.query(
    `SELECT license_id, client, modules, expires_at, max_employees FROM public.module_licenses
     WHERE expires_at IS NULL OR expires_at > NOW() ORDER BY expires_at DESC NULLS FIRST`
  )
  const licensed = new Set<string>()
  const byModule = new Map<string, any>()
  for (const row of res.rows) {
    for (const m of row.modules) {
      licensed.add(m)
      if (!byModule.has(m)) byModule.set(m, row) // first row = latest expiry
    }
  }
  const keys = new Set<string>(BASE_MODULE_KEYS)
  // a paid module is active when licensed AND everything it requires is licensed too
  for (const m of MODULES) {
    if (m.tier !== "paid" || !licensed.has(m.key)) continue
    if ((m.requires || []).every((r) => licensed.has(r) || BASE_MODULE_KEYS.includes(r))) keys.add(m.key)
  }
  cache = { keys, byModule, at: Date.now() }
  return cache
}

export const getActiveModuleKeys = async () => (await loadState()).keys
export const isAnyModuleActive = async (keys: string[]) => {
  const active = await getActiveModuleKeys()
  return keys.some((k) => active.has(k))
}

export const listModules = async () => {
  const state = await loadState()
  return MODULES.map((m) => {
    const lic = state.byModule.get(m.key)
    const licensed = !!lic
    const missing = (m.requires || []).filter((r) => !state.keys.has(r))
    return {
      key: m.key, name: m.name, description: m.description, tier: m.tier, priceHT: m.priceHT,
      routes: m.routes, features: m.features, requires: m.requires || [],
      active: state.keys.has(m.key),
      licensed,
      missingRequirements: licensed ? missing.map((r) => getModule(r)?.name || r) : [],
      licenseId: lic?.license_id || null,
      expiresAt: lic?.expires_at ? new Date(lic.expires_at).toISOString() : null,
    }
  })
}

export const listLicenses = async () => {
  await ensureModuleTables()
  const res = await pool.query(`SELECT * FROM public.module_licenses ORDER BY installed_at DESC`)
  return res.rows.map((r: any) => ({
    licenseId: r.license_id, client: r.client, modules: r.modules,
    issuedAt: new Date(r.issued_at).toISOString(),
    expiresAt: r.expires_at ? new Date(r.expires_at).toISOString() : null,
    maxEmployees: r.max_employees,
    installedAt: new Date(r.installed_at).toISOString(),
    installedBy: r.installed_by,
    expired: !!r.expires_at && new Date(r.expires_at).getTime() < Date.now(),
  }))
}

export const installModuleFile = async (content: string, installedBy: string | null) => {
  try {
    const installationId = await getInstallationId()
    const { payload, payloadB64, signature } = verifyModuleFile(content, installationId)
    const res = await pool.query(
      `INSERT INTO public.module_licenses (license_id, client, modules, issued_at, expires_at, max_employees, payload, signature, installed_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) ON CONFLICT (license_id) DO NOTHING RETURNING id`,
      [payload.licenseId, payload.client, payload.modules, payload.issuedAt, payload.expiresAt, payload.maxEmployees, payloadB64, signature, installedBy]
    )
    invalidateModuleCache()
    const names = payload.modules.map((k) => getModule(k)?.name || k)
    if (res.rowCount === 0) return { success: true, message: `Ce fichier est déjà installé (${names.join(", ")}).`, modules: payload.modules }
    return { success: true, message: `Module(s) installé(s) : ${names.join(", ")}.`, modules: payload.modules }
  } catch (e: any) {
    if (e instanceof LicenseError) return { success: false, message: e.message, modules: [] }
    console.error("installModuleFile error:", e)
    return { success: false, message: "Erreur serveur pendant l'installation du module.", modules: [] }
  }
}

export const removeLicense = async (licenseId: string) => {
  await ensureModuleTables()
  const res = await pool.query(`DELETE FROM public.module_licenses WHERE license_id = $1`, [licenseId])
  invalidateModuleCache()
  return (res.rowCount || 0) > 0
}
