import { createPublicKey, verify } from "node:crypto"
import { LICENSE_PUBLIC_KEY_PEM } from "./license-public-key"
import { PAID_MODULE_KEYS } from "./modules"

/**
 * MODULE FILES (.axmod)
 *
 * A module file is a small JSON document signed by AxiomTech with an Ed25519
 * private key that never leaves AxiomTech. The app only holds the public key,
 * so it can check a file but nobody can forge one.
 *
 *   { "format": "axmod/1", "payload": "<base64 JSON>", "signature": "<base64>" }
 *
 * payload = { licenseId, client, installationId, modules[], issuedAt, expiresAt, maxEmployees }
 */

export interface LicensePayload {
  licenseId: string
  client: string
  /** Installation this file is bound to, or "*" for any installation. */
  installationId: string
  modules: string[]
  issuedAt: string
  /** ISO date, or null for a perpetual licence. */
  expiresAt: string | null
  /** Maximum number of employees covered, or null for unlimited. */
  maxEmployees: number | null
}

export interface VerifiedLicense {
  payload: LicensePayload
  payloadB64: string
  signature: string
}

export class LicenseError extends Error { }

export const verifyModuleFile = (content: string, installationId: string): VerifiedLicense => {
  let doc: any
  try { doc = JSON.parse(content) } catch { throw new LicenseError("Fichier illisible : ce n'est pas un fichier module AxiomTech (.axmod).") }
  if (!doc || doc.format !== "axmod/1" || typeof doc.payload !== "string" || typeof doc.signature !== "string") {
    throw new LicenseError("Format de fichier module non reconnu.")
  }

  let ok = false
  try {
    ok = verify(null, Buffer.from(doc.payload, "base64"), createPublicKey(LICENSE_PUBLIC_KEY_PEM), Buffer.from(doc.signature, "base64"))
  } catch { ok = false }
  if (!ok) throw new LicenseError("Signature invalide : ce fichier n'a pas été émis par AxiomTech ou a été modifié.")

  let payload: LicensePayload
  try { payload = JSON.parse(Buffer.from(doc.payload, "base64").toString("utf8")) } catch { throw new LicenseError("Contenu du fichier module illisible.") }

  if (!payload.licenseId || !Array.isArray(payload.modules) || payload.modules.length === 0) {
    throw new LicenseError("Fichier module incomplet.")
  }
  if (payload.installationId !== "*" && payload.installationId !== installationId) {
    throw new LicenseError("Ce fichier module a été émis pour une autre installation.")
  }
  if (payload.expiresAt && new Date(payload.expiresAt).getTime() < Date.now()) {
    throw new LicenseError(`Ce fichier module a expiré le ${new Date(payload.expiresAt).toLocaleDateString("fr-FR")}.`)
  }
  const unknown = payload.modules.filter((m) => !PAID_MODULE_KEYS.includes(m))
  if (unknown.length === payload.modules.length) {
    throw new LicenseError(`Module(s) inconnu(s) : ${unknown.join(", ")}. Mettez l'application à jour puis réessayez.`)
  }
  return { payload, payloadB64: doc.payload, signature: doc.signature }
}
