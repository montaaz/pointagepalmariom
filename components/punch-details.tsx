"use client"

/**
 * Every fingerprint of a day, shown on demand (arrow down / up), with the time worked
 * counted entry → exit by entry → exit. Used by Présences, the dashboard and the Fiche de Présence.
 */
import { Fragment, type ReactNode } from "react"
import { passList, fmtMins } from "@/lib/punch-time"


/** Entry/exit pairs of a day when its fingerprints pair up into more than one passage (4, 6 or 8 fingerprints); null otherwise. */
export function dayPasses(p: { punches?: any; clockIn?: any; clockOut?: any; p1_in?: any }) {
  if (!p || p.p1_in) return null
  const list = passList(p.punches)
  if (!list) return null
  // A day corrected by hand keeps its own entry and exit: the fingerprints no longer describe it.
  const last = list[list.length - 1], end = String(p.clockOut || "").slice(0, 5)
  if (String(p.clockIn || "").slice(0, 5) !== list[0].in) return null
  if (/^\d/.test(end) && end !== (last.out || last.in)) return null
  return list
}

/** Number of « Entrée / Sortie » column groups a list needs (1 = the usual two columns). */
export const passColumns = (list: any[]) => Math.max(1, ...(list || []).map(p => dayPasses(p)?.length || 1))

export function PassHead({ cols, showDur, className }: { cols: number; showDur: boolean; className: string }) {
  return <>{Array.from({ length: cols }, (_, i) => (
    <Fragment key={i}>
      <th className={className}>Entrée {i + 1}</th>
      <th className={className}>Sortie {i + 1}</th>
      {showDur && <th className={className}>Durée {i + 1}</th>}
    </Fragment>
  ))}</>
}

export function PassCells({ cols, showDur, passes, first, second, total, className, timeClass }: {
  cols: number; showDur: boolean; passes: { in: string; out: string; mins: number }[] | null
  first: ReactNode; second: ReactNode; total?: string; className: string; timeClass: string
}) {
  const dash = <span className="text-[#4d665d]/40">-</span>
  return <>{Array.from({ length: cols }, (_, i) => {
    const x = passes ? passes[i] : null
    return (
      <Fragment key={i}>
        <td className={className}>{x ? <div className={timeClass}>{x.in}</div> : i === 0 && !passes ? first : dash}</td>
        <td className={className}>{x ? (x.out ? <div className={timeClass}>{x.out}</div> : dash) : i === 0 && !passes ? second : dash}</td>
        {showDur && <td className={className}>{x ? (x.mins >= 0 ? <span className="whitespace-nowrap text-sm font-bold text-[#1f6f54]">{fmtMins(x.mins)}</span> : dash) : i === 0 && !passes && total ? <span className="whitespace-nowrap text-sm font-bold text-[#1f6f54]">{total}</span> : dash}</td>}
      </Fragment>
    )
  })}</>
}

/** Phone cards: one line per passage, always visible. */
export function PassList({ passes, showDur }: { passes: { in: string; out: string; mins: number }[]; showDur: boolean }) {
  return (
    <div className="overflow-hidden rounded-xl border border-[#b9cfc4]/40 bg-white text-center text-xs">
      <div className={`grid ${showDur ? "grid-cols-3" : "grid-cols-2"} bg-[#f4f8f5] text-[8px] font-black uppercase tracking-widest text-[#1f6f54]/60`}>
        <span className="p-1.5">Entrée</span><span className="p-1.5">Sortie</span>{showDur && <span className="p-1.5">Durée</span>}
      </div>
      {passes.map((x, i) => (
        <div key={i} className={`grid ${showDur ? "grid-cols-3" : "grid-cols-2"} border-t border-[#b9cfc4]/30`}>
          <span className="p-1.5 font-mono font-black text-[#12332a]"><span className="mr-1 font-sans text-[8px] text-[#4d665d]">{i + 1}</span>{x.in}</span>
          <span className="p-1.5 font-mono font-black text-[#12332a]">{x.out || "-"}</span>
          {showDur && <span className="p-1.5 font-bold text-[#1f6f54]">{x.mins >= 0 ? fmtMins(x.mins) : "-"}</span>}
        </div>
      ))}
    </div>
  )
}
