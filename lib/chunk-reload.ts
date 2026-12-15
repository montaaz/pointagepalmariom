/**
 * Après une mise à jour, un téléphone resté ouvert sur l'ancienne version peut demander un fichier
 * de page qui n'existe plus. Au lieu d'un écran « Application error », la page est rechargée une
 * fois (pas plus d'une fois toutes les 20 secondes, pour ne jamais boucler).
 */
const KEY = "palmarium_chunk_reload"

export function isChunkError(e: unknown) {
  const msg = String((e as any)?.message || (e as any)?.reason?.message || e || "")
  const name = String((e as any)?.name || (e as any)?.reason?.name || "")
  return name === "ChunkLoadError" || /Loading (CSS )?chunk [\w-]+ failed|ChunkLoadError|Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Failed to load chunk|_next\/static\/chunks/i.test(msg)
}

/** Recharge la page si ce n'est pas déjà fait il y a moins de 20 s. Renvoie true si elle recharge. */
export function reloadOnce() {
  try {
    const last = Number(sessionStorage.getItem(KEY) || 0)
    if (Date.now() - last < 20_000) return false
    sessionStorage.setItem(KEY, String(Date.now()))
  } catch { /* stockage indisponible : on recharge quand même une fois */ }
  window.location.reload()
  return true
}
