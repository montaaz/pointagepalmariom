"use client"

import { useForecast } from "@/lib/use-forecast"
import { Sidebar } from "@/components/sidebar"
import { Card } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogFooter,
    DialogDescription,
} from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { ChevronLeft, FileText, Printer, Save, RefreshCw, AlertCircle, TrendingUp, TrendingDown, Wallet, CheckCircle, XCircle, Loader2, RotateCcw, Clock, Edit2, History, Lock, Unlock } from "lucide-react"
import { useState, useMemo, useEffect } from "react"
import { gql, useQuery, useMutation } from "@apollo/client"
import { useParams, useRouter, useSearchParams } from "next/navigation"
import { format, startOfMonth, endOfMonth, eachDayOfInterval, isSameMonth, getDaysInMonth } from "date-fns"
import { fr } from "date-fns/locale"
import { NotificationBell } from "@/components/notification-bell"
import { cn } from "@/lib/utils"
import { getCurrentUser } from "@/lib/mock-data"
import Swal from "@/lib/nice-swal"

const GET_USER_DATA = gql`
  query GetUserData($userId: ID!) {
    getUser(id: $userId) {
      id
      username
      departement
      role
      base_salary
      phone
      cin
      permissions
      nbmonth
      is_coupure
    }
  }
`

const GET_PAYROLL = gql`
  query GetPayroll($month: String!, $userId: ID) {
    getPayroll(month: $month, userId: $userId) {
      id
      date
      present
      acompte
      extra
      prime
      infraction
      mise_a_pied
      retard
      remarque
      doublage
      clock_in
      clock_out
      p1_in
      p1_out
      p2_in
      p2_out
      paid
      salaire_net
      log
      block
      auto_infraction
    }
  }
`

const INIT_PAYROLL = gql`
  mutation InitPayroll($month: String!) {
    initPayrollMonth(month: $month)
  }
`

const SYNC_ATTENDANCE = gql`
  mutation SyncAttendance($date: String, $userId: ID, $month: String) {
    syncAttendance(date: $date, userId: $userId, month: $month)
  }
`

const UPDATE_PAYROLL_RECORD = gql`
  mutation UpdatePayrollRecord($month: String!, $id: ID!, $input: PayrollInput!) {
    updatePayrollRecord(month: $month, id: $id, input: $input) {
      id
      present
      acompte
      extra
      prime
      infraction
      mise_a_pied
      retard
      remarque
      doublage
      clock_in
      clock_out
      p1_in
      p1_out
      p2_in
      p2_out
      salaire_net
      log
    }
  }
`

const PAY_USER = gql`
  mutation PayUser($month: String!, $userId: ID!, $netSalary: Float) {
    payUser(month: $month, userId: $userId, netSalary: $netSalary)
  }
`

const UNPAY_USER = gql`
  mutation UnpayUser($month: String!, $userId: ID!) {
    unpayUser(month: $month, userId: $userId)
  }
`

const UPDATE_NB_MONTH = gql`
  mutation UpdateNbMonth($userId: ID!, $nbmonth: Int!) {
    updateNbMonth(userId: $userId, nbmonth: $nbmonth)
  }
`

const BLOCK_FICHE = gql`
  mutation BlockPayrollFiche($month: String!, $userId: ID!, $block: Boolean!) {
    blockPayrollFiche(month: $month, userId: $userId, block: $block)
  }
`

export default function UserFichePage() {
    const { userId } = useParams()
    const router = useRouter()
    const searchParams = useSearchParams()
    const monthParam = searchParams?.get("month")
    const dateParam = searchParams?.get("date") // YYYY-MM-DD of the line to highlight
    const [selectedMonth, setSelectedMonth] = useState(
        monthParam && /^\d{4}_\d{2}$/.test(monthParam) ? monthParam : format(new Date(), "yyyy_MM")
    )
    const [highlightedDate, setHighlightedDate] = useState<string | null>(null)

    const { data: userData, error: userError } = useQuery(GET_USER_DATA, {
        variables: { userId: userId ? String(userId) : "" },
        skip: !userId
    })
    const user = userData?.getUser

    const { data: payrollData, refetch: refetchPayroll, loading: loadingPayroll, error: payrollError } = useQuery(GET_PAYROLL, {
        variables: {
            month: selectedMonth,
            userId: userId ? String(userId) : ""
        },
        skip: !userId,
        fetchPolicy: "cache-and-network"
    })

    if (userError) console.error("User Query Error:", userError);
    if (payrollError) console.error("Payroll Query Error:", payrollError);

    const [initPayroll] = useMutation(INIT_PAYROLL)
    const [syncAttendance, { loading: syncing }] = useMutation(SYNC_ATTENDANCE)
    const [updateRecord] = useMutation(UPDATE_PAYROLL_RECORD)
    const [payUser, { loading: paying }] = useMutation(PAY_USER)
    const [unpayUser, { loading: unpaying }] = useMutation(UNPAY_USER)
    const [updateNbMonth] = useMutation(UPDATE_NB_MONTH)
    const [blockFiche, { loading: blocking }] = useMutation(BLOCK_FICHE)

    const [nbMonth, setNbMonth] = useState<number | ''>('')
    const [infractionsRemoved, setInfractionsRemoved] = useState(false)
    const [editingId, setEditingId] = useState<string | null>(null)
    const [isOverrideDialogOpen, setIsOverrideDialogOpen] = useState(false)
    const [manualNetValue, setManualNetValue] = useState<string>("")

    const [editForm, setEditForm] = useState<any>({
        present: 1,
        acompte: 0,
        extra: 0,
        prime: 0,
        infraction: 0,
        retard: 0,
        mise_a_pied: 0,
        remarque: "",
        doublage: 0,
        clock_in: "",
        clock_out: "",
        p1_in: "",
        p1_out: "",
        p2_in: "",
        p2_out: "",
        salaire_net: 0,
        isCoupure: false
    })
    const [isEditDialogOpen, setIsEditDialogOpen] = useState(false)
    const [isSaving, setIsSaving] = useState(false)
    // Original clock times of the record being edited, to detect manual changes.
    const [originalClock, setOriginalClock] = useState<{ clock_in: string; clock_out: string }>({ clock_in: "", clock_out: "" })

    // Audit log (admin only)
    const [isAdmin, setIsAdmin] = useState(false)
    const [logDialogOpen, setLogDialogOpen] = useState(false)
    const [logEntries, setLogEntries] = useState<any[]>([])
    const [logDateLabel, setLogDateLabel] = useState("")

    useEffect(() => {
        const u = getCurrentUser()
        setIsAdmin(String(u?.role || "").toLowerCase() === "admin")
    }, [])

    // When opened from a log link (?date=...), scroll to and flash that day's row.
    useEffect(() => {
        if (loadingPayroll || !dateParam) return
        const rows = payrollData?.getPayroll || []
        if (rows.length === 0) return
        const t = setTimeout(() => {
            const el = document.getElementById(`fiche-row-${dateParam}`)
            if (el) {
                el.scrollIntoView({ behavior: "smooth", block: "center" })
                setHighlightedDate(dateParam)
                // Remove the highlight after a few seconds
                setTimeout(() => setHighlightedDate(null), 4000)
            }
        }, 350)
        return () => clearTimeout(t)
    }, [dateParam, payrollData, loadingPayroll])

    // Block managers from viewing a locked fiche (admins still see it).
    useEffect(() => {
        if (loadingPayroll) return
        const u = getCurrentUser()
        const admin = String(u?.role || "").toLowerCase() === "admin"
        const blocked = (payrollData?.getPayroll || []).some((r: any) => r.block === true)
        if (blocked && !admin) {
            Swal.fire({
                icon: "warning",
                title: "Fiche verrouillée",
                text: "Cette fiche de paie est verrouillée. Il faut contacter l'admin.",
                confirmButtonColor: "#1f6f54",
                confirmButtonText: "OK",
                allowOutsideClick: false,
                allowEscapeKey: false,
            }).then(() => {
                router.push("/payroll/fiche")
            })
        }
    }, [payrollData, loadingPayroll, router])

    const parseLog = (record: any): any[] => {
        try {
            const e = record.log ? JSON.parse(record.log) : []
            return Array.isArray(e) ? e : []
        } catch { return [] }
    }

    const openLog = (record: any) => {
        setLogEntries(parseLog(record))
        setLogDateLabel(format(new Date(record.date), "EEEE dd/MM/yyyy", { locale: fr }))
        setLogDialogOpen(true)
    }

    // Initialize nbMonth from user data
    useEffect(() => {
        if (user && user.nbmonth !== undefined) {
            setNbMonth(user.nbmonth || getDaysInMonth(new Date(selectedMonth.replace("_", "-") + "-01")))
        }
    }, [user, selectedMonth])

    const handleFieldChange = (field: string, value: any) => {
        setEditForm((prev: any) => ({ ...prev, [field]: value }))
    }

    const formatDuration = (mins: number) => {
        if (!mins || mins <= 0) return "-"
        const h = Math.floor(mins / 60)
        const m = mins % 60
        if (h > 0) {
            return m > 0 ? `${h}h ${m}m` : `${h}h`
        }
        return `${m} min`
    }

    // Convert "HH:mm" to total minutes
    const timeToMinutes = (t?: string | null) => {
        if (!t) return null
        const [h, m] = String(t).split(":").map(Number)
        if (isNaN(h)) return null
        return h * 60 + (m || 0)
    }

    // Compute worked minutes for a single day record
    const computeWorkMinutes = (r: any) => {
        const diff = (start?: string | null, end?: string | null) => {
            const s = timeToMinutes(start)
            let e = timeToMinutes(end)
            if (s === null || e === null) return 0
            if (e < s) e += 24 * 60 // crosses midnight
            return e - s
        }
        if (user?.is_coupure) {
            return diff(r.p1_in, r.p1_out) + diff(r.p2_in, r.p2_out)
        }
        return diff(r.clock_in, r.clock_out)
    }

    // Split a day's infraction into the automatic retard penalty and any manual
    // infraction added by the admin. The backend tells us the auto penalty
    // (auto_infraction = 30 DT when retard > 10 min); the manual part is the rest.
    // "Supprimer retards" removes only the automatic part; manual is always kept.
    const splitInfraction = (r: any) => {
        const total = parseFloat(r.infraction || 0)
        if (total <= 0) return { auto: 0, manual: 0 }
        const auto = Math.min(total, Math.max(0, parseFloat(r.auto_infraction || 0)))
        const manual = Math.max(0, total - auto)
        return { auto, manual }
    }
    // Infraction shown/counted for a row given the current toggle state.
    const effectiveInfraction = (r: any) => {
        const { auto, manual } = splitInfraction(r)
        return infractionsRemoved ? manual : auto + manual
    }

    // What to show in the REMARQUE column.
    // If a real note was inserted, show only the note. Otherwise keep the
    // existing fallback (ABSENT / blank). The auto-generated remark equals the
    // formatted retard duration, so we treat that as "no note".
    const displayRemark = (r: any) => {
        const note = (r.remarque || "").trim()
        const autoRetardText = r.retard > 0 ? formatDuration(r.retard) : ""
        const isAutoRemark = note === "" || note === autoRetardText
        if (!isAutoRemark) return note
        // A day that has not happened yet (or is still running) is not an absence.
        const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Tunis" }).format(new Date())
        if (String(r.date).slice(0, 10) >= today) return ""
        return r.present === 0 ? "ABSENT" : ""
    }

    // Initialize month if data empty
    useEffect(() => {
        if (!loadingPayroll && (!payrollData?.getPayroll || payrollData.getPayroll.length === 0)) {
            initPayroll({ variables: { month: selectedMonth } }).then(() => refetchPayroll())
        }
    }, [payrollData, loadingPayroll, selectedMonth, initPayroll, refetchPayroll])

    const payroll = payrollData?.getPayroll || []
    const forecastLive = useForecast(selectedMonth.replace("_", "-"))
    const isFicheBlocked = payroll.some((r: any) => r.block === true)

    // Calculations
    const stats = useMemo(() => {
        const monthDate = new Date(selectedMonth.replace("_", "-") + "-01");
        const daysInMonth = getDaysInMonth(monthDate);
        const divisor = Number(nbMonth) || daysInMonth;

        const totalPresentOnWorkDays = payroll.reduce((sum: number, r: any) => sum + (parseFloat(r.present || 0)), 0)

        const baseSalary = user?.base_salary || 0

        // USER LOGIC: (BaseSalary / Divisor) * PresentDays
        // Same paid days as « Prévision de paie » (worked + planned + paid rest + leave + corrections) when available.
        const fline = forecastLive.byId(userId)
        // One day is worth the same here as on « Paie » and « Prévision de paie ».
        const dayValue = fline && Number(fline.divisor) > 0 ? baseSalary / Number(fline.divisor) : baseSalary / divisor
        const paidDays = fline ? Number(fline.paidDays) : totalPresentOnWorkDays;
        const calculatedSalary = dayValue * paidDays;

        const totalAbsentsDisplay = daysInMonth - paidDays;

        const totalRetardMins = payroll.reduce((sum: number, r: any) => sum + (r.retard || 0), 0)
        const totalWorkMins = payroll.reduce((sum: number, r: any) => sum + computeWorkMinutes(r), 0)
        const totalAdvances = payroll.reduce((sum: number, r: any) => sum + parseFloat(r.acompte || 0), 0)
        const totalPrimes = payroll.reduce((sum: number, r: any) => sum + parseFloat(r.prime || 0), 0)
        const rawInfractions = payroll.reduce((sum: number, r: any) => sum + parseFloat(r.infraction || 0), 0)
        const totalAutoInfractions = payroll.reduce((sum: number, r: any) => sum + splitInfraction(r).auto, 0)
        const totalManualInfractions = payroll.reduce((sum: number, r: any) => sum + splitInfraction(r).manual, 0)
        // When removed, only the automatic retard penalties are dropped; manual stay.
        const totalInfractions = infractionsRemoved ? totalManualInfractions : rawInfractions
        const totalExtras = payroll.reduce((sum: number, r: any) => sum + parseFloat(r.extra || 0), 0)
        const totalDoublages = payroll.reduce((sum: number, r: any) => sum + parseFloat(r.doublage || 0), 0)

        const isPaid = payroll.some((r: any) => r.paid === true)
        const manualNetOverride = payroll.find((r: any) => (r.salaire_net || 0) > 0)?.salaire_net;

        // Net Salary: Presence - Infractions - Advances
        // With a forecast line the net is the very same figure as on « Paie » (only the automatic fines
        // taken off on this screen are given back); the old formula is kept for the other cases.
        let netSalary = fline
            ? Number(fline.net) + (infractionsRemoved ? totalAutoInfractions : 0)
            : calculatedSalary - totalInfractions - totalAdvances
        if (manualNetOverride) netSalary = manualNetOverride;

        return {
            totalDays: paidDays,
            totalAbsents: totalAbsentsDisplay,
            dayValue,
            totalRetardMins,
            totalWorkMins,
            calculatedSalary,
            totalAdvances,
            totalPrimes,
            totalInfractions,
            rawInfractions,
            totalAutoInfractions,
            totalManualInfractions,
            totalExtras,
            totalDoublages,
            netSalary,
            isPaid,
            isOverridden: !!manualNetOverride
        }
    }, [payroll, user, selectedMonth, nbMonth, infractionsRemoved, forecastLive.data])

    const handleSync = async () => {
        if (stats.isPaid) return;
        if (nbMonth !== '' && nbMonth !== user?.nbmonth) {
            await updateNbMonth({
                variables: {
                    userId: String(userId),
                    nbmonth: Number(nbMonth)
                }
            })
        }
        await syncAttendance({
            variables: {
                userId: String(userId),
                month: selectedMonth
            }
        })
        await refetchPayroll()
    }

    const handlePay = async () => {
        if (!userId || paying || unpaying) return
        try {
            await payUser({
                variables: {
                    month: selectedMonth,
                    userId: String(userId),
                    netSalary: parseFloat(stats.netSalary.toFixed(3))
                }
            })
            await refetchPayroll()
        } catch (err) { console.error("Pay Error:", err) }
    }

    const handleUnpay = async () => {
        if (!userId || paying || unpaying) return
        try {
            await unpayUser({ variables: { month: selectedMonth, userId: String(userId) } })
            await refetchPayroll()
        } catch (err) { console.error("Unpay Error:", err) }
    }

    const handleToggleBlock = async () => {
        if (!userId || blocking) return
        const next = !isFicheBlocked
        try {
            await blockFiche({ variables: { month: selectedMonth, userId: String(userId), block: next } })
            await refetchPayroll()
            Swal.fire({
                icon: "success",
                title: next ? "Fiche bloquée" : "Fiche débloquée",
                text: next
                    ? "Les managers ne peuvent plus ouvrir cette fiche."
                    : "Les managers peuvent de nouveau ouvrir cette fiche.",
                confirmButtonColor: "#1f6f54",
            })
        } catch (err) {
            console.error("Block Error:", err)
            Swal.fire({ icon: "error", title: "Erreur", text: "Action impossible.", confirmButtonColor: "#1f6f54" })
        }
    }

    const startEdit = (record: any) => {
        if (stats.isPaid) return;
        setEditingId(record.id)
        setOriginalClock({ clock_in: record.clock_in || "", clock_out: record.clock_out || "" })
        setEditForm({
            present: record.present,
            acompte: record.acompte || 0,
            extra: record.extra || 0,
            prime: record.prime || 0,
            infraction: record.infraction || 0,
            retard: record.retard || 0,
            mise_a_pied: record.mise_a_pied || 0,
            remarque: record.remarque || "",
            doublage: record.doublage || 0,
            clock_in: record.clock_in || "",
            clock_out: record.clock_out || "",
            p1_in: record.p1_in || "",
            p1_out: record.p1_out || "",
            p2_in: record.p2_in || "",
            p2_out: record.p2_out || "",
            salaire_net: record.salaire_net || 0,
            isCoupure: !!(record.p1_in || record.p1_out || record.p2_in || record.p2_out)
        })
        setIsEditDialogOpen(true)
    }

    const saveEdit = async () => {
        if (!editingId || isSaving || stats.isPaid) return
        setIsSaving(true)
        try {
            const input: any = {
                present: parseFloat(String(editForm.present)),
                acompte: parseFloat(String(editForm.acompte || 0)),
                extra: parseFloat(String(editForm.extra || 0)),
                prime: parseFloat(String(editForm.prime || 0)),
                infraction: parseFloat(String(editForm.infraction || 0)),
                retard: parseInt(String(editForm.retard || 0)),
                mise_a_pied: parseFloat(String(editForm.mise_a_pied || 0)),
                doublage: parseFloat(String(editForm.doublage || 0)),
                remarque: editForm.remarque,
                p1_in: editForm.p1_in || null,
                p1_out: editForm.p1_out || null,
                p2_in: editForm.p2_in || null,
                p2_out: editForm.p2_out || null,
                salaire_net: parseFloat(String(editForm.salaire_net || 0))
            };

            // For non-coupure employees, only touch ENTRÉE/SORTIE if the user
            // actually changed them. Editing other fields (acompte, extra, etc.)
            // must NOT overwrite or invent a clock time.
            if (!isCoupureMode) {
                const inChanged = (editForm.clock_in || "") !== (originalClock.clock_in || "")
                const outChanged = (editForm.clock_out || "") !== (originalClock.clock_out || "")
                if (inChanged) input.clock_in = editForm.clock_in || null;
                if (outChanged) input.clock_out = editForm.clock_out || null;
            }
            await updateRecord({ variables: { month: selectedMonth, id: editingId, input } })
            setIsEditDialogOpen(false)
            setEditingId(null)
            refetchPayroll();
        } catch (err) {
            console.error("Update Error:", err)
        } finally {
            setIsSaving(false)
        }
    }

    const handleOverrideNet = async () => {
        if (payroll.length === 0) return;
        const firstId = payroll.find((r: any) => (r.salaire_net || 0) > 0)?.id || payroll[0].id;
        try {
            await updateRecord({
                variables: {
                    month: selectedMonth,
                    id: firstId,
                    input: { salaire_net: parseFloat(manualNetValue || "0") }
                }
            })
            setIsOverrideDialogOpen(false);
            refetchPayroll();
        } catch (e) {
            console.error(e);
        }
    }

    const handleResetNet = async () => {
        const overriddenRecord = payroll.find((r: any) => (r.salaire_net || 0) > 0);
        if (!overriddenRecord) {
            setIsOverrideDialogOpen(false);
            return;
        }
        try {
            await updateRecord({
                variables: {
                    month: selectedMonth,
                    id: overriddenRecord.id,
                    input: { salaire_net: 0 }
                }
            })
            setIsOverrideDialogOpen(false);
            refetchPayroll();
        } catch (e) {
            console.error(e);
        }
    }

    const months = useMemo(() => {
        const list = []
        const now = new Date()
        for (let i = 0; i < 6; i++) {
            const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
            list.push({
                value: format(d, "yyyy_MM"),
                label: format(d, "MMMM yyyy", { locale: fr })
            })
        }
        return list
    }, [])

    if (!user && !userError) return <div className="p-10 font-bold text-[#1f6f54]">Chargement...</div>
    if (userError) return <div className="p-10 text-red-600 font-bold">Erreur: {userError.message}</div>
    if (!user) return <div className="p-10 text-[#1f6f54]">Employé introuvable</div>

    const isCoupureMode = user.is_coupure;

    return (
        <div className="flex min-h-screen flex-col bg-[#f4f8f5] lg:flex-row print:block">
            <Sidebar />
            <main className="flex-1 overflow-y-auto pt-16 lg:pt-0 print:pt-0 print:overflow-visible print:w-full print:p-0 print:m-0">
                <style jsx global>{`
                    /* Flash a row when navigated to from a log link */
                    .fiche-row-highlight > td {
                        background-color: #fff3cd !important;
                        box-shadow: inset 0 0 0 9999px rgba(201, 162, 39, 0.10);
                        animation: ficheRowPulse 1s ease-in-out 3;
                    }
                    @keyframes ficheRowPulse {
                        0%, 100% { background-color: #fff3cd; }
                        50% { background-color: #ffe08a; }
                    }
                    /* Orange neon, blinking "Log" button so it's easy to spot (mobile too) */
                    .log-neon-btn {
                        background: linear-gradient(135deg, #ff8c00, #ff6a00);
                        border: 1px solid #ffae42;
                        animation: logNeonPulse 1.1s ease-in-out infinite;
                    }
                    .log-neon-btn:hover {
                        filter: brightness(1.1);
                        animation-play-state: paused;
                    }
                    @keyframes logNeonPulse {
                        0%, 100% {
                            box-shadow: 0 0 3px #ff8c00, 0 0 8px rgba(255,140,0,0.7);
                            opacity: 1;
                        }
                        50% {
                            box-shadow: 0 0 8px #ff8c00, 0 0 18px rgba(255,140,0,0.95), 0 0 26px rgba(255,106,0,0.6);
                            opacity: 0.85;
                        }
                    }
                    @media print {
                        @page {
                            size: A4 portrait;
                            margin: 0 !important; /* This removes the default browser header/footer */
                        }
                        html, body {
                            margin: 0 !important;
                            padding: 0 !important;
                            height: auto !important;
                            background: white !important;
                            overflow: visible !important;
                        }
                        .print-container {
                            width: 100% !important;
                            max-width: none !important;
                            margin: 0 !important;
                            padding: 4mm 7mm !important; /* Balanced margins */
                            overflow: visible !important;
                            transform: scale(0.92); /* Scale down so everything fits on a single page */
                            transform-origin: top left;
                        }
                        .print-container, .card-print, .summary-section {
                            page-break-inside: avoid !important;
                            break-inside: avoid !important;
                        }
                        .card-print {
                            border: 0.7pt solid #000 !important;
                            box-shadow: none !important;
                            border-radius: 0 !important;
                            padding: 4mm !important;
                            margin: 0 !important;
                            height: auto !important;
                            min-height: 0 !important;
                            overflow: visible !important;
                            display: block !important;
                        }
                        .table-container {
                            overflow: visible !important;
                            border: none !important;
                        }
                        .print-hidden, .print\:hidden {
                            display: none !important;
                        }
                        table {
                            font-size: 8pt !important;
                            border-collapse: collapse !important;
                            width: 100% !important;
                            table-layout: auto !important;
                        }
                        th, td {
                            padding: 1px 3px !important;
                            line-height: 1.1 !important;
                            border: 0.7pt solid #000 !important;
                            overflow: visible !important;
                            white-space: nowrap !important;
                        }
                        td.italic {
                            white-space: normal !important;
                            font-size: 7pt !important;
                        }
                        .summary-section {
                            margin-top: 3mm !important;
                            page-break-inside: avoid !important;
                        }
                        .signatures {
                            margin-top: 12mm !important;
                        }
                        h1, h2, h3, h4, p, span {
                            color: black !important;
                        }
                        * {
                            overflow: visible !important;
                            -webkit-print-color-adjust: exact !important;
                            print-color-adjust: exact !important;
                        }
                    }
                `}</style>
                <div className="border-b border-[#b9cfc4] bg-white p-6 sm:p-8 lg:p-10 shadow-sm print:hidden">
                    <div className="flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
                        <div className="flex items-center gap-4">
                            <Button variant="ghost" onClick={() => router.push("/payroll/fiche")} className="text-[#1f6f54] hover:bg-[#f4f8f5]">
                                <ChevronLeft className="h-6 w-6" />
                            </Button>
                            <div>
                                <p className="pa-eyebrow">Paie</p>
                                <h1 className="font-[family-name:var(--font-heading)] text-xl sm:text-3xl font-bold text-[#1f6f54] flex flex-wrap items-center gap-2 sm:gap-3">
                                    Fiche de Paie — {user.username}
                                    {stats.isPaid && <span className="text-[10px] bg-emerald-100 text-emerald-700 px-3 py-1 rounded-full border border-emerald-200 uppercase font-black tracking-widest">Payé</span>}
                                </h1>
                                <p className="text-[#4d665d]">Détails du salaire et présences</p>
                            </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                            <Select value={selectedMonth} onValueChange={setSelectedMonth}>
                                <SelectTrigger className="w-[140px] sm:w-[180px] border-[#b9cfc4] bg-[#f4f8f5]">
                                    <SelectValue placeholder="Mois" />
                                </SelectTrigger>
                                <SelectContent>{months.map(m => (<SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>))}</SelectContent>
                            </Select>
                            <div className={cn(
                                "flex items-center gap-2 bg-[#f4f8f5] border border-[#b9cfc4] rounded-md px-3 py-1",
                                stats.isPaid && "opacity-60"
                            )}>
                                <Label htmlFor="nbmonth" className="text-xs font-semibold text-[#1f6f54]">Diviseur :</Label>
                                <Input
                                    id="nbmonth"
                                    type="number"
                                    value={nbMonth}
                                    onChange={(e) => setNbMonth(parseInt(e.target.value) || 0)}
                                    disabled={stats.isPaid}
                                    title={stats.isPaid ? "Fiche verrouillée : le diviseur ne peut pas être modifié" : undefined}
                                    className="w-12 h-8 border-none bg-transparent p-0 text-center font-bold text-[#1f6f54] disabled:cursor-not-allowed"
                                />
                            </div>
                            <Button onClick={handleSync} disabled={syncing || stats.isPaid} className="bg-[#1f6f54] text-white">
                                <RefreshCw className={cn("h-5 w-5 mr-2", syncing && "animate-spin")} /> {stats.isPaid ? "Verrouillé" : "Sync"}
                            </Button>

                            <Button
                                onClick={stats.isPaid ? handleUnpay : handlePay}
                                disabled={paying || unpaying}
                                className={cn(
                                    "font-bold transition-all flex items-center gap-2 px-6",
                                    stats.isPaid
                                        ? "bg-red-50 text-red-600 border-2 border-red-200 hover:bg-red-100"
                                        : "bg-emerald-600 text-white hover:bg-emerald-700 shadow-md"
                                )}
                            >
                                {stats.isPaid ? <RotateCcw className="h-5 w-5" /> : <Wallet className="h-5 w-5" />}
                                {stats.isPaid ? "Annuler le paiement" : "Payer"}
                            </Button>

                            {/* Admin-only: block managers from this fiche. Only when Verrouillé (payé). */}
                            {isAdmin && stats.isPaid && (
                                <Button
                                    onClick={handleToggleBlock}
                                    disabled={blocking}
                                    className={cn(
                                        "font-bold transition-all flex items-center gap-2 px-6",
                                        isFicheBlocked
                                            ? "bg-red-600 text-white hover:bg-red-700 shadow-md"
                                            : "bg-red-50 text-red-600 border-2 border-red-300 hover:bg-red-100"
                                    )}
                                >
                                    {blocking ? <Loader2 className="h-5 w-5 animate-spin" /> : (isFicheBlocked ? <Unlock className="h-5 w-5" /> : <Lock className="h-5 w-5" />)}
                                    {isFicheBlocked ? "Débloquer (Managers)" : "Bloquer (Managers)"}
                                </Button>
                            )}

                            <Button onClick={() => window.print()} variant="outline" className="border-[#b9cfc4] text-[#1f6f54]">
                                <Printer className="h-5 w-5 mr-2" /> Imprimer
                            </Button>
                        </div>
                    </div>
                </div>

                <div className="p-3 sm:p-6 lg:p-10 max-w-7xl mx-auto print:p-0 print:max-w-none print:m-0 print-container">
                    <Card className={cn(
                        "border-[#12332a] shadow-xl p-3 sm:p-6 lg:p-8 print:p-2 print:border-px print:shadow-none card-print relative min-h-0 lg:min-h-[900px] print:min-h-0 overflow-hidden",
                        stats.isPaid ? "bg-gray-100/80" : "bg-white"
                    )}>
                        {stats.isPaid && (
                            <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-0 select-none opacity-[0.08] print:opacity-[0.05]">
                                <span className="text-[180px] font-black border-[20px] border-gray-900 p-20 rounded-[100px] -rotate-[35deg] tracking-[20px] uppercase">
                                    PAYÉ
                                </span>
                            </div>
                        )}
                        <div className="relative z-10 flex flex-col h-full">
                            <div className="grid grid-cols-1 sm:grid-cols-2 border border-[#12332a] text-sm sm:text-base print:text-[9.5px] mb-2">
                                <div className="p-3 sm:p-4 print:p-2 border-b sm:border-b-0 sm:border-r border-[#12332a] space-y-1">
                                    <p><strong>Nom:</strong> {user.username.split(' ').slice(1).join(' ') || user.username}</p>
                                    <p><strong>Prénom:</strong> {user.username.split(' ')[0]}</p>
                                    <p><strong>Poste:</strong> {user.departement}</p>
                                    <p><strong>Salaire Base par mois :</strong> {user.base_salary} DT</p>
                                    <p><strong>Salaire Base par jour :</strong> {stats.dayValue.toLocaleString('fr-FR', { minimumFractionDigits: 3 })} DT</p>
                                </div>
                                <div className="p-3 sm:p-4 print:p-2 space-y-1">
                                    <p><strong>Tél:</strong> {user.phone || "-"}</p>
                                    <p><strong>CIN:</strong> {user.cin || "-"}</p>
                                    <p><strong>Mois:</strong> {months.find(m => m.value === selectedMonth)?.label}</p>
                                </div>
                            </div>

                            <p className="text-[10px] text-[#1f6f54]/60 italic mb-1 sm:hidden print:hidden">← Glissez pour voir toutes les colonnes →</p>
                            <div className="table-container overflow-x-auto print:overflow-visible -mx-3 sm:mx-0 px-3 sm:px-0">
                                <table className="w-full min-w-[760px] border-collapse border border-[#12332a] print:min-w-0 print:text-[7pt] print:table-auto">
                                    <thead>
                                        <tr className="bg-[#f4f8f5]">
                                            <th className="border border-[#12332a] p-2 print:p-0.5 text-xs font-bold uppercase text-left w-24 print:w-[10%]">Date</th>
                                            <th className="border border-[#12332a] p-2 print:p-0.5 text-xs font-bold uppercase text-center w-12 print:w-[4%]">PRÉS.</th>
                                            <th className="border border-[#12332a] p-2 print:p-0.5 text-xs font-bold uppercase text-center w-12 print:w-[5%]">RET.</th>
                                            {!isCoupureMode ? (
                                                <>
                                                    <th className="border border-[#12332a] p-2 print:p-0.5 text-xs font-bold uppercase text-center w-16 print:w-[8%]">ENTRÉE</th>
                                                    <th className="border border-[#12332a] p-2 print:p-0.5 text-xs font-bold uppercase text-center w-16 print:w-[8%]">SORTIE</th>
                                                </>
                                            ) : (
                                                <>
                                                    <th className="border border-[#12332a] p-1 print:p-0.5 text-[8px] uppercase text-center print:w-[6%]">DÉB P1</th>
                                                    <th className="border border-[#12332a] p-1 print:p-0.5 text-[8px] uppercase text-center print:w-[6%]">FIN P1</th>
                                                    <th className="border border-[#12332a] p-1 print:p-0.5 text-[8px] uppercase text-center print:w-[6%]">DÉB P2</th>
                                                    <th className="border border-[#12332a] p-1 print:p-0.5 text-[8px] uppercase text-center print:w-[6%]">FIN P2</th>
                                                </>
                                            )}
                                            <th className="border border-[#12332a] p-2 print:p-0.5 text-xs font-bold uppercase text-center w-16 print:w-[6%]">HT</th>
                                            <th className="border border-[#12332a] p-2 print:p-0.5 text-xs font-bold uppercase text-right w-16 print:w-[6%]">ACOMPTE</th>
                                            <th className="border border-[#12332a] p-2 print:p-0.5 text-xs font-bold uppercase text-right w-16 print:w-[6%]">EXTRA</th>
                                            <th className="border border-[#12332a] p-2 print:p-0.5 text-xs font-bold uppercase text-right w-12 print:w-[4%]">DBL</th>
                                            <th className="border border-[#12332a] p-2 print:p-0.5 text-xs font-bold uppercase text-right w-16 print:w-[6%]">PRIME</th>
                                            <th className="border border-[#12332a] p-2 print:p-0.5 text-xs font-bold uppercase text-right w-16 print:w-[6%]">INFRACT.</th>
                                            <th className="border border-[#12332a] p-2 print:p-0.5 text-xs font-bold uppercase text-left print:w-[25%]">REMARQUE</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {payroll.map((r: any) => {
                                            const date = new Date(r.date);
                                            return (
                                                <tr key={r.id} id={`fiche-row-${r.date}`} onClick={() => !stats.isPaid && startEdit(r)} className={cn(
                                                    "cursor-pointer print:hover:bg-transparent transition-colors",
                                                    highlightedDate === r.date
                                                        ? "fiche-row-highlight"
                                                        : effectiveInfraction(r) > 0 ? "bg-red-50 hover:bg-red-100 print:bg-red-50" : "hover:bg-gray-50"
                                                )}>
                                                    <td className="border border-[#12332a] p-2 print:p-0.5 text-xs print:text-[7pt] text-left whitespace-nowrap">
                                                        <span className="font-semibold">{format(date, "dd/MM/yyyy")}</span>
                                                        <span className="block capitalize text-[10px] print:text-[6pt] text-[#4d665d]">{format(date, "eeee", { locale: fr })}</span>
                                                    </td>
                                                    <td className="border border-[#12332a] p-2 print:p-0.5 text-xs print:text-[7pt] text-center font-bold">{parseFloat(r.present || 0)}</td>
                                                    <td className="border border-[#12332a] p-2 print:p-0.5 text-xs print:text-[7pt] text-center text-red-600 font-bold">{r.retard > 0 ? formatDuration(r.retard) : "-"}</td>
                                                    {!isCoupureMode ? (
                                                        <>
                                                            {/* Show ENTRÉE/SORTIE for present days (each time shown if it exists).
                                                                On absent days a stray punch is hidden to keep it clean. */}
                                                            <td className="border border-[#12332a] p-2 print:p-0.5 text-xs print:text-[7pt] text-center font-mono">{(parseFloat(r.present || 0) > 0 && r.clock_in) ? r.clock_in : "-"}</td>
                                                            <td className="border border-[#12332a] p-2 print:p-0.5 text-xs print:text-[7pt] text-center font-mono">{(parseFloat(r.present || 0) > 0 && r.clock_out) ? r.clock_out : "-"}</td>
                                                        </>
                                                    ) : (
                                                        <>
                                                            <td className="border border-[#12332a] p-1 print:p-0.5 text-[8px] print:text-[6.5pt] text-center font-mono">{r.p1_in || "-"}</td>
                                                            <td className="border border-[#12332a] p-1 print:p-0.5 text-[8px] print:text-[6.5pt] text-center font-mono">{r.p1_out || "-"}</td>
                                                            <td className="border border-[#12332a] p-1 print:p-0.5 text-[8px] print:text-[6.5pt] text-center font-mono">{r.p2_in || "-"}</td>
                                                            <td className="border border-[#12332a] p-1 print:p-0.5 text-[8px] print:text-[6.5pt] text-center font-mono">{r.p2_out || "-"}</td>
                                                        </>
                                                    )}
                                                    <td className="border border-[#12332a] p-2 print:p-0.5 text-xs print:text-[7pt] text-center font-bold text-[#1f6f54]">{formatDuration(computeWorkMinutes(r))}</td>
                                                    <td className="border border-[#12332a] p-2 print:p-0.5 text-xs print:text-[7pt] text-right">{r.acompte > 0 ? `${r.acompte}` : ""}</td>
                                                    <td className="border border-[#12332a] p-2 print:p-0.5 text-xs print:text-[7pt] text-right text-emerald-600">{r.extra > 0 ? `${r.extra}` : ""}</td>
                                                    <td className="border border-[#12332a] p-2 print:p-0.5 text-xs print:text-[7pt] text-right text-cyan-600 font-bold">{r.doublage > 0 ? `${r.doublage}` : ""}</td>
                                                    <td className="border border-[#12332a] p-2 print:p-0.5 text-xs print:text-[7pt] text-right text-blue-600">{r.prime > 0 ? `${r.prime}` : ""}</td>
                                                    <td className="border border-[#12332a] p-2 print:p-0.5 text-xs print:text-[7pt] text-right text-red-600 font-bold">{effectiveInfraction(r) > 0 ? `${effectiveInfraction(r)}` : ""}</td>
                                                    <td className="border border-[#12332a] p-2 print:p-0.5 text-xs print:text-[6.5pt] italic">
                                                        <div className="flex items-center justify-between gap-2">
                                                            <span>{displayRemark(r)}</span>
                                                            {isAdmin && parseLog(r).length > 0 && (
                                                                <button
                                                                    type="button"
                                                                    onClick={(e) => { e.stopPropagation(); openLog(r); }}
                                                                    title="Voir l'historique des modifications"
                                                                    className="log-neon-btn print:hidden shrink-0 flex items-center gap-1 text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-full text-white not-italic"
                                                                >
                                                                    <History className="h-3.5 w-3.5" /> Log
                                                                </button>
                                                            )}
                                                        </div>
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                    <tfoot>
                                        {/* Single totals row: each total aligned under its column */}
                                        <tr className="bg-[#f4f8f5] font-black">
                                            <td className="border border-[#12332a] p-2 print:p-0.5 text-xs print:text-[7pt] text-left uppercase text-[#1f6f54]">TOTAUX</td>
                                            <td className="border border-[#12332a] p-2 print:p-0.5 text-xs print:text-[7pt] text-center">
                                                <span className="block text-[8px] font-bold uppercase text-[#1f6f54]/60 print:hidden">Prés. / Abs.</span>
                                                {stats.totalDays}<span className="text-red-600"> / {stats.totalAbsents}</span>
                                            </td>
                                            <td className="border border-[#12332a] p-2 print:p-0.5 text-xs print:text-[7pt] text-center text-red-600">
                                                <span className="block text-[8px] font-bold uppercase text-[#1f6f54]/60 print:hidden">Retards</span>
                                                {formatDuration(stats.totalRetardMins)}
                                            </td>
                                            {!isCoupureMode ? (
                                                <td colSpan={2} className="border border-[#12332a]"></td>
                                            ) : (
                                                <td colSpan={4} className="border border-[#12332a]"></td>
                                            )}
                                            <td className="border border-[#12332a] p-2 print:p-0.5 text-xs print:text-[7pt] text-center text-[#1f6f54]">
                                                <span className="block text-[8px] font-bold uppercase text-[#1f6f54]/60 print:hidden">Heures</span>
                                                {formatDuration(stats.totalWorkMins)}
                                            </td>
                                            <td colSpan={4} className="border border-[#12332a]"></td>
                                            <td className="border border-[#12332a] p-2 print:p-0.5 text-xs print:text-[7pt] text-right text-red-600">
                                                <span className="block text-[8px] font-bold uppercase text-[#1f6f54]/60 print:hidden">Infract.</span>
                                                {stats.totalInfractions > 0 ? stats.totalInfractions.toLocaleString('fr-FR', { minimumFractionDigits: 1 }) : ""}
                                            </td>
                                            <td className="border border-[#12332a] p-2 print:p-0.5 text-xs print:text-[7pt] text-right text-[#1f6f54]">Salaire (Présence) : {stats.calculatedSalary.toLocaleString('fr-FR', { minimumFractionDigits: 3 })} DT</td>
                                        </tr>
                                    </tfoot>
                                </table>
                            </div>

                            <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-4 summary-section print:grid-cols-2 print:text-[8pt]">
                                <div className="space-y-2">
                                    <div className="p-2 border border-dashed border-[#1f6f54]/30 rounded-lg space-y-0.5">
                                        <h4 className="text-[9px] font-black uppercase text-[#1f6f54]">Gains Hors Salaire (Espèces)</h4>
                                        <div className="flex justify-between text-xs print:text-[8.5px] font-bold text-purple-700"><span>Total Primes</span><span>{stats.totalPrimes.toLocaleString('fr-FR', { minimumFractionDigits: 1 })} DT</span></div>
                                        <div className="flex justify-between text-xs print:text-[8.5px] font-bold text-emerald-700"><span>Total Extras</span><span>{stats.totalExtras.toLocaleString('fr-FR', { minimumFractionDigits: 1 })} DT</span></div>
                                        <div className="flex justify-between text-xs print:text-[8.5px] font-black text-blue-700"><span>Total Doublages (Espèces)</span><span>{stats.totalDoublages.toLocaleString('fr-FR', { minimumFractionDigits: 1 })} DT</span></div>
                                    </div>
                                </div>

                                <div className="space-y-4">
                                    <table className="w-full border-collapse border border-[#12332a]">
                                        <thead><tr className="bg-[#f4f8f5]"><th colSpan={2} className="border border-[#12332a] p-1 uppercase text-center text-red-700 font-black">Déductions & Avances</th></tr></thead>
                                        <tbody>
                                            <tr><td className="border border-[#12332a] p-1.5 print:p-0.5 font-bold">Avances (Acomptes)</td><td className="border border-[#12332a] p-1.5 print:p-0.5 text-right font-black text-red-600">-{stats.totalAdvances.toLocaleString('fr-FR', { minimumFractionDigits: 1 })} DT</td></tr>
                                            <tr>
                                                <td className="border border-[#12332a] p-1.5 print:p-0.5 font-bold">
                                                    <div className="flex items-center gap-2 flex-wrap">
                                                        <span>Infractions</span>
                                                        {stats.totalAutoInfractions > 0 && !stats.isPaid && (
                                                            <button
                                                                type="button"
                                                                onClick={() => setInfractionsRemoved(prev => !prev)}
                                                                title="Retire uniquement les infractions automatiques liées aux retards"
                                                                className={cn(
                                                                    "print:hidden text-[9px] font-black uppercase tracking-wider px-2.5 py-1 rounded-full border transition-all",
                                                                    infractionsRemoved
                                                                        ? "bg-emerald-600 text-white border-emerald-600 hover:bg-emerald-700"
                                                                        : "bg-red-50 text-red-600 border-red-200 hover:bg-red-100"
                                                                )}
                                                            >
                                                                {infractionsRemoved ? "Valider retards" : "Supprimer retards"}
                                                            </button>
                                                        )}
                                                    </div>
                                                    {infractionsRemoved && stats.totalAutoInfractions > 0 && (
                                                        <span className="block text-[9px] font-medium text-emerald-700 normal-case print:hidden">
                                                            Infractions retards ignorées · manuelles conservées
                                                        </span>
                                                    )}
                                                </td>
                                                <td className="border border-[#12332a] p-1.5 print:p-0.5 text-right font-black text-red-600">
                                                    {infractionsRemoved && stats.totalAutoInfractions > 0 ? (
                                                        <span className="flex flex-col items-end leading-tight">
                                                            <span className="text-gray-400 line-through text-[10px]">-{stats.rawInfractions.toLocaleString('fr-FR', { minimumFractionDigits: 1 })} DT</span>
                                                            <span>-{stats.totalInfractions.toLocaleString('fr-FR', { minimumFractionDigits: 1 })} DT</span>
                                                        </span>
                                                    ) : (
                                                        <>-{stats.totalInfractions.toLocaleString('fr-FR', { minimumFractionDigits: 1 })} DT</>
                                                    )}
                                                </td>
                                            </tr>
                                            <tr className={cn(
                                                "text-white",
                                                stats.isPaid ? "bg-emerald-600" : "bg-[#1f6f54]"
                                            )}>
                                                <td className="border border-[#12332a] p-2 print:p-1 text-sm font-black uppercase">
                                                    <div className="flex items-center gap-2">
                                                        {stats.isPaid ? "Payé" : "Net à Payer"}
                                                        {!stats.isPaid && <Edit2 className="h-3 w-3 cursor-pointer hover:text-white/80 print:hidden" onClick={() => { setManualNetValue(stats.netSalary.toString()); setIsOverrideDialogOpen(true); }} />}
                                                    </div>
                                                </td>
                                                <td className="border border-[#12332a] p-2 print:p-1 text-lg print:text-base text-right font-black">
                                                    {stats.netSalary.toLocaleString('fr-FR', { minimumFractionDigits: 3 })} DT
                                                </td>
                                            </tr>
                                        </tbody>
                                    </table>

                                    <div className="mt-10 flex justify-between px-6 print:mt-6 print:px-2">
                                        <div className="text-center font-bold underline text-xs print:text-[9.5px]">Signature Employeur</div>
                                        <div className="text-center font-bold underline text-xs print:text-[9.5px]">Signature Employé</div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </Card>
                </div>

                <Dialog open={isEditDialogOpen} onOpenChange={setIsEditDialogOpen}>
                    <DialogContent className="bg-white sm:max-w-[500px] w-[95vw] rounded-[2rem] p-0 overflow-hidden border-none shadow-2xl max-h-[90vh] flex flex-col">
                        <div className="p-6 sm:p-8 flex-1 overflow-y-auto custom-scrollbar space-y-6">
                            <div className="flex items-center gap-4">
                                <div className="bg-[#1f6f54]/10 p-2.5 rounded-2xl shrink-0">
                                    <FileText className="h-6 w-6 text-[#1f6f54]" />
                                </div>
                                <div>
                                    <DialogTitle className="text-2xl font-bold text-[#1f6f54] tracking-tight">Modifier la journée</DialogTitle>
                                    <DialogDescription className="text-sm text-[#1f6f54]/60 font-medium">Ajustement manuel du relevé</DialogDescription>
                                </div>
                            </div>

                            <div className="space-y-5">
                                <section>
                                    <Label className="text-[10px] font-black uppercase tracking-[0.15em] text-[#1f6f54] mb-3 block ml-1">Statut de Présence</Label>
                                    <div className="grid grid-cols-2 gap-3">
                                        <Button
                                            onClick={() => handleFieldChange('present', 1)}
                                            variant="outline"
                                            className={cn(
                                                "h-12 rounded-full border-2 transition-all gap-2 font-bold text-[13px]",
                                                editForm.present === 1
                                                    ? "bg-emerald-600 border-emerald-600 text-white shadow-lg shadow-emerald-200"
                                                    : "bg-[#fafcfb] border-[#cfdfd6] text-[#1f6f54] hover:bg-emerald-50"
                                            )}
                                        >
                                            <CheckCircle className="h-4 w-4" />
                                            PRÉSENT
                                        </Button>
                                        <Button
                                            onClick={() => handleFieldChange('present', 0)}
                                            variant="outline"
                                            className={cn(
                                                "h-12 rounded-full border-2 transition-all gap-2 font-bold text-[13px]",
                                                editForm.present === 0
                                                    ? "bg-[#ff0000] border-[#ff0000] text-white shadow-lg shadow-red-200"
                                                    : "bg-[#fafcfb] border-[#cfdfd6] text-red-600 hover:bg-red-50"
                                            )}
                                        >
                                            <XCircle className="h-4 w-4" />
                                            ABSENT
                                        </Button>
                                    </div>
                                </section>

                                <div className="grid grid-cols-2 gap-x-4 gap-y-4">
                                    <div className="space-y-1.5">
                                        <Label className="text-[10px] font-black uppercase tracking-[0.1em] text-[#1f6f54] ml-1">Retard (Min)</Label>
                                        <Input type="number" value={editForm.retard} onChange={e => handleFieldChange('retard', e.target.value)} className="h-11 rounded-2xl border-[#cfdfd6] bg-[#fafcfb]/50 focus-visible:ring-[#1f6f54] font-bold text-[#1f6f54]" />
                                    </div>
                                    <div className="space-y-1.5">
                                        <Label className="text-[10px] font-black uppercase tracking-[0.1em] text-[#1f6f54] ml-1">Mise à pied (Jours)</Label>
                                        <Input type="number" value={editForm.mise_a_pied} onChange={e => handleFieldChange('mise_a_pied', e.target.value)} className="h-11 rounded-2xl border-[#cfdfd6] bg-[#fafcfb]/50 focus-visible:ring-[#1f6f54] text-red-600 font-bold" />
                                    </div>
                                    <div className="space-y-1.5">
                                        <Label className="text-[10px] font-black uppercase tracking-[0.1em] text-[#1f6f54] ml-1">Prime (DT)</Label>
                                        <Input type="number" value={editForm.prime} onChange={e => handleFieldChange('prime', e.target.value)} className="h-11 rounded-2xl border-[#cfdfd6] bg-blue-50/20 focus-visible:ring-[#1f6f54] text-blue-700 font-bold" />
                                    </div>
                                    <div className="space-y-1.5">
                                        <Label className="text-[10px] font-black uppercase tracking-[0.1em] text-[#1f6f54] ml-1">Infraction (DT)</Label>
                                        <Input type="number" value={editForm.infraction} onChange={e => handleFieldChange('infraction', e.target.value)} className="h-11 rounded-2xl border-[#cfdfd6] bg-red-50/20 focus-visible:ring-[#1f6f54] text-red-600 font-bold" />
                                    </div>
                                    <div className="space-y-1.5">
                                        <Label className="text-[10px] font-black uppercase tracking-[0.1em] text-[#1f6f54] ml-1">Acompte (DT)</Label>
                                        <Input type="number" value={editForm.acompte} onChange={e => handleFieldChange('acompte', e.target.value)} className="h-11 rounded-2xl border-[#cfdfd6] bg-[#fafcfb]/50 focus-visible:ring-[#1f6f54] font-bold" />
                                    </div>
                                    <div className="space-y-1.5">
                                        <Label className="text-[10px] font-black uppercase tracking-[0.1em] text-[#1f6f54] ml-1">Extra (DT)</Label>
                                        <Input type="number" value={editForm.extra} onChange={e => handleFieldChange('extra', e.target.value)} className="h-11 rounded-2xl border-[#cfdfd6] bg-emerald-50/20 focus-visible:ring-[#1f6f54] text-emerald-700 font-bold" />
                                    </div>
                                    <div className="col-span-2 space-y-1.5">
                                        <Label className="text-[10px] font-black uppercase tracking-[0.1em] text-[#1f6f54] ml-1">Doublage (DT)</Label>
                                        <Input type="number" value={editForm.doublage} onChange={e => handleFieldChange('doublage', e.target.value)} className="h-11 rounded-2xl border-[#cfdfd6] bg-cyan-50/20 focus-visible:ring-[#1f6f54] text-cyan-700 font-bold" />
                                    </div>

                                    {!isCoupureMode && (
                                        <div className="col-span-2 grid grid-cols-2 gap-3 bg-[#fafcfb] p-4 rounded-[1.5rem] border border-[#cfdfd6]/50">
                                            <div className="space-y-1"><Label className="text-[9px] font-black uppercase text-[#1f6f54]">Entrée</Label><Input type="time" value={editForm.clock_in} onChange={e => handleFieldChange('clock_in', e.target.value)} className="h-10 rounded-xl border-[#cfdfd6] text-sm" /></div>
                                            <div className="space-y-1"><Label className="text-[9px] font-black uppercase text-[#1f6f54]">Sortie</Label><Input type="time" value={editForm.clock_out} onChange={e => handleFieldChange('clock_out', e.target.value)} className="h-10 rounded-xl border-[#cfdfd6] text-sm" /></div>
                                        </div>
                                    )}

                                    {isCoupureMode && (
                                        <div className="col-span-2 grid grid-cols-4 gap-2 bg-[#fafcfb] p-4 rounded-[1.5rem] border border-[#cfdfd6]/50">
                                            <div className="space-y-1"><Label className="text-[8px] font-black uppercase text-[#1f6f54]">P1 In</Label><Input type="time" value={editForm.p1_in} onChange={e => handleFieldChange('p1_in', e.target.value)} className="h-9 rounded-xl border-[#cfdfd6] text-xs p-1" /></div>
                                            <div className="space-y-1"><Label className="text-[8px] font-black uppercase text-[#1f6f54]">P1 Out</Label><Input type="time" value={editForm.p1_out} onChange={e => handleFieldChange('p1_out', e.target.value)} className="h-9 rounded-xl border-[#cfdfd6] text-xs p-1" /></div>
                                            <div className="space-y-1"><Label className="text-[8px] font-black uppercase text-[#1f6f54]">P2 In</Label><Input type="time" value={editForm.p2_in} onChange={e => handleFieldChange('p2_in', e.target.value)} className="h-9 rounded-xl border-[#cfdfd6] text-xs p-1" /></div>
                                            <div className="space-y-1"><Label className="text-[8px] font-black uppercase text-[#1f6f54]">P2 Out</Label><Input type="time" value={editForm.p2_out} onChange={e => handleFieldChange('p2_out', e.target.value)} className="h-9 rounded-xl border-[#cfdfd6] text-xs p-1" /></div>
                                        </div>
                                    )}

                                    <div className="col-span-2 space-y-1.5">
                                        <Label className="text-[10px] font-black uppercase tracking-[0.1em] text-[#1f6f54] ml-1">Notes / Remarque</Label>
                                        <Input value={editForm.remarque} onChange={e => handleFieldChange('remarque', e.target.value)} placeholder="Détails de l'ajustement..." className="h-14 rounded-2xl border-[#cfdfd6] bg-[#fafcfb]/50 focus-visible:ring-[#1f6f54]" />
                                    </div>
                                </div>
                            </div>
                        </div>

                        <div className="p-6 sm:p-8 bg-white flex items-center justify-between gap-4 border-t border-[#fafcfb] shrink-0">
                            <Button variant="link" onClick={() => setIsEditDialogOpen(false)} className="px-4 h-10 font-black uppercase tracking-widest text-[#1f6f54]/40 hover:text-[#1f6f54] text-xs">ANNULER</Button>
                            <Button onClick={saveEdit} disabled={isSaving} className="px-6 h-12 rounded-full bg-[#1f6f54] hover:bg-[#175542] text-white shadow-xl shadow-[#1f6f54]/30 flex gap-3 font-black uppercase tracking-widest text-[10px] sm:text-xs group">
                                {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-5 w-5 group-hover:scale-110 transition-transform" />}
                                ENREGISTRER
                            </Button>
                        </div>
                    </DialogContent>
                </Dialog>

                <Dialog open={isOverrideDialogOpen} onOpenChange={setIsOverrideDialogOpen}>
                    <DialogContent className="bg-white sm:max-w-[450px] rounded-[2.5rem] p-0 overflow-hidden border-none shadow-2xl">
                        <div className="p-10 space-y-8">
                            <div className="flex items-center gap-4">
                                <div className="bg-[#1f6f54]/10 p-3 rounded-2xl">
                                    <Wallet className="h-7 w-7 text-[#1f6f54]" />
                                </div>
                                <div>
                                    <DialogTitle className="text-2xl font-bold text-[#1f6f54] tracking-tight">Override Net à Payer</DialogTitle>
                                    <DialogDescription className="text-sm text-[#1f6f54]/60 font-medium">Forcer le montant final du mois</DialogDescription>
                                </div>
                            </div>

                            <div className="space-y-4 text-center">
                                <Label className="text-[11px] font-black uppercase tracking-[0.15em] text-[#1f6f54] mb-2 block">Montant Net (DT)</Label>
                                <Input
                                    type="number"
                                    value={manualNetValue}
                                    onChange={e => setManualNetValue(e.target.value)}
                                    className="h-20 rounded-[2rem] border-[#cfdfd6] bg-[#fafcfb]/50 focus-visible:ring-[#1f6f54] text-4xl font-bold text-[#1f6f54] text-center tracking-tight"
                                    placeholder="0.000"
                                />
                                <p className="text-[11px] text-[#1f6f54]/50 leading-relaxed max-w-[280px] mx-auto">
                                    En forçant ce montant, les calculs automatiques bases sur les jours de présence seront ignorés.
                                </p>
                            </div>
                        </div>

                        <div className="p-8 bg-[#fafcfb]/30 flex items-center justify-between gap-4 border-t border-[#cfdfd6]/10">
                            <Button
                                variant="ghost"
                                onClick={handleResetNet}
                                className="px-4 h-12 font-black uppercase tracking-[0.15em] text-red-500 hover:text-red-600 hover:bg-red-50 text-[10px] flex gap-2.5 rounded-full transition-all"
                            >
                                <RotateCcw className="h-4 w-4" />
                                CALCUL AUTO
                            </Button>
                            <Button
                                onClick={handleOverrideNet}
                                className="px-8 h-14 rounded-full bg-[#1f6f54] hover:bg-[#175542] text-white shadow-xl shadow-[#1f6f54]/20 flex gap-3 font-black uppercase tracking-[0.2em] text-[11px] transition-all hover:scale-[1.02] active:scale-[0.98]"
                            >
                                <Save className="h-5 w-5" />
                                MODIFIER
                            </Button>
                        </div>
                    </DialogContent>
                </Dialog>

                {/* Audit Log Dialog (admin only) */}
                <Dialog open={logDialogOpen} onOpenChange={setLogDialogOpen}>
                    <DialogContent className="bg-white sm:max-w-[520px] w-[95vw] rounded-[2rem] p-0 overflow-hidden border-none shadow-2xl max-h-[85vh] flex flex-col">
                        <div className="bg-gradient-to-r from-[#1f6f54] to-[#a67c2e] p-6 text-white shrink-0">
                            <DialogTitle className="text-xl font-black uppercase tracking-tight flex items-center gap-3">
                                <History className="h-6 w-6" /> Historique des modifications
                            </DialogTitle>
                            <DialogDescription className="text-white/80 font-bold text-[11px] uppercase tracking-[0.15em] mt-1 capitalize">
                                {logDateLabel}
                            </DialogDescription>
                        </div>
                        <div className="p-5 sm:p-6 overflow-y-auto custom-scrollbar">
                            {logEntries.length === 0 ? (
                                <p className="text-center text-sm text-[#4d665d]/60 font-medium py-10">
                                    Aucune action enregistrée pour cette journée.
                                </p>
                            ) : (
                                <ul className="space-y-3">
                                    {[...logEntries].reverse().map((e: any, i: number) => (
                                        <li key={i} className="flex gap-3 items-start p-3 rounded-2xl bg-[#fafcfb] border border-[#cfdfd6]/50">
                                            <div className="bg-[#1f6f54]/10 p-1.5 rounded-lg shrink-0 mt-0.5">
                                                <Edit2 className="h-3.5 w-3.5 text-[#1f6f54]" />
                                            </div>
                                            <div className="min-w-0">
                                                <p className="text-sm font-bold text-[#12332a] leading-snug">
                                                    <span className="text-[#1f6f54]">{e.manager}</span> {e.action}
                                                </p>
                                                <p className="text-[10px] font-medium text-[#4d665d]/60 mt-0.5">
                                                    {e.ts ? format(new Date(e.ts), "dd/MM/yyyy 'à' HH:mm", { locale: fr }) : ""}
                                                </p>
                                            </div>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </div>
                        <div className="p-4 bg-white border-t border-[#fafcfb] shrink-0 flex justify-end">
                            <Button variant="link" onClick={() => setLogDialogOpen(false)} className="px-4 h-10 font-black uppercase tracking-widest text-[#1f6f54] text-xs">Fermer</Button>
                        </div>
                    </DialogContent>
                </Dialog>
            </main>
        </div>
    )
}
