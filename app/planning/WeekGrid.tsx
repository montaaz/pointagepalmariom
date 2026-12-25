"use client"

/**
 * PLANNING — the week as a grid that is edited like a spreadsheet.
 * Rows = employees, columns = the seven days. A cell is Jour, Nuit, Repos or its own hours.
 * Desktop: select cells (click, drag, Shift + arrows), then J / N / R, Suppr, Ctrl+C / Ctrl+V, Ctrl+Z.
 * Phone: one day at a time, three large buttons per employee.
 * Nothing is saved until « Enregistrer »; a week to come is applied on its Monday.
 */
import { matchPerson, usePeopleIndex } from "@/lib/people-search"
import { askConfirm } from "@/components/nice-dialogs"
import { NiceSelect } from "@/components/ui/nice-select"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { ChevronLeft, ChevronRight, Sun, Moon, Coffee, Clock, Undo2, Search, Download, Loader2, Save, X, Keyboard, CheckCircle2, ChevronDown, Plus, Users, AlertTriangle, Copy, Lock, Palmtree, HeartPulse } from "lucide-react"

type Day = { shift: string; in: string | null; out: string | null }
type Leave = { type: string; from: string; to: string; pending: boolean; hand?: boolean }
type Row = { userId: number; name: string; department: string; days: Record<string, Day>; planned: boolean; leave?: Record<string, Leave> }
type Preset = { in: string; out: string } | null
type Plan = { week: string; current: string; first?: string; last: string; posts?: { key: string; in: string; out: string; name: string }[]; rows: Row[]; presets: { jour: Preset; nuit: Preset } }
type Kind = "jour" | "nuit" | "repos" | "vide"
type Group = { key: string; team: string; post: string; rows: Row[] }
const WORK: Kind[] = ["jour", "nuit"]

const DAYS: [string, string, string][] = [["lun", "Lun", "Lundi"], ["mar", "Mar", "Mardi"], ["mer", "Mer", "Mercredi"], ["jeu", "Jeu", "Jeudi"], ["ven", "Ven", "Vendredi"], ["sam", "Sam", "Samedi"], ["dim", "Dim", "Dimanche"]]
const REPOS: Day = { shift: "Repos", in: null, out: null }
const plain = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
const kindOf = (d?: Day): Kind => {
  if (!d || !d.shift) return "vide"
  if (plain(d.shift) === "repos") return "repos"
  if (d.in) return d.in >= "12:00" ? "nuit" : "jour"
  return plain(d.shift) === "soir" ? "nuit" : "jour"
}
const text = (d?: Day) => (!d || !d.shift ? "—" : d.in && d.out ? `${d.in} – ${d.out}` : d.shift)
const same = (a?: Day, b?: Day) => (a?.shift || "") === (b?.shift || "") && (a?.in || null) === (b?.in || null) && (a?.out || null) === (b?.out || null)
const addDays = (day: string, n: number) => { const [y, m, d] = day.split("-").map(Number); const x = new Date(y, m - 1, d + n); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}` }
const dateOf = (day: string) => { const [y, m, d] = day.split("-").map(Number); return new Date(y, m - 1, d) }
const short = (day: string) => dateOf(day).toLocaleDateString("fr-FR", { day: "numeric", month: "short" })
const todayIso = () => { const t = new Date(); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}` }
const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((w) => w[0] || "").join("").toUpperCase()
const fr = (day: string) => day.split("-").reverse().join("/")
/** The validated leave of that person on that day, if any: he cannot be planned. */
const offOn = (r: Row, k: string) => (r.leave?.[k] && !r.leave[k].pending ? r.leave[k] : null)
const leaveLabel = (l: Leave) => `${l.type} du ${fr(l.from).slice(0, 5)} au ${fr(l.to).slice(0, 5)}`
const isWork = (d?: Day) => { const k = kindOf(d); return k === "jour" || k === "nuit" }
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/

const CSS = `
.pg{--g:#1f6f54;--ink:#10302a;--mut:#56706a;--line:#e3ece7;--top:0px;border:1px solid #c9dad1;border-radius:24px;background:#fff;box-shadow:0 1px 2px rgba(16,48,42,.05),0 24px 60px -40px rgba(16,48,42,.45);overflow:clip}
.pg *{box-sizing:border-box}
.pg button,.pg select,.pg input{font-family:inherit}
.pg-weeks{display:flex;align-items:stretch;gap:8px;padding:14px 16px;background:linear-gradient(135deg,#123a30,#1f6f54);border-radius:23px 23px 0 0}
.pg-nav{flex:none;display:grid;place-items:center;width:38px;border:1px solid rgba(255,255,255,.22);border-radius:14px;background:rgba(255,255,255,.08);color:#fff;cursor:pointer;transition:background .15s}
.pg-nav:hover:not(:disabled){background:rgba(255,255,255,.2)}.pg-nav:disabled{opacity:.3;cursor:not-allowed}
.pg-strip{flex:1;display:grid;grid-auto-flow:column;grid-auto-columns:1fr;gap:8px;min-width:0}
.pg-wtab{min-width:0;padding:9px 12px 10px;border:1px solid rgba(255,255,255,.16);border-radius:14px;background:rgba(255,255,255,.07);color:#fff;text-align:left;cursor:pointer;transition:background .15s,transform .1s}
.pg-wtab:hover{background:rgba(255,255,255,.16)}.pg-wtab:active{transform:scale(.98)}
.pg-wtab small{display:block;font-size:10.5px;font-weight:800;letter-spacing:.07em;text-transform:uppercase;color:#a9d6c3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pg-wtab b{display:block;margin-top:1px;font-size:14.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pg-wtab i{display:flex;align-items:center;gap:6px;margin-top:6px;font-style:normal;font-size:11px;font-weight:700;color:#d3ebe1;white-space:nowrap}
.pg-wtab u{flex:1;height:4px;border-radius:9px;background:rgba(255,255,255,.2);overflow:hidden;text-decoration:none}
.pg-wtab u s{display:block;height:100%;border-radius:9px;background:#ffd66b}
.pg-wtab.on{background:#fff;border-color:#fff;color:var(--ink);box-shadow:0 10px 24px -12px rgba(0,0,0,.5)}
.pg-wtab.on small{color:var(--g)}.pg-wtab.on i{color:var(--mut)}.pg-wtab.on u{background:#e3ece7}.pg-wtab.on u s{background:var(--g)}
.pg-top{display:flex;flex-wrap:wrap;align-items:center;gap:10px;padding:16px 18px 12px}
.pg-ttl{min-width:0;margin-right:auto}
.pg-ttl h2{margin:0;font-size:19px;font-weight:800;line-height:1.2;color:var(--ink)}
.pg-ttl p{margin:3px 0 0;font-size:12.5px;font-weight:600;color:var(--mut)}
.pg-tag{display:inline-block;margin-right:6px;padding:2px 9px;border-radius:999px;font-size:10.5px;font-weight:800}
.pg-tag.now{background:#e2f4ea;color:#17694b}.pg-tag.next{background:#e6f0fd;color:#1c5fa8}
.pg-search{position:relative;flex:0 1 230px}
.pg-search svg{position:absolute;left:11px;top:50%;transform:translateY(-50%);width:15px;height:15px;color:#6b8279}
.pg-search input,.pg-sel{width:100%;height:38px;border:1px solid #c9dad1;border-radius:12px;background:#fff;padding:0 12px 0 32px;font:inherit;font-size:13.5px;color:var(--ink);outline:none}
.pg-sel{width:auto;max-width:200px;padding:0 10px;font-weight:700;min-width:150px}
.pg-search input:focus,.pg-sel:focus,.pg-time:focus{border-color:var(--g);box-shadow:0 0 0 3px rgba(31,111,84,.15)}
.pg-btn{display:inline-flex;align-items:center;justify-content:center;gap:7px;height:38px;padding:0 13px;border:1px solid #c9dad1;border-radius:12px;background:#fff;color:var(--ink);font-size:13px;font-weight:800;cursor:pointer;white-space:nowrap;text-decoration:none;transition:background .15s,transform .1s}
.pg-btn:hover:not(:disabled){background:#eef5f1}.pg-btn:active:not(:disabled){transform:scale(.97)}.pg-btn:disabled{opacity:.4;cursor:not-allowed}
.pg-btn.pri{border-color:var(--g);background:var(--g);color:#fff}.pg-btn.pri:hover:not(:disabled){background:#185a44}
.pg-btn svg{width:15px;height:15px;flex:none}
.pg-stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;padding:0 18px 16px}
.pg-stat{display:flex;align-items:center;gap:11px;padding:11px 13px;border:1px solid var(--line);border-radius:16px;background:#fafcfb;min-width:0}
.pg-stat>span{flex:none;display:grid;place-items:center;width:36px;height:36px;border-radius:11px}
.pg-stat svg{width:17px;height:17px}
.pg-stat div{min-width:0;flex:1}
.pg-stat b{display:block;font-size:19px;line-height:1.1;color:var(--ink)}.pg-stat b em{font-style:normal;font-size:12.5px;font-weight:700;color:var(--mut)}
.pg-stat small{display:block;font-size:11.5px;font-weight:700;color:var(--mut);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pg-stat.all>span{background:#e2f4ea;color:#17694b}.pg-stat.jour>span{background:#ffeeb5;color:#7a5a06}.pg-stat.nuit>span{background:#2b3384;color:#fff}
.pg-stat.warn{border-color:#f3c6bf;background:#fff6f4}.pg-stat.warn>span{background:#fbdcd6;color:#a3271b}.pg-stat.ok>span{background:#e2f4ea;color:#17694b}
.pg-bar{height:4px;margin-top:5px;border-radius:9px;background:#e3ece7;overflow:hidden}.pg-bar s{display:block;height:100%;border-radius:9px;background:var(--g)}
.pg-msg{display:flex;align-items:flex-start;gap:9px;margin:0 18px 14px;padding:11px 14px;border-radius:12px;font-size:13.5px;font-weight:700}
.pg-msg svg{width:17px;height:17px;flex:none;margin-top:1px}
.pg-msg.ok{background:#e7f6ee;color:#17694b}.pg-msg.ko{background:#fdecea;color:#a3271b}
.pg-tools{display:flex;align-items:center;gap:7px;height:54px;padding:0 14px;border-top:1px solid var(--line);border-bottom:1px solid #c9dad1;background:#f6faf8;white-space:nowrap}
.pg.stick .pg-tools{position:sticky;top:var(--top);z-index:8}
.pg-tools>small{min-width:66px;font-size:12px;font-weight:800;color:var(--mut)}
.pg-set{display:inline-flex;align-items:center;gap:6px;height:36px;padding:0 11px;border:1px solid transparent;border-radius:10px;font-size:12.5px;font-weight:800;cursor:pointer;transition:transform .1s,filter .15s,opacity .15s}
.pg-set:hover:not(:disabled){filter:brightness(.95)}.pg-set:active:not(:disabled){transform:scale(.96)}.pg-set:disabled{opacity:.45;cursor:not-allowed}
.pg-set svg{width:14px;height:14px}.pg-set kbd{padding:0 5px;border-radius:5px;background:rgba(255,255,255,.55);font:inherit;font-size:10.5px}
.pg-set.jour{background:#ffe28a;color:#5a4100}.pg-set.nuit{background:#2b3384;color:#fff}.pg-set.nuit kbd{background:rgba(255,255,255,.2)}.pg-set.repos{background:#fff;border-color:#c9dad1;color:#43564e}.pg-set.repos kbd,.pg-set.other kbd{background:#eef3f0}.pg-set.other{background:#fff;border-color:#c9dad1;color:#14573f}.pg-set.conge{background:#7c3aed;color:#fff}.pg-set.mal{background:#2563eb;color:#fff}.pg-set.conge kbd,.pg-set.mal kbd{background:rgba(255,255,255,.22)}
.pg-sp{flex:1}
.pg-dirty{display:inline-flex;align-items:center;gap:7px;font-size:12.5px;font-weight:800;color:#a8401c}
.pg-dirty::before{content:"";width:9px;height:9px;border-radius:50%;background:#e2572b}
.pg-grid{outline:none}
.pg-table{border-collapse:separate;border-spacing:0;width:100%;table-layout:fixed;user-select:none}
.pg-table col.n{width:25%}.pg-table col.s{width:64px}
.pg-table th,.pg-table td{border-bottom:1px solid var(--line);border-right:1px solid var(--line)}
.pg-table tr>:last-child{border-right:0}
.pg-table thead th{padding:8px 4px 7px;background:#fff;font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.07em;color:#52695f;text-align:center;border-bottom:1px solid #c9dad1;cursor:pointer}
.pg.stick .pg-table thead th{position:sticky;top:calc(var(--top) + 54px);z-index:6}
.pg-table thead th:hover{background:#f1f7f4}
.pg-table thead th span{display:block;margin-top:1px;font-size:13px;font-weight:800;letter-spacing:0;text-transform:none;color:var(--ink)}
.pg-table thead th p{display:flex;justify-content:center;gap:5px;margin:5px 0 0;font-size:10.5px;letter-spacing:0;text-transform:none}
.pg-table thead th p i{display:inline-flex;align-items:center;gap:3px;padding:1px 6px;border-radius:999px;font-style:normal;font-weight:800}
.pg-table thead th p i svg{width:10px;height:10px}
.pg-table thead th p .j{background:#ffeeb5;color:#6b4d00}.pg-table thead th p .n{background:#e1e3fa;color:#2b3384}
.pg-table thead th.today{background:#e9f6ef;box-shadow:inset 0 3px 0 var(--g)}.pg-table thead th.today span{color:var(--g)}
.pg-table thead th.name{text-align:left;padding-left:16px;cursor:default}
.pg-name{padding:0 10px 0 14px;background:#fff;cursor:pointer}
.pg-name>div{display:flex;align-items:center;gap:10px;min-width:0}
.pg-av{flex:none;display:grid;place-items:center;width:30px;height:30px;border-radius:50%;background:#e6f1ec;color:#1f6f54;font-size:11px;font-weight:800}
.pg-name b{display:block;font-size:13.5px;font-weight:700;color:var(--ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pg-table tbody tr:hover .pg-name{background:#f3f8f5}
.pg-grp td{padding:0;background:#f6faf8;border-right:0}
.pg-grp button{display:flex;align-items:center;gap:9px;width:100%;padding:9px 14px;border:0;background:none;color:var(--ink);font-size:12.5px;font-weight:800;text-align:left;cursor:pointer}
.pg-grp button:hover{background:#edf4f0}
.pg-grp button>svg{width:15px;height:15px;color:#6b8279;transition:transform .15s}.pg-grp.shut button>svg{transform:rotate(-90deg)}
.pg-grp em{display:inline-flex;align-items:center;gap:5px;padding:3px 9px;border-radius:999px;font-style:normal;font-size:11.5px}
.pg-grp em svg{width:12px;height:12px}
.pg-grp em.jour{background:#ffe28a;color:#5a4100}.pg-grp em.nuit{background:#2b3384;color:#fff}.pg-grp em.repos{background:#e3e9e6;color:#43564e}
.pg-grp span{font-weight:700;color:var(--mut)}.pg-grp u{margin-left:auto;text-decoration:none;font-size:12px;font-weight:800;color:var(--g)}
.pg-cell{position:relative;padding:3px;cursor:cell;scroll-margin:130px 0 40px}
.pg-cell.today{background:#f3faf6}
.pg-v{display:flex;flex-direction:column;align-items:center;justify-content:center;height:42px;border-radius:9px;line-height:1.15;overflow:hidden;transition:background .12s}
.pg-v b{font-size:12.5px;font-weight:800}.pg-v small{font-size:10.5px;font-weight:700;white-space:nowrap}
.pg-v.jour{background:#ffe9a3;color:#553d00}.pg-v.jour small{color:#86650d}
.pg-v.nuit{background:#2b3384;color:#fff}.pg-v.nuit small{color:#c3c8f6}
.pg-v.repos{background:#f3f6f4;color:#9aa9a2}.pg-v.repos b{font-weight:700;font-size:12px}
.pg-v.vide{color:transparent}.pg-v.vide svg{width:15px;height:15px}
.pg-cell:hover .pg-v.vide{background:#f3f6f4;color:#8aa096}
.pg-cell:hover .pg-v.jour{background:#ffe085}.pg-cell:hover .pg-v.nuit{background:#232a70}.pg-cell:hover .pg-v.repos{background:#e9eeeb}
.pg-v.conge{background:repeating-linear-gradient(135deg,#d9f1ef,#d9f1ef 6px,#c8e9e6 6px,#c8e9e6 12px);color:#0f5f5a;cursor:not-allowed}.pg-v.conge b{display:inline-flex;align-items:center;gap:4px}.pg-v.conge b svg{width:11px;height:11px}.pg-v.conge small{color:#2f7f79}
.pg-cell.clash .pg-v.conge{box-shadow:inset 0 0 0 2px #e2572b}
.pg-v.conge.hand{background:#ede4ff;color:#5b21b6;cursor:pointer}.pg-v.conge.hand small{color:#7c3aed}.pg-v.conge.hand.mal{background:#dbeafe;color:#1d4ed8}.pg-v.conge.hand.mal small{color:#2563eb}
.pg-seg2{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:6px}.pg-seg2 button{display:flex;align-items:center;justify-content:center;gap:5px;height:38px;border:1px solid #d9ccf7;border-radius:11px;background:#f6f1ff;color:#5b21b6;font-size:12.5px;font-weight:800;cursor:pointer}.pg-seg2 button.mal{border-color:#bfd6fb;background:#eff5ff;color:#1d4ed8}.pg-seg2 button svg{width:14px;height:14px}
.pg-cell.ask::before{content:"?";position:absolute;top:5px;left:5px;z-index:1;display:grid;place-items:center;width:15px;height:15px;border-radius:50%;background:#f0a81c;color:#fff;font-size:10px;font-weight:900}
.pg-table thead th p .c{background:#d9f1ef;color:#0f5f5a}
.pg-leave{display:flex;align-items:center;gap:12px;margin:0 18px 14px;padding:12px 14px;border:1px solid #a9dcd7;border-radius:16px;background:#eefaf8}
.pg-leave>span{flex:none;display:grid;place-items:center;width:36px;height:36px;border-radius:11px;background:#c8e9e6;color:#0f5f5a}.pg-leave>span svg{width:18px;height:18px}
.pg-leave>div{flex:1;min-width:0}.pg-leave p{margin:0;font-size:13px;line-height:1.45;color:#23514d}.pg-leave p+p{margin-top:4px}.pg-leave p b{color:#0f3f3b}
.pg-leave p.hot{display:flex;align-items:flex-start;gap:6px;font-weight:700;color:#a8401c}.pg-leave p.hot svg{flex:none;width:15px;height:15px;margin-top:2px}.pg-leave p.soft{color:#8a6a14}
.pg.narrow .pg-leave{flex-wrap:wrap;margin:0 14px 12px}
.pg-item.off{border-color:#a9dcd7;background:#eefaf8}.pg-item.off p{display:flex;gap:7px;margin:0;font-size:12.5px;line-height:1.4;color:#23514d}.pg-item.off p svg{flex:none;width:14px;height:14px;margin-top:2px}.pg-item.off header span{color:#0f5f5a}
.pg-cell.sel{background:#c9ead9}.pg-cell.cur{box-shadow:inset 0 0 0 2px var(--g);z-index:1}
.pg-cell.mod::after{content:"";position:absolute;top:0;right:0;border-style:solid;border-width:0 11px 11px 0;border-color:transparent #e2572b transparent transparent}
.pg-sum{text-align:center;font-size:12.5px;font-weight:800;color:var(--ink)}
.pg-sum.zero{color:#b3c1ba;font-weight:700}.pg-sum.bad{color:#a3271b;background:#fdf1ef}
.pg-empty{padding:46px 20px;text-align:center;font-size:14px;color:var(--mut)}
.pg-help{display:flex;flex-wrap:wrap;align-items:center;gap:6px 16px;padding:12px 18px;background:#f6faf8;font-size:11.5px;color:var(--mut)}
.pg-help b{color:var(--ink)}.pg-help kbd{padding:1px 6px;border:1px solid #cfdcd5;border-bottom-width:2px;border-radius:6px;background:#fff;font:inherit;font-size:10.5px;font-weight:800;color:var(--ink)}
.pg-help i{display:inline-block;width:0;height:0;margin-right:5px;border-style:solid;border-width:0 9px 9px 0;border-color:transparent #e2572b transparent transparent}
.pg-pop{position:fixed;inset:0;z-index:80;display:grid;place-items:center;padding:16px;background:rgba(16,48,42,.4);backdrop-filter:blur(2px)}
.pg-card{width:min(100%,380px);border-radius:20px;background:#fff;padding:20px;box-shadow:0 30px 80px -30px rgba(0,0,0,.5)}
.pg-card h3{margin:0;font-size:17px;font-weight:800;color:var(--ink)}.pg-card p{margin:4px 0 14px;font-size:13px;color:var(--mut)}
.pg-times{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.pg-times label{font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.08em;color:#52695f}
.pg-posts{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}
.pg-posts button{display:flex;flex-direction:column;align-items:flex-start;padding:7px 12px;border-radius:12px;border:1px solid #c9dad1;background:#fff;font:inherit;font-size:12px;color:var(--ink);cursor:pointer}
.pg-posts button b{font-size:13px}.pg-posts button.on{background:var(--g);border-color:var(--g);color:#fff}
.pg-time{display:block;width:100%;height:44px;margin-top:5px;border:1px solid #c9dad1;border-radius:12px;padding:0 12px;font:inherit;font-size:16px;font-weight:700;color:var(--ink);outline:none}
.pg-err{margin-top:10px;font-size:12.5px;font-weight:700;color:#a3271b}
.pg-acts{display:flex;justify-content:flex-end;gap:8px;margin-top:16px}
.pg-save{position:fixed;left:10px;right:10px;bottom:10px;z-index:70;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 8px 8px 14px;border-radius:18px;background:#10302a;color:#fff;box-shadow:0 20px 50px -18px rgba(0,0,0,.6)}
.pg-save span{font-size:12.5px;font-weight:700;white-space:nowrap}.pg-save span b{color:#ffd66b}
.pg-pad{height:76px}
.pg-save .pg-btn{border-color:rgba(255,255,255,.25);background:transparent;color:#fff;padding:0 11px}
.pg-save .pg-btn.pri{border-color:#ffd66b;background:#ffd66b;color:#10302a}
.pg-days{display:flex;gap:6px;overflow-x:auto;padding:12px 14px;border-top:1px solid var(--line);border-bottom:1px solid var(--line);scrollbar-width:none}
.pg-days::-webkit-scrollbar{display:none}
.pg-dayb{flex:1 0 42px;padding:7px 2px;border:1px solid #c9dad1;border-radius:13px;background:#fff;color:var(--ink);text-align:center;cursor:pointer}
.pg-dayb b{display:block;font-size:12.5px;white-space:nowrap}.pg-dayb small{display:block;font-size:10px;white-space:nowrap;font-weight:700;color:#6b8279}
.pg-dayb.on{border-color:var(--g);background:var(--g);color:#fff}.pg-dayb.on small{color:#cfe9dd}
.pg-dayb.today:not(.on){border-color:var(--g);box-shadow:inset 0 0 0 1px var(--g)}
.pg-list{display:grid;gap:8px;padding:12px 14px}
.pg-mgrp{display:flex;align-items:center;gap:8px;width:100%;margin-top:4px;padding:8px 10px;border:0;border-radius:12px;background:#f1f6f3;color:var(--ink);font-size:12px;font-weight:800;text-align:left;cursor:pointer}
.pg-mgrp svg{width:14px;height:14px;flex:none}.pg-mgrp u{margin-left:auto;text-decoration:none;color:var(--g)}
.pg-item{display:grid;gap:9px;padding:12px;border:1px solid var(--line);border-radius:16px;background:#fff}
.pg-item.mod{border-color:#f0b9a5;background:#fffaf8}
.pg-item header{display:flex;align-items:center;justify-content:space-between;gap:10px;min-width:0}
.pg-item header b{font-size:14px;color:var(--ink);min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.pg-item header span{flex:none;font-size:11.5px;font-weight:800;color:#52695f}
.pg-seg{display:grid;grid-template-columns:repeat(3,1fr) 44px;gap:6px}
.pg-seg button{display:flex;align-items:center;justify-content:center;gap:5px;height:42px;border:1px solid #dbe7e0;border-radius:11px;background:#f7faf8;color:#52695f;font-size:12.5px;font-weight:800;cursor:pointer}
.pg-seg button svg{width:14px;height:14px}
.pg-seg button.on.jour{border-color:#e9c75a;background:#ffe28a;color:#5a4100}.pg-seg button.on.nuit{border-color:#2b3384;background:#2b3384;color:#fff}.pg-seg button.on.repos{border-color:#b7c5be;background:#e3e9e6;color:#43564e}.pg-seg button.on.other{border-color:#9bd3bb;background:#d6efe4;color:#14573f}
.pg.tight .pg-tools{gap:5px;padding:0 10px}.pg.tight .pg-tools>small:first-child,.pg.tight .pg-set kbd,.pg.tight .pg-dirty,.pg.tight .pg-av{display:none}.pg.tight .pg-set{padding:0 9px}.pg.tight .pg-tools .pg-btn{padding:0 10px}
.pg.tight .pg-table col.n{width:22%}.pg.tight .pg-v small{font-size:9.5px;letter-spacing:-.02em}.pg.tight .pg-cell{padding:2px}.pg.tight .pg-table thead th{letter-spacing:.02em;font-size:10px}.pg.tight .pg-table col.s{width:48px}
.pg.narrow .pg-days{gap:4px;padding:10px}.pg.narrow .pg-dayb b{font-size:11.5px}.pg.narrow .pg-dayb small{font-size:9.5px}
.pg.narrow .pg-weeks{padding:10px;gap:6px}.pg.narrow .pg-nav{width:28px}.pg.narrow .pg-strip{grid-auto-columns:minmax(112px,1fr);overflow-x:auto;scrollbar-width:none;scroll-snap-type:x proximity}.pg.narrow .pg-strip::-webkit-scrollbar{display:none}.pg.narrow .pg-wtab{scroll-snap-align:center;padding:8px 10px}.pg.narrow .pg-wtab b{font-size:13.5px}
.pg.narrow .pg-top .pg-btn{flex:1 1 auto}.pg.narrow .pg-stat small{white-space:normal;line-height:1.2}.pg.narrow .pg-ttl h2{font-size:17px}
.pg.narrow .pg-top{padding:14px 14px 10px}.pg.narrow .pg-ttl{flex-basis:100%}.pg.narrow .pg-search{flex:1 1 100%}.pg.narrow .pg-sel{flex:1 1 130px;max-width:none}
.pg.narrow .pg-stats{grid-template-columns:1fr 1fr;padding:0 14px 12px;gap:8px}.pg.narrow .pg-stat{padding:9px 10px;gap:8px}.pg.narrow .pg-stat>span{width:30px;height:30px}.pg.narrow .pg-stat b{font-size:16px}
.pg.narrow .pg-msg{margin:0 14px 12px}
@media (prefers-reduced-motion:reduce){.pg *{transition:none!important}}
`

export function WeekGrid({ onSaved }: { onSaved: () => void }) {
  const [plan, setPlan] = useState<Plan | null>(null), [loading, setLoading] = useState(true)
  const [edits, setEdits] = useState<Record<string, Day>>({}), [history, setHistory] = useState<Record<string, Day>[]>([])
  const [team, setTeam] = useState(""), [query, setQuery] = useState("")
  const [sel, setSel] = useState<{ r0: number; c0: number; r1: number; c1: number } | null>(null)
  const [custom, setCustom] = useState<{ in: string; out: string; error: string } | null>(null)
  const [busy, setBusy] = useState(false), [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [mday, setMday] = useState(0)
  const [wide, setWide] = useState(true), [stick, setStick] = useState(false), [tight, setTight] = useState(false)
  const [open, setOpen] = useState<Record<string, boolean>>({}), [sums, setSums] = useState<Record<string, { planned: number; total: number }>>({})
  const clip = useRef<Day[][] | null>(null), drag = useRef(false), box = useRef<HTMLDivElement>(null), ro = useRef<ResizeObserver | null>(null)
  const dirty = Object.keys(edits).length

  // The layout follows the room the grid really has (the side menu can be open or folded), not the screen.
  const root = useCallback((el: HTMLElement | null) => {
    ro.current?.disconnect()
    if (!el) return
    const measure = () => { const w = el.clientWidth >= 680; setWide(w); setTight(w && el.clientWidth < 900); setStick(w && window.innerWidth >= 1024) }
    measure()
    ro.current = new ResizeObserver(measure)
    ro.current.observe(el)
  }, [])

  const fetchWeek = async (week?: string): Promise<Plan | null> => {
    const r = await fetch(`/api/admin/espace/planning/week${week ? `?week=${week}` : ""}`, { cache: "no-store" })
    const d = await r.json().catch(() => null)
    return d?.ok ? d : null
  }
  const summary = (p: Plan) => ({ planned: p.rows.filter((r) => DAYS.some(([k]) => WORK.includes(kindOf(r.days[k])))).length, total: p.rows.length })
  const load = useCallback(async (week?: string) => {
    setLoading(true)
    const d = await fetchWeek(week)
    setLoading(false)
    if (d) { setPlan(d); setEdits({}); setHistory([]); setSel(null); setSums((s) => ({ ...s, [d.week]: summary(d) })) }
  }, [])
  useEffect(() => { load() }, [load])
  useEffect(() => {
    const up = () => { drag.current = false }
    window.addEventListener("mouseup", up)
    return () => window.removeEventListener("mouseup", up)
  }, [])
  // Leaving the page with unsaved cells asks first.
  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = "" }
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [dirty])
  useEffect(() => {
    if (!plan) return
    const i = DAYS.findIndex((_, n) => addDays(plan.week, n) === todayIso())
    setMday(i >= 0 ? i : 0)
  }, [plan?.week]) // eslint-disable-line react-hooks/exhaustive-deps

  /** The weeks offered as tabs: this week first, sliding when a later week is open. */
  const tabs = useMemo(() => {
    if (!plan) return []
    const n = 5
    let start = plan.week < plan.current ? plan.week : plan.current
    if (plan.week > addDays(plan.current, 7 * (n - 1))) start = addDays(plan.week, -7 * Math.floor(n / 2))
    if (start > addDays(plan.last, -7 * (n - 1))) start = addDays(plan.last, -7 * (n - 1))
    return Array.from({ length: n }, (_, i) => addDays(start, 7 * i))
  }, [plan?.week, plan?.current, plan?.last, wide]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    let off = false
    for (const w of tabs) if (!sums[w]) fetchWeek(w).then((p) => { if (p && !off) setSums((s) => (s[p.week] ? s : { ...s, [p.week]: summary(p) })) })
    return () => { off = true }
  }, [tabs]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { document.querySelector(".pg-wtab.on")?.scrollIntoView({ block: "nearest", inline: "center" }) }, [plan?.week, wide])

  const teams = useMemo(() => [...new Set((plan?.rows || []).map((r) => r.department || "Sans équipe"))].sort(), [plan])
  const value = useCallback((r: Row, k: string) => edits[`${r.userId}:${k}`] || r.days[k], [edits])
  /** Rows in the order of the Excel file: team, then day post, then night post, then the people without a post. */
  const peopleIdx = usePeopleIndex()
  const groups = useMemo(() => {
    if (!plan) return []
    const q = plain(query.trim())
    const list = plan.rows.filter((r) => (!team || (r.department || "Sans équipe") === team) && matchPerson(q, peopleIdx, r.userId, r.name, r.department))
    const post = (r: Row) => {
      const n = { jour: 0, nuit: 0 } as Record<string, number>
      for (const [k] of DAYS) { const kd = kindOf(r.days[k]); if (kd === "jour" || kd === "nuit") n[kd]++ }
      return n.nuit > n.jour ? "nuit" : n.jour ? "jour" : "repos"
    }
    const map = new Map<string, Group>()
    for (const r of list) {
      const t = r.department || "Sans équipe", p = post(r), key = `${t}|${p}`
      if (!map.has(key)) map.set(key, { key, team: t, post: p, rows: [] })
      map.get(key)!.rows.push(r)
    }
    const order = { jour: 0, nuit: 1, repos: 2 } as Record<string, number>
    return [...map.values()].sort((a, b) => a.team.localeCompare(b.team) || order[a.post] - order[b.post])
  }, [plan, team, query])
  // A long list of people without a post stays folded until it is asked for, so the planning itself is what shows.
  const isOpen = useCallback((g: Group) => !!query.trim() || (open[g.key] ?? !(g.post === "repos" && g.rows.length > 6 && groups.length > 1)), [open, query, groups.length])
  const list = useMemo(() => groups.flatMap((g) => g.rows), [groups])
  const rows = useMemo(() => groups.flatMap((g) => (isOpen(g) ? g.rows : [])), [groups, isOpen])

  /** The usual hours of the day and night posts, team by team, read from the planning itself. */
  const hours = useMemo(() => {
    const count: Record<string, Record<string, number>> = {}
    for (const r of plan?.rows || []) for (const [k] of DAYS) {
      const v = r.days[k]; if (!v?.in || !v?.out) continue
      const key = `${r.department || "Sans équipe"}|${v.in >= "12:00" ? "nuit" : "jour"}`
      ;(count[key] ||= {})[`${v.in}-${v.out}`] = (count[key][`${v.in}-${v.out}`] || 0) + 1
    }
    const out: Record<string, Preset> = {}
    for (const [key, c] of Object.entries(count)) { const top = Object.entries(c).sort((a, b) => b[1] - a[1])[0][0]; out[key] = { in: top.slice(0, 5), out: top.slice(6) } }
    return out
  }, [plan])
  const preset = useCallback((kind: "jour" | "nuit" | "repos", r: Row): Day => {
    if (kind === "repos") return REPOS
    const p = hours[`${r.department || "Sans équipe"}|${kind}`]
    return { shift: kind === "jour" ? "Matin" : "Soir", in: p?.in || null, out: p?.out || null }
  }, [hours])
  const shownTeam = team || (teams.length === 1 ? teams[0] : "")
  const label = (kind: "jour" | "nuit", t = shownTeam) => { const p = t ? hours[`${t}|${kind}`] : null; return p ? `${p.in} – ${p.out}` : "" }

  const write = useCallback((cells: [Row, string, Day][], freed?: Set<string>) => {
    // Validated leave: the person cannot be planned on those days. The other cells are still written.
    const locked = (r: Row, k: string) => !!offOn(r, k) && !freed?.has(`${r.userId}:${k}`)
    const refused = cells.filter(([r, k, v]) => locked(r, k) && isWork(v))
    cells = cells.filter(([r, k, v]) => !(locked(r, k) && isWork(v)))
    if (refused.length) {
      const who = [...new Map(refused.map(([r, k]) => [r.userId, `${r.name} (${leaveLabel(offOn(r, k)!)})`])).values()]
      setMsg({ ok: false, text: `En congé validé, impossible de planifier : ${who.slice(0, 4).join(" ; ")}${who.length > 4 ? ` et ${who.length - 4} autre(s)` : ""}. ${refused.length} case${refused.length > 1 ? "s" : ""} laissée${refused.length > 1 ? "s" : ""} en congé${cells.length ? ", le reste est modifié" : ""}.` })
    }
    if (!cells.length) return
    if (plan && plan.week < plan.current) return setMsg({ ok: false, text: "Une semaine passée se consulte, elle ne se modifie plus." })
    const next = { ...edits }
    for (const [r, k, v] of cells) {
      const key = `${r.userId}:${k}`
      if (same(v, r.days[k])) delete next[key]; else next[key] = v
    }
    setHistory((h) => [...h.slice(-40), edits])
    setEdits(next)
    if (!refused.length) setMsg(null)
  }, [edits])
  const range = sel ? { ra: Math.min(sel.r0, sel.r1), rb: Math.max(sel.r0, sel.r1), ca: Math.min(sel.c0, sel.c1), cb: Math.max(sel.c0, sel.c1) } : null
  const count = range ? (range.rb - range.ra + 1) * (range.cb - range.ca + 1) : 0
  /** Puts days on leave (C), sick leave (S) or takes that mark away (null). Saved at once: it also goes to the pay sheet and the monthly report. */
  const markLeave = useCallback(async (code: "C" | "S" | null, cells: [Row, string][]) => {
    if (!plan || !cells.length) return false
    const days = cells.map(([r, k]) => ({ userId: r.userId, date: addDays(plan.week, DAYS.findIndex(([d]) => d === k)), code }))
    setBusy(true)
    const res = await fetch("/api/admin/espace/planning/leave", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ days }) })
    const d = await res.json().catch(() => ({ ok: false, message: "Erreur du serveur." }))
    const fresh = d.ok ? await fetchWeek(plan.week) : null
    setBusy(false)
    if (!d.ok) { setMsg({ ok: false, text: d.message || "Enregistrement impossible." }); return false }
    // Only the leave marks are refreshed: cells edited and not saved yet are kept.
    if (fresh) { const by = new Map(fresh.rows.map((r) => [r.userId, r.leave])); setPlan((p) => (p ? { ...p, rows: p.rows.map((r) => ({ ...r, leave: by.get(r.userId) || {} })) } : p)) }
    if (code) setMsg({ ok: true, text: `${cells.length} jour${cells.length > 1 ? "s" : ""} en ${code === "S" ? "congé maladie" : "congé"} : enregistré, et reporté dans la fiche de présence et le rapport mensuel.` })
    return true
  }, [plan]) // eslint-disable-line react-hooks/exhaustive-deps
  const selected = useCallback(() => {
    const cells: [Row, string][] = []
    if (range) for (let r = range.ra; r <= range.rb; r++) for (let c = range.ca; c <= range.cb; c++) if (rows[r]) cells.push([rows[r], DAYS[c][0]])
    return cells
  }, [range, rows])
  const fillLeave = useCallback(async (code: "C" | "S") => {
    // A day already covered by a validated leave request stays as it is.
    const cells = selected().filter(([r, k]) => { const off = offOn(r, k); return !off || (off.hand && (code === "S") !== /maladie/i.test(off.type)) })
    if (!cells.length) return setMsg({ ok: false, text: "Ces jours sont déjà en congé." })
    if (cells.length > 1 && !(await askConfirm(`Mettre ${cells.length} jours en ${code === "S" ? "congé maladie" : "congé"} ? C'est enregistré tout de suite.`))) return
    await markLeave(code, cells)
  }, [selected, markLeave])
  const fill = useCallback(async (v: Day | "jour" | "nuit") => {
    if (!range) return
    if (plan && plan.week < plan.current) return setMsg({ ok: false, text: "Une semaine passée se consulte, elle ne se modifie plus." })
    const cells: [Row, string, Day][] = []
    for (let r = range.ra; r <= range.rb; r++) for (let c = range.ca; c <= range.cb; c++) if (rows[r]) cells.push([rows[r], DAYS[c][0], typeof v === "string" ? preset(v, rows[r]) : v])
    // A leave put by hand is taken away when the day is planned again.
    const hand = cells.filter(([r, k]) => offOn(r, k)?.hand).map(([r, k]) => [r, k] as [Row, string])
    if (hand.length && !(await markLeave(null, hand))) return
    write(cells, new Set(hand.map(([r, k]) => `${r.userId}:${k}`)))
  }, [range, rows, write, preset, markLeave, plan])
  const undo = useCallback(() => { if (!history.length) return; setEdits(history[history.length - 1]); setHistory(history.slice(0, -1)) }, [history])
  const focusGrid = () => box.current?.focus({ preventScroll: true })
  const pick = (next: { r0: number; c0: number; r1: number; c1: number }) => { setSel(next); focusGrid() }

  const openCustom = () => {
    if (plan && plan.week < plan.current) return
    const first = range && rows[range.ra] ? value(rows[range.ra], DAYS[range.ca][0]) : undefined
    setCustom({ in: first?.in || "08:00", out: first?.out || "16:00", error: "" })
  }
  const applyCustom = () => {
    if (!custom) return
    const norm = (t: string) => { const m = t.trim().match(/^(\d{1,2})\s*[:hH.]?\s*(\d{2})?$/); return m ? `${m[1].padStart(2, "0")}:${m[2] || "00"}` : t.trim() }
    custom.in = norm(custom.in); custom.out = norm(custom.out)
    if (!TIME.test(custom.in) || !TIME.test(custom.out)) return setCustom({ ...custom, error: "Écrivez les heures comme 07:30 et 19:30." })
    if (custom.in === custom.out) return setCustom({ ...custom, error: "L'heure de fin doit être différente de l'heure de début." })
    fill({ shift: custom.in >= "12:00" ? "Soir" : "Matin", in: custom.in, out: custom.out })
    setCustom(null)
    setTimeout(focusGrid, 0)
  }
  /** Fills the open week with the week before it. Nothing is saved until « Enregistrer ». */
  const copyPrevious = async () => {
    if (!plan || plan.week <= plan.current) return
    setBusy(true)
    const prev = await fetchWeek(addDays(plan.week, -7))
    setBusy(false)
    if (!prev) return setMsg({ ok: false, text: "La semaine précédente ne peut pas être lue." })
    const by = new Map(prev.rows.map((r) => [r.userId, r])), cells: [Row, string, Day][] = []
    for (const r of list) { const p = by.get(r.userId); if (p) for (const [k] of DAYS) if (p.days[k]?.shift && !same(p.days[k], value(r, k))) cells.push([r, k, p.days[k]]) }
    if (!cells.length) return setMsg({ ok: true, text: "Cette semaine est déjà identique à la semaine précédente." })
    write(cells)
    if (!cells.some(([r, k, v]) => offOn(r, k) && isWork(v))) setMsg({ ok: true, text: `Semaine précédente reprise : ${cells.length} case(s) remplie(s). Vérifiez, ajustez, puis enregistrez.` })
  }

  const onKey = (e: React.KeyboardEvent) => {
    if (custom || !rows.length) return
    const k = e.key.toLowerCase(), meta = e.ctrlKey || e.metaKey
    if (meta && k === "z") { e.preventDefault(); undo(); return }
    if (meta && k === "s") { e.preventDefault(); save(); return }
    if (!sel) { if (k.startsWith("arrow")) { e.preventDefault(); setSel({ r0: 0, c0: 0, r1: 0, c1: 0 }) } return }
    const move = (dr: number, dc: number) => {
      e.preventDefault()
      const r = Math.max(0, Math.min(rows.length - 1, sel.r1 + dr)), c = Math.max(0, Math.min(6, sel.c1 + dc))
      setSel(e.shiftKey ? { ...sel, r1: r, c1: c } : { r0: r, c0: c, r1: r, c1: c })
      box.current?.querySelector(`[data-rc="${r}-${c}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest" })
    }
    if (k === "arrowup") return move(-1, 0)
    if (k === "arrowdown") return move(1, 0)
    if (k === "arrowleft") return move(0, -1)
    if (k === "arrowright" || k === "tab") return move(0, 1)
    if (k === "escape") return setSel(null)
    if (meta && k === "a") { e.preventDefault(); return setSel({ r0: 0, c0: 0, r1: rows.length - 1, c1: 6 }) }
    if (meta && k === "c" && range) {
      e.preventDefault()
      clip.current = []
      for (let r = range.ra; r <= range.rb; r++) clip.current.push(DAYS.slice(range.ca, range.cb + 1).map(([d]) => value(rows[r], d)))
      return
    }
    if (meta && k === "v" && range && clip.current) {
      e.preventDefault()
      const src = clip.current, cells: [Row, string, Day][] = []
      // One copied cell fills the whole selection; a copied block is pasted from the top-left cell.
      const single = src.length === 1 && src[0].length === 1
      const h = single ? range.rb - range.ra + 1 : src.length, w = single ? range.cb - range.ca + 1 : src[0].length
      for (let i = 0; i < h; i++) for (let j = 0; j < w; j++) {
        const row = rows[range.ra + i], v = single ? src[0][0] : src[i]?.[j]
        if (row && range.ca + j <= 6 && v && v.shift) cells.push([row, DAYS[range.ca + j][0], v])
      }
      return write(cells)
    }
    if (meta) return
    if (k === "j") return fill("jour")
    if (k === "n") return fill("nuit")
    if (k === "r" || k === "delete" || k === "backspace") { e.preventDefault(); return fill(REPOS) }
    if (k === "enter" || k === "h") { e.preventDefault(); return openCustom() }
    if (k === "c") return void fillLeave("C")
    if (k === "m") return void fillLeave("S")
  }

  const go = async (week: string) => { if (week !== plan?.week && (!dirty || await askConfirm("Des cases modifiées ne sont pas enregistrées. Changer de semaine quand même ?"))) load(week) }
  const save = async () => {
    if (!plan || !dirty || busy) return
    const byUser: Record<number, Record<string, Day>> = {}
    for (const [key, v] of Object.entries(edits)) { const [id, d] = key.split(":"); (byUser[Number(id)] ||= {})[d] = v }
    setBusy(true)
    const r = await fetch("/api/admin/espace/planning/week", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ week: plan.week, rows: Object.entries(byUser).map(([userId, days]) => ({ userId: Number(userId), days })) }) })
    const d = await r.json().catch(() => ({ ok: false, message: "Erreur du serveur." }))
    setBusy(false)
    if (!d.ok) return setMsg({ ok: false, text: d.message || "Enregistrement impossible." })
    await load(plan.week)
    setMsg({ ok: true, text: d.scheduled ? `${d.cells} case(s) enregistrée(s) pour ${d.people} employé(s). La semaine s'appliquera le lundi ${plan.week.split("-").reverse().join("/")} ; les employés la voient déjà.` : `${d.cells} case(s) enregistrée(s) pour ${d.people} employé(s). Le planning de cette semaine est à jour.` })
    onSaved()
  }

  if (!plan) return <div className="pg" ref={root}><style>{CSS}</style><div className="pg-empty">{loading ? <Loader2 className="mx-auto h-7 w-7 animate-spin text-[#1f6f54]" /> : "Le planning ne peut pas être affiché. Rechargez la page."}</div></div>

  const today = todayIso()
  const isNow = plan.week === plan.current, isPast = plan.week < plan.current
  const weeksAgo = (w: string) => Math.round((dateOf(plan.current).getTime() - dateOf(w).getTime()) / 6048e5)
  const totals = DAYS.map(([k]) => ({ jour: list.filter((r) => !offOn(r, k) && kindOf(value(r, k)) === "jour").length, nuit: list.filter((r) => !offOn(r, k) && kindOf(value(r, k)) === "nuit").length, conge: list.filter((r) => offOn(r, k)).length }))
  const worked = (r: Row) => DAYS.filter(([k]) => !offOn(r, k) && WORK.includes(kindOf(value(r, k)))).length
  // Who is on validated leave this week, who still waits for an answer, and which planned days must be given to someone else.
  const away = list.filter((r) => DAYS.some(([k]) => offOn(r, k)))
  const asking = list.filter((r) => DAYS.some(([k]) => r.leave?.[k]?.pending))
  const clashes: [Row, string, Day][] = away.flatMap((r) => DAYS.filter(([k]) => offOn(r, k) && isWork(value(r, k))).map(([k]) => [r, k, REPOS] as [Row, string, Day]))
  const daysOff = (r: Row) => DAYS.filter(([k]) => offOn(r, k)).map(([, s]) => s.toLowerCase()).join(", ")
  const noRest = list.filter((r) => worked(r) === 7).length, planned = list.filter((r) => worked(r) > 0).length
  const all = { jour: totals.reduce((a, t) => a + t.jour, 0), nuit: totals.reduce((a, t) => a + t.nuit, 0) }
  const people = new Set(Object.keys(edits).map((k) => k.split(":")[0])).size
  const tabName = (w: string) => (w < plan.current ? (weeksAgo(w) === 1 ? "Semaine dernière" : `Il y a ${weeksAgo(w)} semaines`) : w === plan.current ? "Cette semaine" : w === addDays(plan.current, 7) ? "Semaine prochaine" : `Dans ${Math.round((dateOf(w).getTime() - dateOf(plan.current).getTime()) / 6048e5)} semaines`)
  const tabDates = (w: string) => { const a = dateOf(w), b = dateOf(addDays(w, 6)); return `${a.getMonth() === b.getMonth() ? a.getDate() : short(w)} – ${short(addDays(w, 6))}` }
  const long = (day: string) => dateOf(day).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" })
  const postName = (g: Group) => (g.post === "jour" ? "Poste de jour" : g.post === "nuit" ? "Poste de nuit" : "Sans poste cette semaine")
  const PostIcon = ({ p }: { p: string }) => (p === "jour" ? <Sun /> : p === "nuit" ? <Moon /> : <Coffee />)
  const toggle = (g: Group) => { setOpen({ ...open, [g.key]: !isOpen(g) }); setSel(null) }
  const Value = ({ v, off }: { v?: Day; off?: Leave | null }) => {
    const kd = kindOf(v)
    if (off?.hand) return <div className={`pg-v conge hand${/maladie/i.test(off.type) ? " mal" : ""}`}><b>{/maladie/i.test(off.type) ? <><HeartPulse />Maladie</> : <><Palmtree />Congé</>}</b><small>posé à la main</small></div>
    if (off) return <div className="pg-v conge"><b><Lock />Congé</b><small>{/maladie/i.test(off.type) ? "maladie" : /sans solde/i.test(off.type) ? "sans solde" : "validé"}</small></div>
    if (kd === "vide") return <div className="pg-v vide"><Plus /></div>
    if (kd === "repos") return <div className="pg-v repos"><b>Repos</b></div>
    return <div className={`pg-v ${kd}`}><b>{kd === "jour" ? "Jour" : "Nuit"}</b><small>{v!.in && v!.out ? `${v!.in}–${v!.out}` : v!.shift}</small></div>
  }
  const saveButtons = (
    <>
      <button className="pg-btn" disabled={busy} onClick={() => { setEdits({}); setHistory([]) }}>Tout annuler</button>
      <button className="pg-btn pri" disabled={busy} onClick={save}>{busy ? <Loader2 className="animate-spin" /> : <Save />}Enregistrer</button>
    </>
  )
  let index = -1

  return (
    <section className={`pg${wide ? "" : " narrow"}${tight ? " tight" : ""}${stick ? " stick" : ""}`} ref={root} aria-label="Planning de la semaine">
      <style>{CSS}</style>
      <div className="pg-weeks">
        <button className="pg-nav" onClick={() => go(addDays(plan.week, -7))} disabled={plan.week <= (plan.first || plan.current) || loading} title="Semaine précédente" aria-label="Semaine précédente"><ChevronLeft className="h-4 w-4" /></button>
        <div className="pg-strip" role="tablist" aria-label="Semaine">
          {tabs.map((w) => {
            const s = sums[w]
            return (
              <button key={w} role="tab" aria-selected={w === plan.week} className={`pg-wtab${w === plan.week ? " on" : ""}`} onClick={() => go(w)}>
                <small>{tabName(w)}</small>
                <b>{tabDates(w)}</b>
                <i><u><s style={{ width: s && s.total ? `${Math.round((s.planned / s.total) * 100)}%` : "0%" }} /></u>{s ? `${s.planned}/${s.total}` : "…"}</i>
              </button>
            )
          })}
        </div>
        <button className="pg-nav" onClick={() => go(addDays(plan.week, 7))} disabled={plan.week >= plan.last || loading} aria-label="Semaine suivante"><ChevronRight className="h-4 w-4" /></button>
      </div>

      <div className="pg-top">
        <div className="pg-ttl">
          <h2>Du {long(plan.week)} au {long(addDays(plan.week, 6))} {dateOf(addDays(plan.week, 6)).getFullYear()}</h2>
          <p><span className={`pg-tag ${isNow ? "now" : "next"}`}>{isPast ? "Semaine passée" : isNow ? "Semaine en cours" : "Semaine à venir"}</span>{isPast ? "Le planning tel qu'il était cette semaine-là. Lecture seule ; Congé et Maladie restent possibles." : isNow ? "Ce que vous enregistrez s'applique tout de suite." : "Enregistrée maintenant, appliquée le lundi. Les employés la voient déjà."}</p>
        </div>
        {teams.length > 1 && (
          <NiceSelect className="pg-sel" value={team} onChange={(e) => { setTeam(e.target.value); setSel(null) }} aria-label="Équipe">
            <option value="">Toutes les équipes</option>
            {teams.map((t) => <option key={t} value={t}>{t}</option>)}
          </NiceSelect>
        )}
        <label className="pg-search"><Search /><input value={query} onChange={(e) => { setQuery(e.target.value); setSel(null) }} placeholder="Chercher un employé" aria-label="Chercher un employé" /></label>
        {!isNow && !isPast && <button className="pg-btn" disabled={busy || loading} onClick={copyPrevious} title="Remplit cette semaine comme la semaine d'avant. Rien n'est enregistré avant « Enregistrer »."><Copy />Copier la semaine d'avant</button>}
        <a className="pg-btn" href={`/api/admin/espace/planning/week.xlsx?week=${plan.week}${team ? `&team=${encodeURIComponent(team)}` : ""}`} title="Télécharger cette semaine au format Excel du centre"><Download />Excel</a>
      </div>

      <div className="pg-stats">
        <div className="pg-stat all"><span><Users /></span><div><b>{planned}<em> / {list.length}</em></b><small>employés planifiés</small><div className="pg-bar"><s style={{ width: list.length ? `${Math.round((planned / list.length) * 100)}%` : "0%" }} /></div></div></div>
        <div className="pg-stat jour"><span><Sun /></span><div><b>{all.jour}</b><small>postes de jour</small></div></div>
        <div className="pg-stat nuit"><span><Moon /></span><div><b>{all.nuit}</b><small>postes de nuit</small></div></div>
        <div className={`pg-stat ${noRest ? "warn" : "ok"}`}><span>{noRest ? <AlertTriangle /> : <CheckCircle2 />}</span><div><b>{noRest || "Aucun"}</b><small>employé{noRest > 1 ? "s" : ""} sans jour de repos</small></div></div>
      </div>
      {(away.length > 0 || asking.length > 0) && (
        <div className="pg-leave" role="note">
          <span><Palmtree /></span>
          <div>
            {away.length > 0 && <p><b>{away.length} employé{away.length > 1 ? "s" : ""} en congé validé cette semaine</b> — impossible de les planifier ces jours-là : {away.slice(0, 6).map((r) => `${r.name} (${daysOff(r)})`).join(" · ")}{away.length > 6 ? ` · et ${away.length - 6} autre(s)` : ""}</p>}
            {clashes.length > 0 && <p className="hot"><AlertTriangle />{clashes.length} jour{clashes.length > 1 ? "s" : ""} déjà planifié{clashes.length > 1 ? "s" : ""} tombe{clashes.length > 1 ? "nt" : ""} pendant un congé : {[...new Set(clashes.map(([r]) => r.name))].join(", ")}. Prévoyez un remplaçant.</p>}
            {asking.length > 0 && <p className="soft">Demande{asking.length > 1 ? "s" : ""} de congé en attente : {asking.map((r) => r.name).join(", ")} — à traiter dans « Congés & Accès ».</p>}
          </div>
          {clashes.length > 0 && <button className="pg-btn" onClick={() => write(clashes)}>Mettre ces jours en repos</button>}
        </div>
      )}
      {msg && <div className={`pg-msg ${msg.ok ? "ok" : "ko"}`} role="status">{msg.ok ? <CheckCircle2 /> : <X />}{msg.text}</div>}

      {wide ? (
        <>
          <div className="pg-tools">
            <small>{count ? `${count} case${count > 1 ? "s" : ""}` : "Cliquez une case"}</small>
            <button className="pg-set jour" disabled={!count || isPast} onClick={() => { fill("jour"); focusGrid() }} title={label("jour") || undefined}><Sun />Jour<kbd>J</kbd></button>
            <button className="pg-set nuit" disabled={!count || isPast} onClick={() => { fill("nuit"); focusGrid() }} title={label("nuit") || undefined}><Moon />Nuit<kbd>N</kbd></button>
            <button className="pg-set repos" disabled={!count || isPast} onClick={() => { fill(REPOS); focusGrid() }}><Coffee />Repos<kbd>R</kbd></button>
            <button className="pg-set other" disabled={!count || isPast} onClick={openCustom}><Clock />Horaires<kbd>H</kbd></button>
            <button className="pg-set conge" disabled={!count || busy} onClick={async () => { await fillLeave("C"); focusGrid() }} title="Mettre en congé : enregistré tout de suite, reporté dans la fiche de présence"><Palmtree />Congé<kbd>C</kbd></button>
            <button className="pg-set mal" disabled={!count || busy} onClick={async () => { await fillLeave("S"); focusGrid() }} title="Mettre en congé maladie : enregistré tout de suite, reporté dans la fiche de présence"><HeartPulse />Maladie<kbd>M</kbd></button>
            <button className="pg-set repos" disabled={!history.length} onClick={() => { undo(); focusGrid() }} title="Annuler la dernière modification (Ctrl+Z)" aria-label="Annuler la dernière modification"><Undo2 /></button>
            <span className="pg-sp" />
            {dirty > 0
              ? <><span className="pg-dirty">{dirty} case{dirty > 1 ? "s" : ""} modifiée{dirty > 1 ? "s" : ""} · {people} employé{people > 1 ? "s" : ""}</span>{saveButtons}</>
              : <small style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><CheckCircle2 style={{ width: 14, height: 14, color: "#1f6f54" }} />Tout est enregistré</small>}
          </div>
          <div className="pg-grid" ref={box} tabIndex={0} onKeyDown={onKey} aria-label="Grille du planning. Flèches pour se déplacer, J, N, R pour changer.">
            {list.length === 0 ? <div className="pg-empty">Aucun employé ne correspond.</div> : (
              <table className="pg-table">
                <colgroup><col className="n" />{DAYS.map(([k]) => <col key={k} />)}<col className="s" /></colgroup>
                <thead><tr>
                  <th className="name">Employé<span>{list.length} personne{list.length > 1 ? "s" : ""}</span></th>
                  {DAYS.map(([k, , full], c) => (
                    <th key={k} className={addDays(plan.week, c) === today ? "today" : ""} title="Sélectionner toute la colonne" onClick={() => rows.length && pick({ r0: 0, c0: c, r1: rows.length - 1, c1: c })}>
                      {full}<span>{short(addDays(plan.week, c))}</span>
                      <p><i className="j"><Sun />{totals[c].jour}</i><i className="n"><Moon />{totals[c].nuit}</i>{totals[c].conge > 0 && <i className="c" title={`${totals[c].conge} en congé validé`}><Palmtree />{totals[c].conge}</i>}</p>
                    </th>
                  ))}
                  <th style={{ cursor: "default" }}>Jours</th>
                </tr></thead>
                <tbody>
                  {groups.map((g) => [
                    <tr key={`g-${g.key}`} className={`pg-grp${isOpen(g) ? "" : " shut"}`}><td colSpan={9}>
                      <button onClick={() => toggle(g)} aria-expanded={isOpen(g)}>
                        <ChevronDown /><em className={g.post}><PostIcon p={g.post} />{postName(g)}</em>
                        {g.team}{g.post !== "repos" && label(g.post as "jour" | "nuit", g.team) && <span>{label(g.post as "jour" | "nuit", g.team)}</span>}
                        <span>· {g.rows.length} employé{g.rows.length > 1 ? "s" : ""}</span>
                        {!isOpen(g) && <u>Afficher pour planifier</u>}
                      </button>
                    </td></tr>,
                    ...(isOpen(g) ? g.rows : []).map((r) => {
                      const ri = ++index, w = worked(r)
                      return (
                        <tr key={r.userId}>
                          <td className="pg-name" title="Sélectionner toute la ligne" onClick={() => pick({ r0: ri, c0: 0, r1: ri, c1: 6 })}><div><span className="pg-av">{initials(r.name)}</span><b title={r.name}>{r.name}</b></div></td>
                          {DAYS.map(([k], c) => {
                            const v = value(r, k), off = offOn(r, k), ask = r.leave?.[k]?.pending ? r.leave[k] : null
                            const inSel = !!range && ri >= range.ra && ri <= range.rb && c >= range.ca && c <= range.cb
                            const cur = !!sel && sel.r1 === ri && sel.c1 === c
                            return (
                              <td key={k} data-rc={`${ri}-${c}`} className={`pg-cell${addDays(plan.week, c) === today ? " today" : ""}${inSel ? " sel" : ""}${cur ? " cur" : ""}${edits[`${r.userId}:${k}`] ? " mod" : ""}${off && isWork(v) ? " clash" : ""}${ask ? " ask" : ""}`}
                                onMouseDown={(e) => { if (e.button) return; drag.current = true; setSel(e.shiftKey && sel ? { ...sel, r1: ri, c1: c } : { r0: ri, c0: c, r1: ri, c1: c }); focusGrid() }}
                                onMouseEnter={() => { if (drag.current && sel) setSel({ ...sel, r1: ri, c1: c }) }}
                                onDoubleClick={openCustom}
                                title={off?.hand ? `${off.type} posé à la main. Choisissez Jour, Nuit ou Repos pour le retirer.` : off ? `${r.name} est en congé validé (${leaveLabel(off)}) : il ne peut pas travailler ce jour-là.${isWork(v) ? ` Il était prévu ${text(v)} : à remplacer.` : ""}` : ask ? `Demande de congé en attente (${leaveLabel(ask)}) : à traiter dans « Congés & Accès ».` : edits[`${r.userId}:${k}`] ? `Avant : ${text(r.days[k])}` : undefined}>
                                <Value v={v} off={off} />
                              </td>
                            )
                          })}
                          <td className={`pg-sum${w === 7 ? " bad" : w === 0 ? " zero" : ""}`} title={w === 7 ? "Aucun jour de repos cette semaine" : undefined}>{w} j</td>
                        </tr>
                      )
                    }),
                  ])}
                </tbody>
              </table>
            )}
          </div>
          <div className="pg-help">
            <span style={{ display: "inline-flex", alignItems: "center", gap: 5, whiteSpace: "nowrap" }}><Keyboard style={{ width: 14, height: 14 }} /><b>Comme dans Excel</b></span>
            <span>Cliquez-glissez ou <kbd>Maj</kbd> + flèches · un jour ou un nom sélectionne la colonne ou la ligne</span>
            <span><kbd>J</kbd> jour · <kbd>N</kbd> nuit · <kbd>R</kbd> repos · <kbd>H</kbd> horaires · <kbd>C</kbd> congé · <kbd>M</kbd> maladie</span>
            <span><kbd>Ctrl</kbd>+<kbd>C</kbd> <kbd>Ctrl</kbd>+<kbd>V</kbd> copier-coller · <kbd>Ctrl</kbd>+<kbd>Z</kbd> annuler · <kbd>Ctrl</kbd>+<kbd>S</kbd> enregistrer</span>
            <span><i />case modifiée, pas encore enregistrée</span>
          </div>
        </>
      ) : (
        <>
          <div className="pg-days" role="tablist" aria-label="Jour">
            {DAYS.map(([k, s], c) => (
              <button key={k} role="tab" aria-selected={mday === c} className={`pg-dayb${mday === c ? " on" : ""}${addDays(plan.week, c) === today ? " today" : ""}`} onClick={() => setMday(c)}>
                <b>{s} {dateOf(addDays(plan.week, c)).getDate()}</b><small>{totals[c].jour}j · {totals[c].nuit}n</small>
              </button>
            ))}
          </div>
          <div className="pg-list">
            {list.length === 0 && <div className="pg-empty">Aucun employé ne correspond.</div>}
            {groups.map((g) => [
              <button key={`m-${g.key}`} className="pg-mgrp" onClick={() => toggle(g)} aria-expanded={isOpen(g)}><PostIcon p={g.post} />{postName(g)} · {g.team} · {g.rows.length}<u>{isOpen(g) ? "Masquer" : "Afficher"}</u></button>,
              ...(isOpen(g) ? g.rows : []).map((r) => {
                const k = DAYS[mday][0], v = value(r, k), kd = kindOf(v), ri = rows.indexOf(r), off = offOn(r, k)
                if (off?.hand) return (
                  <div key={r.userId} className="pg-item off">
                    <header><b>{r.name}</b><span>{/maladie/i.test(off.type) ? "Maladie" : "Congé"}</span></header>
                    <p><Palmtree />{off.type} posé à la main pour ce jour.</p>
                    <div className="pg-seg2"><button disabled={busy} onClick={() => markLeave(null, [[r, k]])}><X />Retirer</button></div>
                  </div>
                )
                if (off) return (
                  <div key={r.userId} className="pg-item off">
                    <header><b>{r.name}</b><span>Congé</span></header>
                    <p><Lock />En congé validé ({leaveLabel(off)}) : ne peut pas travailler ce jour-là.{isWork(v) ? ` Il était prévu ${text(v)} : à remplacer.` : ""}</p>
                  </div>
                )
                const isPreset = (kind: "jour" | "nuit") => same(v, preset(kind, r))
                const other = (kd === "jour" && !isPreset("jour")) || (kd === "nuit" && !isPreset("nuit"))
                return (
                  <div key={r.userId} className={`pg-item${edits[`${r.userId}:${k}`] ? " mod" : ""}`}>
                    <header><b>{r.name}</b><span>{text(v)}</span></header>
                    <div className="pg-seg">
                      <button className={`jour${isPreset("jour") ? " on" : ""}`} onClick={() => write([[r, k, preset("jour", r)]])}><Sun />Jour</button>
                      <button className={`nuit${isPreset("nuit") ? " on" : ""}`} onClick={() => write([[r, k, preset("nuit", r)]])}><Moon />Nuit</button>
                      <button className={`repos${kd === "repos" ? " on" : ""}`} onClick={() => write([[r, k, REPOS]])}><Coffee />Repos</button>
                      <button className={`other${other ? " on" : ""}`} aria-label={`Autres horaires pour ${r.name}`} onClick={() => { setSel({ r0: ri, c0: mday, r1: ri, c1: mday }); setCustom({ in: v?.in || "08:00", out: v?.out || "16:00", error: "" }) }}><Clock /></button>
                    </div>
                    <div className="pg-seg2"><button disabled={busy} onClick={() => markLeave("C", [[r, k]])}><Palmtree />Congé</button><button className="mal" disabled={busy} onClick={() => markLeave("S", [[r, k]])}><HeartPulse />Maladie</button></div>
                  </div>
                )
              }),
            ])}
          </div>
        </>
      )}

      {custom && (
        <div className="pg-pop" onMouseDown={(e) => { if (e.target === e.currentTarget) setCustom(null) }}>
          <div className="pg-card" role="dialog" aria-modal="true" aria-label="Autres horaires">
            <h3>Autres horaires</h3>
            <p>{count > 1 ? `Pour les ${count} cases sélectionnées.` : "Pour la case sélectionnée."} Heures sur 24 h, par exemple 08:00 et 16:00. Un poste qui finit le lendemain s'écrit 19:30 et 07:30.</p>
            <div className="pg-times">
              <label>Début<input className="pg-time" type="text" inputMode="numeric" placeholder="07:30" maxLength={5} value={custom.in} autoFocus onFocus={(e) => e.target.select()} onChange={(e) => setCustom({ ...custom, in: e.target.value, error: "" })} onKeyDown={(e) => e.key === "Enter" && applyCustom()} /></label>
              <label>Fin<input className="pg-time" type="text" inputMode="numeric" placeholder="19:30" maxLength={5} onFocus={(e) => e.target.select()} value={custom.out} onChange={(e) => setCustom({ ...custom, out: e.target.value, error: "" })} onKeyDown={(e) => e.key === "Enter" && applyCustom()} /></label>
            </div>
            {!!plan.posts?.length && (
              <div className="pg-posts" role="group" aria-label="Horaires de travail enregistrés">
                {plan.posts.map((p) => <button key={p.key} type="button" className={custom.in === p.in && custom.out === p.out ? "on" : ""} onClick={() => setCustom({ in: p.in, out: p.out, error: "" })}><b>{p.name}</b>{p.in} – {p.out}</button>)}
              </div>
            )}
            {custom.error && <p className="pg-err" role="alert">{custom.error}</p>}
            <div className="pg-acts"><button className="pg-btn" onClick={() => setCustom(null)}>Fermer</button><button className="pg-btn pri" onClick={applyCustom}>Appliquer</button></div>
          </div>
        </div>
      )}

      {dirty > 0 && !stick && <div className="pg-pad" aria-hidden="true" />}
      {dirty > 0 && !stick && (
        <div className="pg-save" role="region" aria-label="Modifications non enregistrées">
          <span><b>{dirty}</b> case{dirty > 1 ? "s" : ""} modifiée{dirty > 1 ? "s" : ""}</span>
          <div style={{ display: "flex", gap: 8 }}>{saveButtons}</div>
        </div>
      )}
    </section>
  )
}
