"use client"

import { Sidebar } from "@/components/sidebar"
import { Card } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import {
    DollarSign,
    TrendingDown,
    TrendingUp,
    Wallet,
    ChevronLeft,
    ChevronRight,
    PieChart,
    BarChart,
    ClipboardList,
    Download,
    Share2
} from "lucide-react"
import React, { useState, useMemo, useEffect } from "react"
import { NotificationBell } from "@/components/notification-bell"
import { gql, useQuery } from "@apollo/client"
import { format } from "date-fns"
import { fr } from "date-fns/locale"
import { cn } from "@/lib/utils"
import { useForecast } from "@/lib/use-forecast"

// Department display order — same as /calendar/all
const DEPT_ORDER = [
    "serveur", "comi_serveur", "bar", "chef_cuisine", "cuisine", "patisserie",
    "pizzaria", "chicha", "menage_matin", "menage_soir", "gestion_stock",
    "responsable", "securite", "non assigné"
]
const deptRank = (d: string) => {
    const idx = DEPT_ORDER.indexOf((d || "non assigné").toLowerCase())
    return idx === -1 ? DEPT_ORDER.length : idx
}

// Reuse the payload query from payroll to get all necessary data
const GET_FINANCE_DATA = gql`
  query GetFinanceData($month: String!) {
    personnelStatus {
        user {
            id
            username
            departement
            base_salary
            nbmonth
            is_blocked
        }
    }
    getPayroll(month: $month) {
      id
      user_id
        date
        present
        acompte
        extra
        prime
        infraction
        retard
        doublage
        paid
        salaire_net
    }
  }
`

export default function FinancePage() {
    const [selectedMonth, setSelectedMonth] = useState(new Date())
    const payrollMonthKey = format(selectedMonth, "yyyy_MM")
    // Same paid days and net as « Paie », the payslip and « Prévision de paie ».
    const forecastLive = useForecast(format(selectedMonth, "yyyy-MM"))

    const { data, loading, refetch } = useQuery(GET_FINANCE_DATA, {
        variables: { month: payrollMonthKey },
        fetchPolicy: "cache-and-network"
    })

    // Poll for updates (this is a heavy aggregation; refresh occasionally, not every 5s)
    useEffect(() => {
        const interval = setInterval(() => {
            if (typeof document !== "undefined" && document.visibilityState !== "visible") return
            refetch()
        }, 30000)
        return () => clearInterval(interval)
    }, [refetch])

    const navigateMonth = (direction: "prev" | "next") => {
        setSelectedMonth((prev) => {
            const newDate = new Date(prev)
            newDate.setDate(1); if (direction === "prev") newDate.setMonth(newDate.getMonth() - 1)
            else newDate.setMonth(newDate.getMonth() + 1)
            return newDate
        })
    }

    // Calculate Metrics
    const metrics = useMemo(() => {
        // Filter out blocked users to match Payroll Dashboard logic
        const allUsers = data?.personnelStatus?.map((p: any) => p.user) || []
        const users = allUsers.filter((u: any) => !u.is_blocked)

        const records = data?.getPayroll || []

        // 2. Aggregates from Records
        let totalAvances = 0
        let totalPrimes = 0
        let totalExtras = 0
        let totalDoublage = 0
        let totalInfractions = 0 // "Retenues Retard/Infraction"
        let totalAbsenceCost = 0
        let totalNetGlobal = 0
        let totalPaid = 0
        let totalRemaining = 0
        let totalBaseSalary = 0

        // Use standard date utility like other pages, or just get days in month
        const daysInMon = new Date(selectedMonth.getFullYear(), selectedMonth.getMonth() + 1, 0).getDate();

        // Let's iterate users to be precise
        users.forEach((user: any) => {
            const userRecords = records.filter((r: any) => String(r.user_id) === String(user.id))

            // Skip users that have no payroll records for this month yet (not synced/
            // initialized). Counting them would wrongly treat them as fully absent and
            // crash the "Reste à Payer" / "Coût Absences" figures.
            if (userRecords.length === 0) return

            const fl = forecastLive.byId(user.id)
            const divisor = fl && Number(fl.divisor) > 0 ? Number(fl.divisor) : Number(user.nbmonth) || daysInMon
            const dayValue = (user.base_salary || 0) / divisor
            // Paid days of the forecast (worked + planned + paid rest + leave) when there is a line; the days pointed otherwise.
            const presentDays = fl ? Number(fl.paidDays) : userRecords.reduce((sum: number, r: any) => sum + parseFloat(r.present || 0), 0)

            // Payroll logic: (Base / Divisor) * PresentDays
            const calculatedSalary = dayValue * presentDays

            // Primes / Extras / etc
            const avances = userRecords.reduce((sum: number, r: any) => sum + (r.acompte || 0), 0)
            const primes = userRecords.reduce((sum: number, r: any) => sum + (r.prime || 0), 0)
            const extras = userRecords.reduce((sum: number, r: any) => sum + (r.extra || 0), 0)
            const doublages = userRecords.reduce((sum: number, r: any) => sum + (r.doublage || 0), 0)
            const infractions = userRecords.reduce((sum: number, r: any) => sum + (r.infraction || 0), 0)

            totalAvances += avances
            totalPrimes += primes
            totalExtras += extras
            totalDoublage += doublages
            totalInfractions += infractions
            totalBaseSalary += (user.base_salary || 0)

            // Check if there's a manual net salary override (set via Fiche de Présence)
            const manualNetOverride = userRecords.find((r: any) => (r.salaire_net || 0) > 0)?.salaire_net

            // Net for this user - use override if exists, otherwise calculate
            const rawNet = manualNetOverride ? manualNetOverride : fl ? Number(fl.net) : calculatedSalary - avances - infractions
            // A salary owed can never be negative: if advances exceed what the
            // employee earned, the company owes 0 (the excess is the employee's
            // debt, tracked separately, not a deduction from the global payable).
            const userNet = Math.max(0, rawNet)

            // Check if paid
            const isPaid = userRecords.some((r: any) => r.paid === true)

            totalNetGlobal += userNet // Accumulate Total Net (All)

            if (isPaid) {
                totalPaid += userNet
            } else {
                totalRemaining += userNet
            }

            // "Cost of Absence" — match the Fiche: absent days are the actual
            // calendar days in the month minus present days (not the divisor).
            const recordedDays = userRecords.length || daysInMon
            const absentDays = fl ? Number(fl.absent || 0) : Math.max(0, recordedDays - presentDays)
            totalAbsenceCost += (absentDays * dayValue)
        })

        // Per-employee report rows, grouped/ordered by department (calendar order)
        const _debugRows = users
            .map((user: any) => {
                const ur = records.filter((r: any) => String(r.user_id) === String(user.id))
                const fl = forecastLive.byId(user.id)
                const divisor = fl && Number(fl.divisor) > 0 ? Number(fl.divisor) : Number(user.nbmonth) || daysInMon
                const dayValue = (user.base_salary || 0) / divisor
                const present = fl ? Number(fl.paidDays) : ur.reduce((s: number, r: any) => s + parseFloat(r.present || 0), 0)
                const avances = ur.reduce((s: number, r: any) => s + (r.acompte || 0), 0)
                const infr = ur.reduce((s: number, r: any) => s + (r.infraction || 0), 0)
                const override = ur.find((r: any) => (r.salaire_net || 0) > 0)?.salaire_net
                const paid = ur.some((r: any) => r.paid === true)
                const rawNet = override ? override : fl ? Number(fl.net) : dayValue * present - avances - infr
                const net = Math.max(0, Math.round(rawNet))
                const departement = user.departement || "Non assigné"
                return { name: user.username, departement, base: user.base_salary, divisor, rows: ur.length, present, avances, override: override || 0, paid, net }
            })
            .sort((a: any, b: any) => {
                const r = deptRank(a.departement) - deptRank(b.departement)
                if (r !== 0) return r
                return a.name.localeCompare(b.name)
            })
            .map((row: any, i: number) => ({ ...row, num: i + 1 }))

        // Per-department totals (Base, Présent, Avance, Payé count, Net)
        const _deptTotals: Record<string, any> = {}
        _debugRows.forEach((d: any) => {
            const k = d.departement
            if (!_deptTotals[k]) _deptTotals[k] = { base: 0, present: 0, avances: 0, paidCount: 0, count: 0, net: 0 }
            _deptTotals[k].base += d.base || 0
            _deptTotals[k].present += d.present || 0
            _deptTotals[k].avances += d.avances || 0
            _deptTotals[k].paidCount += d.paid ? 1 : 0
            _deptTotals[k].count += 1
            _deptTotals[k].net += d.net || 0
        })

        return {
            _debugRows,
            _deptTotals,
            _recordsTotal: records.length,
            _usersTotal: users.length,
            totalBaseSalary,
            totalAvances,
            totalPrimes,
            totalExtras,
            totalDoublage,
            totalInfractions,
            totalAbsenceCost,
            totalNetGlobal,
            totalPaid,
            totalRemaining
        }
    }, [data, selectedMonth, forecastLive.data])

    // Department Breakdown
    const deptStats = useMemo(() => {
        const allUsers = data?.personnelStatus?.map((p: any) => p.user) || []
        const users = allUsers.filter((u: any) => !u.is_blocked)
        const depts: Record<string, number> = {}

        users.forEach((user: any) => {
            const dept = user.departement || "Autre"
            if (!depts[dept]) depts[dept] = 0
            depts[dept] += (user.base_salary || 0)
        })

        return Object.entries(depts).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value)
    }, [data])

    // Build a PDF (grouped by department, numbered) and return the jsPDF doc.
    const buildReportPdf = async () => {
        const { jsPDF } = await import("jspdf")
        const autoTable = (await import("jspdf-autotable")).default
        const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" })
        const monthLabel = format(selectedMonth, "MMMM yyyy", { locale: fr })

        doc.setFontSize(16)
        doc.setTextColor(31, 111, 84)
        doc.text("Palmarium Holding — Rapport de Paie", 14, 16)
        doc.setFontSize(10)
        doc.setTextColor(18, 51, 42)
        doc.text(`Mois: ${monthLabel}`, 14, 23)

        const rows = (metrics as any)._debugRows || []
        const deptTotals = (metrics as any)._deptTotals || {}
        const body: any[] = []
        let lastDept = ""
        rows.forEach((d: any) => {
            if (d.departement !== lastDept) {
                lastDept = d.departement
                const t = deptTotals[d.departement] || { base: 0, present: 0, avances: 0, net: 0 }
                const hdr = { fillColor: [233, 241, 236] as any, textColor: [18, 51, 42] as any, fontStyle: "bold" as any }
                body.push([
                    { content: d.departement.toUpperCase(), colSpan: 2, styles: hdr },
                    { content: t.base.toLocaleString('fr-FR'), styles: { ...hdr, halign: "right" } },
                    { content: String(t.present), styles: { ...hdr, halign: "center" } },
                    { content: t.avances.toLocaleString('fr-FR'), styles: { ...hdr, halign: "right" } },
                    { content: t.net.toLocaleString('fr-FR'), styles: { ...hdr, halign: "right" } },
                ])
            }
            body.push([d.num, d.name, d.base, d.present, d.avances, d.net])
        })

        autoTable(doc, {
            startY: 28,
            head: [["#", "Nom", "Base", "Présent", "Avance", "Net"]],
            body,
            styles: { fontSize: 8, cellPadding: 1.5 },
            headStyles: { fillColor: [31, 111, 84], textColor: 255 },
            columnStyles: { 0: { cellWidth: 10 }, 2: { halign: "right" }, 3: { halign: "center" }, 4: { halign: "right" }, 5: { halign: "right" } },
        })

        const finalY = (doc as any).lastAutoTable?.finalY || 28
        doc.setFontSize(10)
        doc.setTextColor(31, 111, 84)
        doc.text(`Reste à payer: ${metrics.totalRemaining.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} DT`, 14, finalY + 8)
        return doc
    }

    const handleDownloadPdf = async () => {
        const doc = await buildReportPdf()
        doc.save(`rapport-paie-${format(selectedMonth, "yyyy-MM")}.pdf`)
    }

    const handleSharePdf = async () => {
        try {
            const doc = await buildReportPdf()
            const blob = doc.output("blob")
            const file = new File([blob], `rapport-paie-${format(selectedMonth, "yyyy-MM")}.pdf`, { type: "application/pdf" })
            const nav: any = navigator
            if (nav.canShare && nav.canShare({ files: [file] })) {
                await nav.share({ files: [file], title: "Rapport de Paie", text: `Rapport de paie — ${format(selectedMonth, "MMMM yyyy", { locale: fr })}` })
            } else {
                // Fallback: download if sharing files isn't supported (e.g. desktop browsers)
                doc.save(`rapport-paie-${format(selectedMonth, "yyyy-MM")}.pdf`)
            }
        } catch (e) {
            console.error("Share error:", e)
        }
    }


    return (
        <div className="flex h-screen overflow-hidden flex-col bg-[#f4f8f5] lg:flex-row">
            <Sidebar />
            <main className="flex-1 overflow-y-auto pt-16 lg:pt-0 h-full">
                <div className="border-b border-[#b9cfc4] bg-white p-4 sm:p-6 lg:p-8 shadow-sm">
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                            <p className="pa-eyebrow">Paie</p>
                            <h1 className="font-[family-name:var(--font-heading)] text-2xl sm:text-3xl lg:text-4xl font-bold text-[#1f6f54]">
                                Chiffres & Finances
                            </h1>
                            <div className="flex items-center gap-2 mt-1 sm:mt-2">
                                <p className="text-sm sm:text-base lg:text-lg text-[#4d665d]">
                                    Vue d'ensemble financière —
                                </p>
                                <div className="flex items-center gap-2 bg-[#f4f8f5] rounded-md px-2 py-0.5 border border-[#b9cfc4]">
                                    <Button variant="ghost" size="icon" onClick={() => navigateMonth("prev")} className="h-6 w-6">
                                        <ChevronLeft className="h-4 w-4" />
                                    </Button>
                                    <span className="font-bold text-[#12332a] text-sm uppercase">{format(selectedMonth, 'MMMM yyyy', { locale: fr })}</span>
                                    <Button variant="ghost" size="icon" onClick={() => navigateMonth("next")} className="h-6 w-6">
                                        <ChevronRight className="h-4 w-4" />
                                    </Button>
                                </div>
                            </div>
                        </div>
                        <div className="flex items-center gap-2 sm:gap-3 flex-wrap">
                            <NotificationBell />
                        </div>
                    </div>
                </div>

                <div className="p-4 sm:p-6 lg:p-8 space-y-6">

                    {/* Top Cards Row */}
                    <div className="grid gap-6 grid-cols-1 md:grid-cols-2 lg:grid-cols-4">
                        <Card className="border-[#b9cfc4] bg-white p-6 shadow-md">
                            <div className="flex justify-between items-center">
                                <div>
                                    <p className="text-xs font-bold text-[#4d665d] uppercase tracking-wider mb-1">Masse Salariale</p>
                                    <p className="text-2xl font-black text-[#12332a]">{metrics.totalBaseSalary.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} <span className="text-sm text-[#4d665d]">DT</span></p>
                                </div>
                                <div className="p-2 bg-[#1f6f54]/10 rounded-full">
                                    <DollarSign className="h-5 w-5 text-[#1f6f54]" />
                                </div>
                            </div>
                        </Card>

                        <Card className="border-[#b9cfc4] bg-gradient-to-br from-[#1f6f54] to-[#175542] text-white p-6 shadow-md relative overflow-hidden">
                            <div className="relative z-10">
                                <p className="text-xs font-bold text-white/80 uppercase tracking-wider mb-1">Reste à Payer</p>
                                <p className="text-2xl font-black text-white">{metrics.totalRemaining.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} <span className="text-sm opacity-80">DT</span></p>
                            </div>
                            <div className="absolute right-[-10px] bottom-[-10px] opacity-10 rotate-12">
                                <Wallet className="h-24 w-24" />
                            </div>
                        </Card>

                        <Card className="border-green-500 bg-green-50 p-6 shadow-md">
                            <div className="flex justify-between items-center">
                                <div>
                                    <p className="text-xs font-bold text-green-700 uppercase tracking-wider mb-1">Déjà Payé</p>
                                    <p className="text-2xl font-black text-green-600">{metrics.totalPaid.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} <span className="text-sm text-green-600/70">DT</span></p>
                                </div>
                                <div className="p-2 bg-green-100 rounded-full">
                                    <TrendingUp className="h-5 w-5 text-green-600" />
                                </div>
                            </div>
                        </Card>

                        <Card className="border-[#b9cfc4] bg-white p-6 shadow-md">
                            <div className="flex justify-between items-center">
                                <div>
                                    <p className="text-xs font-bold text-[#4d665d] uppercase tracking-wider mb-1">Total Avances</p>
                                    <p className="text-2xl font-black text-amber-600">{metrics.totalAvances.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} <span className="text-sm text-amber-600/70">DT</span></p>
                                </div>
                                <div className="p-2 bg-amber-50 rounded-full">
                                    <TrendingUp className="h-5 w-5 text-amber-600" />
                                </div>
                            </div>
                        </Card>
                    </div>

                    {/* Detailed Stats Cards */}
                    <div className="grid gap-6 grid-cols-2 lg:grid-cols-5">
                        <Card className="border-[#b9cfc4] bg-white p-5 shadow-sm hover:shadow-md transition-shadow">
                            <p className="text-[10px] font-bold text-[#4d665d] uppercase tracking-wider mb-2">Total Doublages</p>
                            <p className="text-2xl font-bold text-cyan-600">+{metrics.totalDoublage.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} DT</p>
                        </Card>
                        <Card className="border-[#b9cfc4] bg-white p-5 shadow-sm hover:shadow-md transition-shadow">
                            <p className="text-[10px] font-bold text-[#4d665d] uppercase tracking-wider mb-2">Total Extras</p>
                            <p className="text-2xl font-bold text-emerald-600">+{metrics.totalExtras.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} DT</p>
                        </Card>
                        <Card className="border-[#b9cfc4] bg-white p-5 shadow-sm hover:shadow-md transition-shadow">
                            <p className="text-[10px] font-bold text-[#4d665d] uppercase tracking-wider mb-2">Total Primes</p>
                            <p className="text-2xl font-bold text-emerald-600">+{metrics.totalPrimes.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} DT</p>
                        </Card>
                        <Card className="border-[#b9cfc4] bg-white p-5 shadow-sm hover:shadow-md transition-shadow">
                            <p className="text-[10px] font-bold text-[#4d665d] uppercase tracking-wider mb-2">Total Retenues</p>
                            <p className="text-2xl font-bold text-red-600">-{metrics.totalInfractions.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} DT</p>
                        </Card>
                        <Card className="border-[#b9cfc4] bg-white p-5 shadow-sm hover:shadow-md transition-shadow">
                            <p className="text-[10px] font-bold text-[#4d665d] uppercase tracking-wider mb-2">Coût Absences</p>
                            <p className="text-2xl font-bold text-red-600">-{metrics.totalAbsenceCost.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} DT</p>
                        </Card>
                    </div>

                    {/* Analysis Row */}
                    <div className="grid gap-6 grid-cols-1 md:grid-cols-2">
                        <Card className="border-[#b9cfc4] bg-white p-6 shadow-md">
                            <div className="flex items-center gap-3 mb-6">
                                <div className="p-2 bg-blue-100 rounded-lg"><PieChart className="h-6 w-6 text-blue-600" /></div>
                                <h3 className="text-xl font-bold text-[#12332a]">Masse Salariale par Département</h3>
                            </div>

                            <div className="space-y-3">
                                {deptStats.map((dept, idx) => (
                                    <div key={idx} className="bg-[#f4f8f5] p-3 rounded-lg border border-[#b9cfc4]/50 flex items-center justify-between">
                                        <div className="flex items-center gap-2">
                                            <span className="w-6 h-6 rounded-full bg-[#1f6f54] text-white flex items-center justify-center text-xs font-bold mr-3">{idx + 1}</span>
                                            <span className="font-medium text-[#12332a]">{dept.name}</span>
                                        </div>
                                        <span className="font-bold text-[#12332a]">{dept.value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} DT</span>
                                    </div>
                                ))}
                                {deptStats.length === 0 && <p className="text-center text-[#4d665d] py-4">Aucune donnée disponible.</p>}
                            </div>
                        </Card>

                        <Card className="border-[#b9cfc4] bg-white p-6 shadow-md">
                            <div className="flex items-center gap-3 mb-6">
                                <div className="p-2 bg-red-100 rounded-lg"><TrendingDown className="h-6 w-6 text-red-600" /></div>
                                <h3 className="text-xl font-bold text-[#12332a]">Détail des Retenues</h3>
                            </div>

                            <div className="space-y-4">
                                <div className="flex justify-between items-center p-3 bg-red-50 rounded-lg border border-red-100">
                                    <span className="text-red-800 font-medium text-sm">Coût des Absences</span>
                                    <span className="text-red-700 font-bold text-lg">-{metrics.totalAbsenceCost.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} DT</span>
                                </div>
                                <div className="flex justify-between items-center p-3 bg-amber-50 rounded-lg border border-amber-100">
                                    <div className="flex flex-col">
                                        <span className="text-amber-800 font-medium text-sm">Retenues & Pénalités</span>
                                        <span className="text-xs text-amber-600">Infractions, Retards, etc.</span>
                                    </div>
                                    <span className="text-amber-700 font-bold text-lg">-{metrics.totalInfractions.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} DT</span>
                                </div>
                            </div>

                            <div className="mt-6 pt-4 border-t border-[#b9cfc4]/30">
                                <p className="text-center text-xs text-[#4d665d]">
                                    L'optimisation des absences pourrait économiser <span className="font-bold text-[#1f6f54]">{metrics.totalAbsenceCost.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} DT</span> ce mois-ci.
                                </p>
                            </div>
                        </Card>
                    </div>

                    {/* Employee payroll report — grouped by department */}
                    <Card className="border-[#b9cfc4] bg-white p-5 shadow-md">
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-4 pb-3 border-b border-[#b9cfc4]/30">
                            <div className="flex items-center gap-3">
                                <div className="p-2 bg-[#1f6f54]/10 rounded-lg"><ClipboardList className="h-6 w-6 text-[#1f6f54]" /></div>
                                <div>
                                    <h3 className="text-xl font-bold text-[#12332a]">Détail par Employé</h3>
                                    <p className="text-xs text-[#4d665d]">{(metrics as any)._debugRows?.length || 0} employés · {format(selectedMonth, 'MMMM yyyy', { locale: fr })}</p>
                                </div>
                            </div>
                            <div className="flex items-center gap-2">
                                <Button onClick={handleDownloadPdf} className="bg-[#1f6f54] text-white hover:bg-[#175542] gap-2 h-10 px-4 font-bold">
                                    <Download className="h-4 w-4" /> PDF
                                </Button>
                                <Button onClick={handleSharePdf} variant="outline" className="border-[#1f6f54]/40 text-[#1f6f54] hover:bg-[#1f6f54]/10 gap-2 h-10 px-4 font-bold">
                                    <Share2 className="h-4 w-4" /> Partager
                                </Button>
                            </div>
                        </div>

                        <div className="overflow-x-auto">
                            <table className="w-full text-left text-sm">
                                <thead>
                                    <tr className="bg-[#f4f8f5] text-[#4d665d] uppercase text-[11px] tracking-wider">
                                        <th className="p-2 pr-3 font-black">#</th>
                                        <th className="p-2 pr-3 font-black">Nom</th>
                                        <th className="p-2 pr-3 font-black text-right">Base</th>
                                        <th className="p-2 pr-3 font-black text-center">Présent</th>
                                        <th className="p-2 pr-3 font-black text-right">Avance</th>
                                        <th className="p-2 pr-3 font-black text-center">Payé</th>
                                        <th className="p-2 pr-3 font-black text-right">Net</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {((metrics as any)._debugRows || []).map((d: any, i: number, arr: any[]) => {
                                        const showDeptHeader = i === 0 || arr[i - 1].departement !== d.departement
                                        return (
                                            <React.Fragment key={i}>
                                                {showDeptHeader && (() => {
                                                    const t = (metrics as any)._deptTotals?.[d.departement] || { base: 0, present: 0, avances: 0, paidCount: 0, count: 0, net: 0 }
                                                    return (
                                                        <tr className="bg-[#e9f1ec] border-y border-[#c3d6cc] text-[#12332a]">
                                                            <td colSpan={2} className="px-2 py-1.5 font-black uppercase text-xs tracking-wider">{d.departement}</td>
                                                            <td className="px-2 py-1.5 text-right font-black text-xs">{t.base.toLocaleString('fr-FR')}</td>
                                                            <td className="px-2 py-1.5 text-center font-black text-xs">{t.present}</td>
                                                            <td className="px-2 py-1.5 text-right font-black text-xs text-amber-800">{t.avances.toLocaleString('fr-FR')}</td>
                                                            <td className="px-2 py-1.5 text-center font-black text-xs">{t.paidCount}/{t.count}</td>
                                                            <td className="px-2 py-1.5 text-right font-black text-xs text-[#1f6f54]">{t.net.toLocaleString('fr-FR')}</td>
                                                        </tr>
                                                    )
                                                })()}
                                                <tr className="border-b border-[#b9cfc4]/15 hover:bg-[#f4f8f5]/60">
                                                    <td className="p-2 pr-3 text-[#4d665d] font-bold">{d.num}</td>
                                                    <td className="p-2 pr-3 font-semibold text-[#12332a]">{d.name}</td>
                                                    <td className="p-2 pr-3 text-right">{d.base?.toLocaleString('fr-FR')}</td>
                                                    <td className={cn("p-2 pr-3 text-center", d.present === 0 && "text-red-600 font-bold")}>{d.present}</td>
                                                    <td className="p-2 pr-3 text-right text-amber-700">{d.avances?.toLocaleString('fr-FR')}</td>
                                                    <td className="p-2 pr-3 text-center">
                                                        <span className={cn("inline-block px-2 py-0.5 rounded-full text-[10px] font-black uppercase", d.paid ? "bg-emerald-50 text-emerald-700" : "bg-gray-100 text-gray-500")}>
                                                            {d.paid ? "Payé" : "—"}
                                                        </span>
                                                    </td>
                                                    <td className="p-2 pr-3 text-right font-bold text-[#1f6f54]">{d.net?.toLocaleString('fr-FR')}</td>
                                                </tr>
                                            </React.Fragment>
                                        )
                                    })}
                                </tbody>
                            </table>
                        </div>
                    </Card>
                </div>
            </main>
        </div>
    )
}
