/**
 * POINTEUSES ZKTeco — administration (page /pointeuses). Réservé à l'administrateur.
 *   GET                         liste, état de la synchronisation, réglages
 *   POST { action: "scan", range? }                  recherche sur le réseau local
 *   POST { action: "add", name?, ip, port? }         ajoute une pointeuse
 *   POST { action: "update", id, name?, ip?, port?, enabled?, reimport? }
 *   POST { action: "delete", id }
 *   POST { action: "test", id }                      connexion + informations de la pointeuse
 *   POST { action: "sync", id? }                     lecture immédiate (une ou toutes)
 *   POST { action: "config", auto?, intervalSeconds?, historyDays? }
 *   POST { action: "users" }                         lit les employés enregistrés dans les pointeuses
 *   POST { action: "importUsers", users: [{ zktId, name, linkUserId?, department? }] }  les enregistre dans la plateforme
 */
import { NextRequest, NextResponse } from "next/server"
import { currentAdmin, ensureEspaceTables, sameOrigin } from "@/lib/espace"
import {
  addPointeuse, deletePointeuse, fillDepartments, getConfig, importDeviceUsers, readDeviceUsers, listPointeuses, localRanges, saveConfig, scanNetwork, syncAll,
  syncStatus, testPointeuse, updatePointeuse,
} from "@/lib/pointeuses"

export const dynamic = "force-dynamic"
export const maxDuration = 300
const json = (body: any, status = 200) => NextResponse.json(body, { status, headers: { "cache-control": "no-store" } })
const fail = (message: string, status = 400) => json({ ok: false, message }, status)

async function admin() {
  await ensureEspaceTables()
  const a = await currentAdmin()
  if (!a) return { error: fail("Reconnectez-vous pour ouvrir cette page.", 401) }
  if (a.role !== "admin") return { error: fail("Page réservée à l'administrateur.", 403) }
  return { admin: a }
}

export async function GET() {
  const a = await admin()
  if (a.error) return a.error
  try {
    const [devices, config] = await Promise.all([listPointeuses(), getConfig()])
    return json({ ok: true, devices, config, status: syncStatus(), localRanges: localRanges() })
  } catch (e: any) {
    return fail(e?.message || "Erreur serveur.", 500)
  }
}

export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return fail("Requête refusée.", 403)
  const a = await admin()
  if (a.error) return a.error
  let body: any = {}
  try { body = await req.json() } catch { }
  const id = Number(body.id)
  try {
    switch (body.action) {
      case "scan":
        return json({ ok: true, ...(await scanNetwork(typeof body.range === "string" ? body.range : undefined)) })
      case "add":
        return json({ ok: true, device: await addPointeuse({ name: body.name, ip: body.ip, port: body.port }) })
      case "update":
        if (!Number.isInteger(id)) return fail("Pointeuse inconnue.")
        return json({ ok: true, device: await updatePointeuse(id, body) })
      case "delete":
        if (!Number.isInteger(id)) return fail("Pointeuse inconnue.")
        await deletePointeuse(id)
        return json({ ok: true })
      case "test":
        if (!Number.isInteger(id)) return fail("Pointeuse inconnue.")
        try { return json({ ok: true, info: await testPointeuse(id) }) } catch (e: any) {
          return fail(`Connexion impossible : ${e?.err?.message || e?.message || e}`, 502)
        }
      case "sync": {
        const r = await syncAll(Number.isInteger(id) && id > 0 ? id : undefined)
        if (r.skipped) return fail(r.skipped, 409)
        return json({ ok: true, results: r.results, status: syncStatus() })
      }
      case "config":
        return json({ ok: true, config: await saveConfig(body) })
      case "users": {
        // Lecture des pointeuses ; les employés déjà enregistrés sans département reçoivent
        // le nom de leur pointeuse (Technique, Administration…).
        const r = await readDeviceUsers()
        const departmentsFilled = await fillDepartments(r.users.filter((u) => u.status === "exists"))
        return json({ ok: true, ...r, departmentsFilled })
      }
      case "importUsers": {
        const list = Array.isArray(body.users) ? body.users.slice(0, 5000) : []
        if (!list.length) return fail("Aucun employé choisi.")
        return json({ ok: true, ...(await importDeviceUsers(list)) })
      }
      default:
        return fail("Action inconnue.")
    }
  } catch (e: any) {
    return fail(e?.message || "Erreur serveur.", 500)
  }
}
