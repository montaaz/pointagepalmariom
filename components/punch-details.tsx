"use client"

/**
 * Every fingerprint of a day, shown on demand (arrow down / up), with the time worked
 * counted entry → exit by entry → exit. Used by Présences, the dashboard and the Fiche de Présence.
 */
import { ChevronDown, ChevronUp, LogIn, LogOut, Fingerprint } from "lucide-react"
import { passages, punchSessions, parsePunches, fmtMins } from "@/lib/punch-time"

/** true when the day has more than two fingerprints (after the double taps are merged). */
export const hasManyPunches = (punches: any) => passages(parsePunches(punches)).length > 2

export function PunchToggle({ punches, open, onToggle }: { punches: any; open: boolean; onToggle: () => void }) {
  const n = passages(parsePunches(punches)).length
  if (n <= 2) return null
  return (
    <button type="button" onClick={(e) => { e.stopPropagation(); onToggle() }} aria-expanded={open}
      title={open ? "Masquer les pointages" : `Voir les ${n} pointages du jour`}
      className="print:hidden inline-flex items-center gap-1 rounded-full border border-[#1f6f54]/40 bg-white px-2 py-0.5 text-[10px] font-black text-[#1f6f54] shadow-sm transition hover:bg-[#1f6f54] hover:text-white">
      {n}{open ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
    </button>
  )
}

export function PunchDetails({ punches }: { punches: any }) {
  const list = passages(parsePunches(punches))
  const { sessions, paired } = punchSessions(parsePunches(punches))
  const total = sessions.reduce((s, x) => s + x.mins, 0)
  return (
    <div className="rounded-2xl border border-[#b9cfc4] bg-[#f4f8f5] p-3 text-left not-italic">
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-widest text-[#1f6f54]"><Fingerprint className="h-3.5 w-3.5" />{list.length} pointages</span>
        {list.map((p, i) => {
          const isIn = i % 2 === 0
          return (
            <span key={`${p.time}-${i}`} className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 font-mono text-xs font-black ${!paired ? "border-[#b9cfc4] bg-white text-[#12332a]" : isIn ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-blue-200 bg-blue-50 text-blue-800"}`}>
              {paired && (isIn ? <LogIn className="h-3 w-3" /> : <LogOut className="h-3 w-3" />)}{p.time}
            </span>
          )
        })}
      </div>
      {paired ? (
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#12332a]">
          {sessions.map((s, i) => <span key={i} className="font-mono"><b>{s.in}</b> → <b>{s.out}</b> <span className="text-[#1f6f54]">· {fmtMins(s.mins)}</span></span>)}
          <span className="rounded-full bg-[#1f6f54] px-2.5 py-0.5 font-black text-white">Travail : {fmtMins(total)}</span>
        </div>
      ) : (
        <p className="mt-2 text-xs text-[#4d665d]">Nombre impair de pointages : il en manque un, le temps est compté du premier au dernier ({fmtMins(total)}).</p>
      )}
    </div>
  )
}
