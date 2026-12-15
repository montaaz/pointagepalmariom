"use client"
/**
 * Animation commune des fenêtres (Dialog, AlertDialog) :
 *  - à l'ouverture, la fenêtre part de l'endroit où l'on vient de cliquer (--fx / --fy) ;
 *  - sur téléphone (feuille du bas), on peut la faire glisser vers le bas pour la fermer.
 * Les animations elles-mêmes sont dans app/globals.css (« Fenêtres : animation »).
 */
import * as React from "react"

let last = { x: 0, y: 0, t: 0 }
if (typeof window !== "undefined") {
  window.addEventListener("pointerdown", (e) => { last = { x: e.clientX, y: e.clientY, t: performance.now() } }, { capture: true, passive: true })
}

/** Décalage entre le dernier clic (s'il est récent) et le centre de l'écran. */
export function originVars(): React.CSSProperties {
  if (typeof window === "undefined" || performance.now() - last.t > 1500) return {}
  const fx = Math.round((last.x - window.innerWidth / 2) * 0.55)
  const fy = Math.round((last.y - window.innerHeight / 2) * 0.55)
  return { ["--fx" as any]: `${fx}px`, ["--fy" as any]: `${fy}px` }
}

const isSheet = () => typeof window !== "undefined" && window.matchMedia("(max-width: 639px)").matches

/** Glisser vers le bas pour fermer une feuille (téléphone). Ferme avec la touche Échap simulée,
 *  que Radix écoute déjà : aucune logique d'état à recopier dans chaque fenêtre. */
export function useSheetDrag() {
  const ref = React.useRef<HTMLDivElement | null>(null)
  const drag = React.useRef<{ y0: number; dy: number; on: boolean } | null>(null)

  const onTouchStart = React.useCallback((e: React.TouchEvent) => {
    const el = ref.current
    if (!el || !isSheet() || el.classList.contains("bg-transparent")) return
    // Seulement depuis le haut de la feuille, ou quand son contenu est déjà en haut.
    const fromTop = e.touches[0].clientY - el.getBoundingClientRect().top < 56
    if (!fromTop && el.scrollTop > 0) return
    drag.current = { y0: e.touches[0].clientY, dy: 0, on: fromTop }
  }, [])

  const onTouchMove = React.useCallback((e: React.TouchEvent) => {
    const d = drag.current, el = ref.current
    if (!d || !el) return
    d.dy = Math.max(0, e.touches[0].clientY - d.y0)
    if (!d.on && d.dy > 8 && el.scrollTop <= 0) d.on = true
    if (!d.on) return
    el.style.transition = "none"
    el.style.transform = `translateY(${d.dy}px)`
  }, [])

  const onTouchEnd = React.useCallback(() => {
    const d = drag.current, el = ref.current
    drag.current = null
    if (!d || !el || !d.on) return
    el.style.transition = "transform .28s cubic-bezier(.2,.8,.2,1)"
    if (d.dy > Math.min(140, el.offsetHeight * 0.25)) {
      el.style.transform = `translateY(${el.offsetHeight}px)`
      setTimeout(() => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })), 180)
    } else {
      el.style.transform = ""
    }
    setTimeout(() => { if (el) el.style.transition = "" }, 300)
  }, [])

  return { ref, handlers: { onTouchStart, onTouchMove, onTouchEnd, onTouchCancel: onTouchEnd } }
}

/** Fusionne une ref locale et celle passée par l'appelant. */
export function mergeRefs<T>(...refs: (React.Ref<T> | undefined)[]) {
  return (v: T) => {
    for (const r of refs) {
      if (typeof r === "function") r(v)
      else if (r && typeof r === "object") (r as React.MutableRefObject<T>).current = v
    }
  }
}
