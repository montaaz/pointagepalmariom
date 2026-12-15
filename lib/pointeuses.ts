/**
 * POINTEUSES ZKTeco — connexion directe du serveur aux pointeuses (port 4370, TCP puis UDP).
 *
 *  - scanNetwork()        cherche les pointeuses sur les réseaux locaux du serveur (ou une plage donnée)
 *  - syncAll() / syncOne() lit les pointages de chaque pointeuse et écrit chaque empreinte dans la
 *                         table du jour public."YYYY_MM_DD" (zktime_id = numéro de l'employé dans la
 *                         pointeuse = users.zktime_id), puis recalcule présences, retards, absences et paie
 *                         avec l'opération syncAttendance de l'API (clé machine).
 *  - startPointeuseSync() boucle automatique, lancée au démarrage du serveur (instrumentation.ts).
 *
 * Une empreinte déjà enregistrée n'est jamais écrite deux fois (même employé, même seconde).
 * Rien n'est effacé dans la pointeuse.
 */
import net from "node:net"
import dgram from "node:dgram"
import os from "node:os"
import { randomBytes } from "node:crypto"
import createPool from "./db"

const pool = createPool()
const ZK_PORT = 4370
const LOCK_KEY = 4370_2026 // verrou PostgreSQL : une seule synchronisation à la fois, même avec plusieurs processus

export type PointeuseConfig = { auto: boolean; intervalSeconds: number; historyDays: number }
export const DEFAULT_CONFIG: PointeuseConfig = { auto: true, intervalSeconds: 60, historyDays: 31 }
const CONFIG_KEY = "pointeuses_config"

export type SyncResult = {
  id: number; name: string; ok: boolean; error?: string
  read: number; added: number; unknownIds: number[]; days: string[]; ms: number
}
export type ScanHit = {
  ip: string; port: number; protocol: "tcp" | "udp"; serial: string | null; name: string | null
  users: number | null; logs: number | null; added: boolean; error?: string
}

// État partagé entre la boucle (instrumentation) et les routes de l'API : Next peut charger ce
// fichier plusieurs fois, l'état vit donc sur globalThis.
type State = {
  timer: NodeJS.Timeout | null; started: boolean; running: boolean; lastRunAt: string | null
  lastResults: SyncResult[]; lastRecompute: string | null; recomputeError: string | null; pendingDays: Set<string>
}
const g = globalThis as any
const state: State = g.__pointeuses ??= {
  timer: null, started: false, running: false, lastRunAt: null, lastResults: [], lastRecompute: null, recomputeError: null, pendingDays: new Set<string>(),
}

// ------------------------------------------------------------------ tables
let tablesReady: Promise<void> | null = null
export function ensurePointeuseTables() {
  tablesReady ??= (async () => {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS public.pointeuses (
        id            SERIAL PRIMARY KEY,
        name          VARCHAR(120) NOT NULL,
        ip            VARCHAR(64)  NOT NULL,
        port          INTEGER      NOT NULL DEFAULT ${ZK_PORT},
        enabled       BOOLEAN      NOT NULL DEFAULT TRUE,
        serial        VARCHAR(120),
        model         VARCHAR(120),
        users_count   INTEGER,
        logs_count    INTEGER,
        last_sync_at  TIMESTAMP,
        last_ok_at    TIMESTAMP,
        last_error    TEXT,
        last_read     INTEGER DEFAULT 0,
        last_added    INTEGER DEFAULT 0,
        last_punch_at TIMESTAMP,
        unknown_ids   TEXT,
        created_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE (ip, port)
      );
      CREATE TABLE IF NOT EXISTS public.app_settings (
        key        VARCHAR(100) PRIMARY KEY,
        value      TEXT NOT NULL,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `)
    // Pointeuses du site, ajoutées une seule fois (une pointeuse supprimée ensuite ne revient pas).
    // POINTEUSES_DEFAULT="Nom@ip[:port],..." dans .env remplace cette liste ; vide = aucune.
    const seeded = await pool.query(`SELECT 1 FROM public.app_settings WHERE key = 'pointeuses_seeded'`)
    if (!seeded.rowCount) {
      const list = (process.env.POINTEUSES_DEFAULT ?? "Technique@192.168.60.61,Administration@192.168.60.60")
        .split(",").map((s) => s.trim()).filter(Boolean)
      for (const item of list) {
        const m = /^(.+)@(\d{1,3}(?:\.\d{1,3}){3})(?::(\d+))?$/.exec(item)
        if (!m) continue
        await pool.query(
          `INSERT INTO public.pointeuses (name, ip, port) VALUES ($1, $2, $3) ON CONFLICT (ip, port) DO NOTHING`,
          [m[1].trim(), m[2], Number(m[3] || ZK_PORT)],
        )
      }
      await pool.query(
        `INSERT INTO public.app_settings (key, value) VALUES ('pointeuses_seeded', '1') ON CONFLICT (key) DO NOTHING`,
      )
    }
  })().catch((e) => { tablesReady = null; throw e })
  return tablesReady
}

export async function getConfig(): Promise<PointeuseConfig> {
  await ensurePointeuseTables()
  const row = (await pool.query(`SELECT value FROM public.app_settings WHERE key = $1`, [CONFIG_KEY])).rows[0]
  let saved: Partial<PointeuseConfig> = {}
  try { saved = row ? JSON.parse(row.value) : {} } catch { saved = {} }
  return cleanConfig({ ...DEFAULT_CONFIG, ...saved })
}
const cleanConfig = (c: any): PointeuseConfig => ({
  auto: c.auto !== false,
  intervalSeconds: Math.min(3600, Math.max(15, Math.round(Number(c.intervalSeconds) || DEFAULT_CONFIG.intervalSeconds))),
  historyDays: Math.min(366, Math.max(1, Math.round(Number(c.historyDays) || DEFAULT_CONFIG.historyDays))),
})
export async function saveConfig(c: Partial<PointeuseConfig>) {
  const next = cleanConfig({ ...(await getConfig()), ...c })
  await pool.query(
    `INSERT INTO public.app_settings (key, value, updated_at) VALUES ($1, $2, NOW())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`, [CONFIG_KEY, JSON.stringify(next)])
  schedule(2_000) // le nouveau rythme s'applique tout de suite
  return next
}

export async function listPointeuses() {
  await ensurePointeuseTables()
  return (await pool.query(`SELECT * FROM public.pointeuses ORDER BY id`)).rows
}

// ---------------------------------------------------------- adresses & plages
const ipToInt = (ip: string) => ip.split(".").reduce((n, p) => (n << 8) + Number(p), 0) >>> 0
const intToIp = (n: number) => [24, 16, 8, 0].map((s) => (n >>> s) & 255).join(".")
export const isIPv4 = (ip: string) =>
  /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.test(ip) && ip.split(".").every((p) => Number(p) <= 255)
/** Réseaux privés seulement : on ne cherche jamais de pointeuse sur Internet. */
export const isPrivate = (ip: string) => {
  const n = ipToInt(ip)
  return (n >>> 24) === 10 || (n >>> 20) === (172 << 4 | 1) || (n >>> 16) === (192 << 8 | 168) || (n >>> 22) === (100 << 2 | 1)
}

/** « 192.168.1.0/24 », « 192.168.1.10-60 », « 192.168.1.* » ou une adresse seule. 1024 adresses au plus. */
export function parseRange(text: string): string[] {
  const t = text.trim()
  let from: number, to: number
  let m: RegExpMatchArray | null
  if ((m = t.match(/^(\d+\.\d+\.\d+\.\d+)\/(\d{1,2})$/)) && isIPv4(m[1])) {
    const bits = Number(m[2])
    if (bits < 22 || bits > 32) throw new Error("Plage trop grande : utilisez /22 à /32 (1024 adresses au plus).")
    const mask = bits === 32 ? 0xffffffff : (~((1 << (32 - bits)) - 1)) >>> 0
    from = (ipToInt(m[1]) & mask) >>> 0; to = (from | (~mask >>> 0)) >>> 0
    if (bits < 31) { from += 1; to -= 1 }
  } else if ((m = t.match(/^(\d+\.\d+\.\d+)\.\*$/)) && isIPv4(`${m[1]}.0`)) {
    from = ipToInt(`${m[1]}.1`); to = ipToInt(`${m[1]}.254`)
  } else if ((m = t.match(/^(\d+\.\d+\.\d+)\.(\d+)-(\d+)$/)) && isIPv4(`${m[1]}.${m[2]}`) && isIPv4(`${m[1]}.${m[3]}`)) {
    from = ipToInt(`${m[1]}.${m[2]}`); to = ipToInt(`${m[1]}.${m[3]}`)
  } else if (isIPv4(t)) {
    from = to = ipToInt(t)
  } else {
    throw new Error("Plage non reconnue. Exemples : 192.168.1.0/24, 192.168.1.10-60, 192.168.1.*")
  }
  if (to < from) [from, to] = [to, from]
  if (to - from + 1 > 1024) throw new Error("Plage trop grande (1024 adresses au plus).")
  const out: string[] = []
  for (let n = from; n <= to; n++) out.push(intToIp(n))
  if (!out.every(isPrivate)) throw new Error("Seules les adresses de réseau local sont acceptées (10.x, 172.16-31.x, 192.168.x).")
  return out
}

/** Les réseaux locaux du serveur (un /24 autour de chaque adresse privée). */
export function localRanges(): string[] {
  const seen = new Set<string>()
  for (const [ifname, list] of Object.entries(os.networkInterfaces())) {
    // Réseaux internes de Docker, des machines virtuelles et des VPN de type maillage : ignorés.
    if (/^(docker|br-|veth|virbr|lxc|cni|flannel|tailscale|zt|podman)/.test(ifname)) continue
    for (const a of list || []) {
      if (a.family !== "IPv4" || a.internal || !isPrivate(a.address)) continue
      seen.add(a.address.split(".").slice(0, 3).join(".") + ".*")
    }
  }
  return [...seen].slice(0, 4)
}

// ------------------------------------------------------------------- sondes
function tcpOpen(ip: string, port: number, ms: number) {
  return new Promise<boolean>((resolve) => {
    const s = net.connect({ host: ip, port })
    const done = (ok: boolean) => { s.destroy(); resolve(ok) }
    s.setTimeout(ms, () => done(false))
    s.once("connect", () => done(true))
    s.once("error", () => done(false))
  })
}

/** Les pointeuses qui ne répondent qu'en UDP : un paquet « connexion » ZKTeco envoyé à toute la plage. */
async function udpReplies(ips: string[], port: number, ms: number): Promise<Set<string>> {
  const found = new Set<string>()
  const utils: any = await import("zkteco-js/src/helper/utils.js")
  const createUDPHeader = (utils.default || utils).createUDPHeader
  const packet: Buffer = createUDPHeader(1000 /* CMD_CONNECT */, 0, 0, "")
  const sock = dgram.createSocket("udp4")
  await new Promise<void>((resolve) => {
    sock.on("message", (msg, rinfo) => {
      found.add(rinfo.address)
      // Fermer la session que la pointeuse vient d'ouvrir (CMD_EXIT avec son numéro de session).
      if (msg.length >= 8) sock.send(createUDPHeader(1001, msg.readUInt16LE(4), 0, ""), rinfo.port, rinfo.address, () => { })
    })
    sock.on("error", () => resolve())
    sock.bind(0, () => {
      for (const ip of ips) sock.send(packet, port, ip, () => { })
      setTimeout(resolve, ms)
    })
  })
  await new Promise((r) => setTimeout(r, 200)) // laisse partir les CMD_EXIT
  try { sock.close() } catch { }
  return found
}

async function pool_<T, R>(items: T[], size: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let i = 0
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k]) }
  }))
  return out
}

// --------------------------------------------------------- dialogue pointeuse
let inport = 5200 + Math.floor(Math.random() * 400)
// La bibliothèque écrit « TCP connection successful » à chaque connexion : on la fait taire pendant
// la connexion, avec un compteur car plusieurs pointeuses peuvent être contactées en même temps.
const realLog = console.log
let hushed = 0
const hush = () => { if (hushed++ === 0) console.log = () => { } }
const unhush = () => { if (hushed > 0 && --hushed === 0) console.log = realLog }
async function withDevice<T>(ip: string, port: number, timeoutMs: number, job: (zk: any) => Promise<T>, totalMs = timeoutMs * 4): Promise<T> {
  const mod: any = await import("zkteco-js")
  const Zk = mod.default || mod
  inport = inport >= 5999 ? 5200 : inport + 1 // port local UDP différent à chaque connexion
  const zk = new Zk(ip, port, timeoutMs, inport)
  let timer: NodeJS.Timeout | undefined
  const work = (async () => {
    hush()
    try { await zk.createSocket() } finally { unhush() }
    return await job(zk)
  })()
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("la pointeuse ne répond pas (délai dépassé)")), totalMs) }),
    ])
  } finally {
    clearTimeout(timer)
    await zk.disconnect().catch(() => { })
  }
}

const text = (v: any) => (v === undefined || v === null || v === "" ? null : String(v).replace(/\0/g, "").trim() || null)
const errText = (e: any) => {
  const m = String(e?.err?.message || e?.message || e || "erreur inconnue")
  if (/ECONNREFUSED/.test(m)) return "connexion refusée (port fermé ou pointeuse occupée)"
  if (/EHOSTUNREACH|ENETUNREACH/.test(m)) return "adresse injoignable depuis le serveur"
  if (/TIMEOUT|délai|timed out/i.test(m)) return "la pointeuse ne répond pas (délai dépassé)"
  return m.slice(0, 200)
}

async function identify(ip: string, port: number) {
  return withDevice(ip, port, 4000, async (zk) => {
    const info = await zk.getInfo().catch(() => null)
    const serial = text(await zk.getSerialNumber().catch(() => null))
    const name = text(await zk.getDeviceName().catch(() => null))
    return { serial, name, users: info?.userCounts ?? null, logs: info?.logCounts ?? null, protocol: (zk.connectionType || "tcp") as "tcp" | "udp" }
  })
}

/** Cherche les pointeuses ZKTeco sur le réseau local du serveur, ou sur la plage donnée. */
export async function scanNetwork(range?: string): Promise<{ ranges: string[]; scanned: number; hits: ScanHit[] }> {
  await ensurePointeuseTables()
  const ranges = range?.trim() ? [range.trim()] : localRanges()
  if (!ranges.length) throw new Error("Aucun réseau local trouvé sur le serveur. Indiquez une plage, par exemple 192.168.1.0/24.")
  const ips = [...new Set(ranges.flatMap(parseRange))]
  const [tcp, udp] = await Promise.all([
    pool_(ips, 128, async (ip) => ((await tcpOpen(ip, ZK_PORT, 800)) ? ip : null)),
    udpReplies(ips, ZK_PORT, 2500).catch(() => new Set<string>()),
  ])
  const candidates = [...new Set([...tcp.filter(Boolean) as string[], ...udp])].sort((a, b) => ipToInt(a) - ipToInt(b))
  const known = new Set((await listPointeuses()).map((d: any) => `${d.ip}:${d.port}`))
  const hits = await pool_(candidates, 4, async (ip): Promise<ScanHit> => {
    try {
      const id = await identify(ip, ZK_PORT)
      return { ip, port: ZK_PORT, ...id, added: known.has(`${ip}:${ZK_PORT}`) }
    } catch (e) {
      return { ip, port: ZK_PORT, protocol: udp.has(ip) && !tcp.includes(ip) ? "udp" : "tcp", serial: null, name: null, users: null, logs: null, added: known.has(`${ip}:${ZK_PORT}`), error: errText(e) }
    }
  })
  return { ranges, scanned: ips.length, hits }
}

export async function addPointeuse(input: { name?: string; ip: string; port?: number }) {
  await ensurePointeuseTables()
  const ip = String(input.ip || "").trim()
  if (!isIPv4(ip)) throw new Error("Adresse IP invalide.")
  const port = Math.round(Number(input.port) || ZK_PORT)
  if (port < 1 || port > 65535) throw new Error("Port invalide.")
  const name = String(input.name || "").trim().slice(0, 120) || `Pointeuse ${ip}`
  const r = await pool.query(
    `INSERT INTO public.pointeuses (name, ip, port) VALUES ($1, $2, $3)
     ON CONFLICT (ip, port) DO UPDATE SET name = EXCLUDED.name, enabled = TRUE RETURNING *`, [name, ip, port])
  schedule(1_000)
  return r.rows[0]
}
export async function updatePointeuse(id: number, patch: { name?: string; enabled?: boolean; ip?: string; port?: number; reimport?: boolean }) {
  await ensurePointeuseTables()
  const cur = (await pool.query(`SELECT * FROM public.pointeuses WHERE id = $1`, [id])).rows[0]
  if (!cur) throw new Error("Pointeuse introuvable.")
  const ip = patch.ip !== undefined ? String(patch.ip).trim() : cur.ip
  if (!isIPv4(ip)) throw new Error("Adresse IP invalide.")
  const port = patch.port !== undefined ? Math.round(Number(patch.port)) : cur.port
  if (!(port >= 1 && port <= 65535)) throw new Error("Port invalide.")
  const name = patch.name !== undefined ? (String(patch.name).trim().slice(0, 120) || cur.name) : cur.name
  const enabled = patch.enabled !== undefined ? !!patch.enabled : cur.enabled
  // « Réimporter » : la prochaine lecture reprend tout l'historique (historyDays), sans doublon.
  const r = await pool.query(
    `UPDATE public.pointeuses SET name = $2, ip = $3, port = $4, enabled = $5${patch.reimport ? ", last_punch_at = NULL" : ""} WHERE id = $1 RETURNING *`,
    [id, name, ip, port, enabled])
  if (patch.reimport || patch.enabled) schedule(1_000)
  return r.rows[0]
}
export async function deletePointeuse(id: number) {
  await ensurePointeuseTables()
  await pool.query(`DELETE FROM public.pointeuses WHERE id = $1`, [id])
}
export async function testPointeuse(id: number) {
  const d = (await pool.query(`SELECT * FROM public.pointeuses WHERE id = $1`, [id])).rows[0]
  if (!d) throw new Error("Pointeuse introuvable.")
  const info = await identify(d.ip, d.port)
  await pool.query(`UPDATE public.pointeuses SET serial = COALESCE($2, serial), model = COALESCE($3, model), users_count = $4, logs_count = $5 WHERE id = $1`,
    [id, info.serial, info.name, info.users, info.logs])
  return info
}

// ------------------------------------------------------------ synchronisation
const pad = (n: number) => String(n).padStart(2, "0")
const localStamp = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
const dayTable = (stamp: string) => stamp.slice(0, 10).replace(/-/g, "_")

function readRecord(r: any): { uid: number; at: Date } | null {
  const rawId = r?.user_id ?? r?.userId ?? r?.deviceUserId ?? r?.uid
  const uid = Number(String(rawId ?? "").replace(/\0/g, "").trim())
  if (!Number.isInteger(uid) || uid <= 0) return null
  const t = r?.record_time ?? r?.recordTime ?? r?.attTime
  const at = t instanceof Date ? t : new Date(t)
  return Number.isNaN(at.getTime()) ? null : { uid, at }
}

const ensuredDays = new Set<string>()
async function ensureDayTable(t: string) {
  if (ensuredDays.has(t)) return
  await pool.query(`
    CREATE TABLE IF NOT EXISTS public."${t}" (
      id          SERIAL PRIMARY KEY,
      zktime_id   INTEGER NOT NULL,
      username    VARCHAR(255) NOT NULL,
      device_time TIMESTAMP NOT NULL,
      user_id     INTEGER NOT NULL,
      created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )`)
  await pool.query(`CREATE INDEX IF NOT EXISTS "idx_${t}_device_time" ON public."${t}" (device_time)`)
  await pool.query(`CREATE INDEX IF NOT EXISTS "idx_${t}_user_id" ON public."${t}" (user_id, device_time)`)
  ensuredDays.add(t)
}

async function syncDevice(d: any, cfg: PointeuseConfig, staff: Map<number, { id: number; username: string }>): Promise<SyncResult> {
  const started = Date.now()
  const base = { id: d.id, name: d.name, read: 0, added: 0, unknownIds: [] as number[], days: [] as string[] }
  try {
    // Vérification rapide (TCP puis UDP) pour ne pas bloquer le cycle sur une pointeuse éteinte.
    if (!(await tcpOpen(d.ip, d.port, 3000)) && !(await udpReplies([d.ip], d.port, 3000)).size) {
      throw new Error(`pointeuse injoignable sur ${d.ip}:${d.port} (éteinte, câble, ou autre réseau)`)
    }
    const raw = await withDevice(d.ip, d.port, 15_000, async (zk) => {
      const info = await zk.getInfo().catch(() => null)
      const logs = await zk.getAttendances()
      return { info, list: Array.isArray(logs) ? logs : Array.isArray(logs?.data) ? logs.data : [] }
    }, 10 * 60_000) // jusqu'à 10 min : une pointeuse peut garder des dizaines de milliers de pointages
    // La bibliothèque rend sans erreur une liste tronquée si un paquet manque ; les pointages arrivent du plus
    // ancien au plus récent, donc ce sont les derniers qui manqueraient. On le signale au lieu de l'ignorer.
    const expected = Number.isInteger(raw.info?.logCounts) ? raw.info.logCounts : null
    const partial = expected != null && raw.list.length < expected
    // Seuls les pointages récents sont repris : depuis le dernier pointage connu (marge de 2 jours),
    // ou les « historyDays » derniers jours à la première synchronisation.
    const now = Date.now()
    const floor = d.last_punch_at
      ? new Date(d.last_punch_at).getTime() - 2 * 86_400_000
      : now - cfg.historyDays * 86_400_000
    const byDay = new Map<string, { z: number[]; n: string[]; t: string[]; u: number[] }>()
    const unknown = new Set<number>()
    const seen = new Set<string>()
    let newest = d.last_punch_at ? new Date(d.last_punch_at).getTime() : 0
    for (const r of raw.list) {
      const rec = readRecord(r)
      if (!rec) continue
      const ms = rec.at.getTime()
      if (ms < floor || ms > now + 86_400_000) continue // trop ancien, ou horloge de la pointeuse en avance
      const who = staff.get(rec.uid)
      if (!who) { unknown.add(rec.uid); continue }
      const stamp = localStamp(rec.at)
      const key = `${rec.uid}|${stamp}`
      if (seen.has(key)) continue
      seen.add(key)
      const t = dayTable(stamp)
      if (!byDay.has(t)) byDay.set(t, { z: [], n: [], t: [], u: [] })
      const b = byDay.get(t)!
      b.z.push(rec.uid); b.n.push(who.username); b.t.push(stamp); b.u.push(who.id)
      if (ms > newest) newest = ms
    }
    let added = 0
    const days: string[] = []
    for (const [t, b] of byDay) {
      await ensureDayTable(t)
      const r = await pool.query(
        `INSERT INTO public."${t}" (zktime_id, username, device_time, user_id)
         SELECT v.z, v.n, v.t, v.u FROM unnest($1::int[], $2::text[], $3::timestamp[], $4::int[]) AS v(z, n, t, u)
          WHERE NOT EXISTS (SELECT 1 FROM public."${t}" x WHERE x.zktime_id = v.z AND x.device_time = v.t)`,
        [b.z, b.n, b.t, b.u])
      if (r.rowCount) { added += r.rowCount; days.push(t.replace(/_/g, "-")) }
    }
    const unknownIds = [...unknown].sort((a, b) => a - b)
    const partialMsg = partial ? `lecture incomplète : ${raw.list.length} pointages lus sur ${expected} (nouvel essai au prochain cycle)` : null
    await pool.query(
      `UPDATE public.pointeuses SET last_sync_at = NOW(), last_ok_at = CASE WHEN $8::text IS NULL THEN NOW() ELSE last_ok_at END,
              last_error = $8, last_read = $2, last_added = $3,
              last_punch_at = $4, unknown_ids = $5, users_count = COALESCE($6, users_count), logs_count = COALESCE($7, logs_count)
        WHERE id = $1`,
      [d.id, raw.list.length, added, newest ? localStamp(new Date(newest)) : null, unknownIds.length ? unknownIds.slice(0, 50).join(",") : null,
        raw.info?.userCounts ?? null, raw.info?.logCounts ?? null, partialMsg])
    return { ...base, ok: !partialMsg, ...(partialMsg ? { error: partialMsg } : {}), read: raw.list.length, added, unknownIds, days, ms: Date.now() - started }
  } catch (e) {
    const error = errText(e)
    await pool.query(`UPDATE public.pointeuses SET last_sync_at = NOW(), last_error = $2 WHERE id = $1`, [d.id, error]).catch(() => { })
    return { ...base, ok: false, error, ms: Date.now() - started }
  }
}

/** Recalcule présences / retards / absences / paie des jours qui ont reçu de nouveaux pointages. */
async function recompute(days: string[]) {
  if (!days.length) return
  if (!process.env.MACHINE_API_KEY) process.env.MACHINE_API_KEY = randomBytes(32).toString("hex")
  const url = `http://127.0.0.1:${process.env.PORT || 3000}/api/graphql`
  const call = async (query: string, variables: Record<string, string>) => {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", "x-machine-key": process.env.MACHINE_API_KEY! },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(120_000),
    })
    const body: any = await res.json().catch(() => ({}))
    if (!res.ok || body.errors?.length) throw new Error(body.errors?.[0]?.message || `HTTP ${res.status}`)
  }
  const sorted = [...new Set(days)].sort()
  for (const month of [...new Set(sorted.map((d) => d.slice(0, 7).replace("-", "_")))]) {
    await call(`mutation($m: String!) { initPayrollMonth(month: $m) }`, { m: month }).catch(() => { })
  }
  for (const day of sorted) await call(`mutation($d: String) { syncAttendance(date: $d) }`, { d: day })
  state.lastRecompute = new Date().toISOString()
}

/** Toutes les pointeuses actives (ou une seule), puis le recalcul des jours touchés. */
export async function syncAll(onlyId?: number): Promise<{ results: SyncResult[]; skipped?: string }> {
  await ensurePointeuseTables()
  const client = await pool.connect()
  let locked = false
  try {
    locked = (await client.query(`SELECT pg_try_advisory_lock($1) AS ok`, [LOCK_KEY])).rows[0].ok
    if (!locked) return { results: [], skipped: "Une synchronisation est déjà en cours." }
    state.running = true
    const cfg = await getConfig()
    const devices = (await pool.query(
      `SELECT * FROM public.pointeuses WHERE ${onlyId ? "id = $1" : "enabled = TRUE"} ORDER BY id`, onlyId ? [onlyId] : [])).rows
    const staff = new Map<number, { id: number; username: string }>()
    for (const u of (await pool.query(`SELECT id, username, zktime_id FROM public.users WHERE zktime_id IS NOT NULL`)).rows) {
      staff.set(Number(u.zktime_id), { id: u.id, username: u.username || "" })
    }
    const results: SyncResult[] = []
    for (const d of devices) results.push(await syncDevice(d, cfg, staff)) // l'une après l'autre
    // Les jours à recalculer restent en attente tant que le recalcul n'a pas réussi.
    for (const d of results.flatMap((r) => r.days)) state.pendingDays.add(d)
    if (state.pendingDays.size) {
      const days = [...state.pendingDays]
      try {
        await recompute(days)
        for (const d of days) state.pendingDays.delete(d)
        state.recomputeError = null
      } catch (e) {
        state.recomputeError = errText(e)
        console.error("[pointeuses] recalcul des présences :", state.recomputeError)
      }
    }
    state.lastRunAt = new Date().toISOString()
    if (!onlyId) state.lastResults = results
    return { results }
  } finally {
    state.running = false
    if (locked) await client.query(`SELECT pg_advisory_unlock($1)`, [LOCK_KEY]).catch(() => { })
    client.release()
  }
}

// ---------------------------------------------------------- boucle automatique
function schedule(delayMs: number) {
  if (!state.started) return
  if (state.timer) clearTimeout(state.timer)
  state.timer = setTimeout(tick, delayMs)
  state.timer.unref?.()
}
async function tick() {
  let next = DEFAULT_CONFIG.intervalSeconds
  try {
    const cfg = await getConfig()
    next = cfg.intervalSeconds
    if (cfg.auto) {
      const { results } = await syncAll()
      const added = results.reduce((s, r) => s + r.added, 0)
      if (added) console.log(`[pointeuses] ${added} nouveau(x) pointage(s) enregistré(s)`)
    }
  } catch (e) {
    console.error("[pointeuses] synchronisation :", errText(e))
  }
  schedule(next * 1000)
}

/** Lancée une fois au démarrage du serveur (instrumentation.ts). */
export function startPointeuseSync() {
  if (state.started || process.env.POINTEUSES_SYNC === "0") return
  state.started = true
  schedule(20_000) // laisse le serveur démarrer avant la première lecture
}

export function syncStatus() {
  return {
    started: state.started, running: state.running, lastRunAt: state.lastRunAt, lastRecompute: state.lastRecompute,
    recomputeError: state.recomputeError, pendingDays: [...state.pendingDays].sort(), lastResults: state.lastResults,
  }
}

// ------------------------------------------------- employés enregistrés dans les pointeuses
export type DeviceUser = {
  zktId: number | null      // numéro de l'employé dans la pointeuse (Ac-No) = users.zktime_id
  rawId: string
  name: string               // nom retenu (celui de la première pointeuse qui en a un)
  names: string[]            // noms différents trouvés sur les pointeuses
  devices: string[]          // pointeuses où l'employé est enregistré
  status: "new" | "link" | "exists" | "conflict" | "invalid"
  user?: { id: number; username: string } // employé de la plateforme concerné (exists / link)
}

const normName = (a: string) => a.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim().toLowerCase()
const sameName = (a: string, b: string) => normName(a) === normName(b)
/** Même nom, ou nom coupé (certaines pointeuses ne gardent que 8 caractères) : « Test Alp » = « Test Alpha ». */
const sameOrCut = (a: string, b: string) => {
  const x = normName(a), y = normName(b)
  if (x === y) return true
  const [short, long] = x.length < y.length ? [x, y] : [y, x]
  return short.length >= 6 && long.startsWith(short)
}

/**
 * Lit la liste des employés de chaque pointeuse active, sans rien écrire.
 *  new      inconnu de la plateforme : sera créé avec son numéro
 *  link     un employé du même nom existe sans numéro : le numéro lui sera donné
 *  exists   déjà lié à ce numéro
 *  conflict le même numéro porte des noms différents selon la pointeuse : à vérifier
 *  invalid  numéro non numérique : ignoré
 */
const GET_USERS = Buffer.from([0x01, 0x09, 0x00, 0x05, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00])
/**
 * Liste des employés d'une pointeuse. En TCP, lecture directe : la bibliothèque rend sans erreur une liste
 * tronquée quand un paquet manque, et ne connaît que le format 72 octets (certains modèles utilisent 28).
 */
async function readUsersFrom(zk: any): Promise<{ userId: string; name: string | null }[]> {
  if (zk.connectionType !== "tcp" || !zk.ztcp?.readWithBuffer) {
    const r = await zk.getUsers()
    const list: any[] = Array.isArray(r) ? r : Array.isArray(r?.data) ? r.data : []
    return list.map((u) => ({ userId: text(u.userId ?? u.user_id ?? u.uid) || "", name: text(u.name) }))
  }
  await zk.ztcp.freeData().catch(() => { })
  const r = await zk.ztcp.readWithBuffer(GET_USERS)
  await zk.ztcp.freeData().catch(() => { })
  const data: Buffer = r?.data instanceof Buffer ? r.data : Buffer.alloc(0)
  if (data.length < 4) { if (r?.err) throw r.err; return [] }
  const declared = data.readUInt32LE(0)
  const body = data.subarray(4, 4 + Math.min(declared || data.length - 4, data.length - 4))
  const size = body.length % 72 === 0 ? 72 : body.length % 28 === 0 ? 28 : declared && declared % 28 === 0 && declared % 72 !== 0 ? 28 : 72
  const ascii = (b: Buffer) => b.toString("latin1").split("\0")[0].trim()
  const out: { userId: string; name: string | null }[] = []
  for (let o = 0; o + size <= body.length; o += size) {
    const rec = body.subarray(o, o + size)
    if (size === 72) out.push({ userId: ascii(rec.subarray(48, 57)), name: ascii(rec.subarray(11, 35)) || null })
    else out.push({ userId: String(rec.readUInt32LE(24)), name: ascii(rec.subarray(8, 16)) || null })
  }
  return out
}

export async function readDeviceUsers() {
  await ensurePointeuseTables()
  const devices = (await pool.query(`SELECT * FROM public.pointeuses WHERE enabled = TRUE ORDER BY id`)).rows
  const report: { id: number; name: string; ok: boolean; count: number; error?: string }[] = []
  const byId = new Map<string, { rawId: string; names: string[]; devices: string[] }>()
  for (const d of devices) {
    try {
      if (!(await tcpOpen(d.ip, d.port, 3000)) && !(await udpReplies([d.ip], d.port, 3000)).size) {
        throw new Error(`pointeuse injoignable sur ${d.ip}:${d.port}`)
      }
      // Jusqu'à 3 lectures : on garde la plus complète, et on compare au nombre annoncé par la pointeuse.
      let list: any[] = [], expected: number | null = null, lastErr: any = null
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const r = await withDevice(d.ip, d.port, 20_000, async (zk) => {
            const info = await zk.getInfo().catch(() => null)
            return { expected: Number.isInteger(info?.userCounts) ? info.userCounts : null, users: await readUsersFrom(zk) }
          })
          if (r.expected != null) expected = r.expected
          if (r.users.length > list.length) list = r.users
          if (expected != null ? list.length >= expected : list.length > 0) break
        } catch (e) { lastErr = e }
      }
      if (!list.length && lastErr) throw lastErr
      for (const u of list) {
        const rawId = text(u.userId ?? u.user_id ?? u.uid) || ""
        if (!rawId) continue
        const e = byId.get(rawId) ?? { rawId, names: [], devices: [] }
        const nm = text(u.name)
        if (nm) {
          const i = e.names.findIndex((x) => sameOrCut(x, nm))
          if (i < 0) e.names.push(nm)
          else if (nm.length > e.names[i].length) e.names[i] = nm // on garde le nom complet
        }
        if (!e.devices.includes(d.name)) e.devices.push(d.name)
        byId.set(rawId, e)
      }
      const partial = expected != null && list.length < expected
      report.push({
        id: d.id, name: d.name, ok: !partial, count: list.length,
        ...(partial ? { error: `lecture incomplète : ${list.length} employés lus sur ${expected} (relancez « Récupérer les employés »)` } : {}),
      })
    } catch (e) {
      report.push({ id: d.id, name: d.name, ok: false, count: 0, error: errText(e) })
    }
  }

  const rows = (await pool.query(`SELECT id, username, zktime_id FROM public.users`)).rows
  const byZk = new Map<number, { id: number; username: string }>()
  for (const r of rows) if (r.zktime_id != null) byZk.set(Number(r.zktime_id), { id: r.id, username: r.username })
  const users: DeviceUser[] = []
  for (const e of byId.values()) {
    const n = /^\d{1,9}$/.test(e.rawId) ? Number(e.rawId) : NaN
    const zktId = Number.isInteger(n) && n > 0 ? n : null
    const name = e.names[0] || `Employé ${e.rawId}`
    const base = { zktId, rawId: e.rawId, name, names: e.names, devices: e.devices }
    if (zktId === null) { users.push({ ...base, status: "invalid" }); continue }
    const linked = byZk.get(zktId)
    if (linked) { users.push({ ...base, status: "exists", user: linked }); continue }
    if (e.names.length > 1) { users.push({ ...base, status: "conflict" }); continue }
    const homonyms = rows.filter((r) => r.zktime_id == null && sameName(r.username || "", name))
    if (homonyms.length === 1) users.push({ ...base, status: "link", user: { id: homonyms[0].id, username: homonyms[0].username } })
    else users.push({ ...base, status: "new" })
  }
  users.sort((a, b) => (a.zktId ?? 1e12) - (b.zktId ?? 1e12) || a.rawId.localeCompare(b.rawId))
  return { devices: report, users }
}

/**
 * Enregistre les employés choisis : création (rôle « user », actif) avec leur numéro de pointeuse,
 * ou numéro donné à l'employé du même nom. Un numéro déjà utilisé n'est jamais donné une seconde fois.
 * Ensuite l'historique des pointeuses est relu pour enregistrer leurs empreintes.
 */
/** Département = nom de la pointeuse où l'employé est enregistré (s'il n'est que sur une seule).
 *  On ne remplit que les départements vides : un département choisi à la main est gardé. */
export function deviceDepartment(u: { devices: string[] }) {
  return u.devices.length === 1 ? u.devices[0].trim().slice(0, 100) || null : null
}

export async function fillDepartments(users: DeviceUser[]) {
  let filled = 0
  for (const u of users) {
    const dep = deviceDepartment(u)
    if (!dep || !u.zktId || !u.user) continue
    const r = await pool.query(
      `UPDATE public.users SET "département" = $1 WHERE id = $2 AND zktime_id = $3 AND COALESCE(TRIM("département"), '') = ''`,
      [dep, u.user.id, u.zktId])
    filled += r.rowCount || 0
  }
  return filled
}

export async function importDeviceUsers(items: { zktId: number; name: string; linkUserId?: number | null; department?: string | null }[]) {
  await ensurePointeuseTables()
  const client = await pool.connect()
  let created = 0, linked = 0
  const skipped: { zktId: number; reason: string }[] = []
  try {
    await client.query("BEGIN")
    await client.query(`LOCK TABLE public.users IN SHARE ROW EXCLUSIVE MODE`)
    const seen = new Set<number>()
    for (const it of items) {
      const zk = Number(it.zktId)
      const name = String(it.name || "").replace(/\s+/g, " ").trim().slice(0, 100) || `Employé ${zk}`
      const dep = String(it.department || "").trim().slice(0, 100) || null
      if (!Number.isInteger(zk) || zk <= 0 || zk > 999_999_999) { skipped.push({ zktId: zk, reason: "numéro invalide" }); continue }
      if (seen.has(zk)) { skipped.push({ zktId: zk, reason: "en double dans la liste" }); continue }
      seen.add(zk)
      const taken = await client.query(`SELECT username FROM public.users WHERE zktime_id = $1 LIMIT 1`, [zk])
      if (taken.rowCount) { skipped.push({ zktId: zk, reason: `déjà utilisé par ${taken.rows[0].username}` }); continue }
      if (it.linkUserId) {
        const r = await client.query(
          `UPDATE public.users SET zktime_id = $1, "département" = COALESCE(NULLIF(TRIM("département"), ''), $3) WHERE id = $2 AND zktime_id IS NULL`,
          [zk, Number(it.linkUserId), dep])
        if (r.rowCount) { linked++; continue }
      }
      await client.query(
        `INSERT INTO public.users (username, role, status, zktime_id, is_blocked, "département") VALUES ($1, 'user', 'Active', $2, FALSE, $3)`,
        [name, zk, dep])
      created++
    }
    await client.query("COMMIT")
  } catch (e) {
    await client.query("ROLLBACK").catch(() => { })
    throw e
  } finally {
    client.release()
  }
  if (created + linked > 0) {
    // Les empreintes de ces employés étaient ignorées : on relit l'historique (sans doublon).
    await pool.query(`UPDATE public.pointeuses SET last_punch_at = NULL`)
    setTimeout(() => { syncAll().catch((e) => console.error("[pointeuses] relecture après import :", errText(e))) }, 500)
  }
  return { created, linked, skipped }
}
