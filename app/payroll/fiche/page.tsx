"use client"

import { matchPerson, usePeopleIndex } from "@/lib/people-search"
import { Sidebar } from "@/components/sidebar"
import { Card } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { Search, User, ChevronRight, Lock, Loader2, CheckCircle2, Circle } from "lucide-react"
import { useState, useMemo, useEffect } from "react"
import { gql, useQuery, useMutation } from "@apollo/client"
import Link from "next/link"
import { NotificationBell } from "@/components/notification-bell"
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { cn } from "@/lib/utils"
import { getCurrentUser } from "@/lib/mock-data"
import { format } from "date-fns"
import { fr } from "date-fns/locale"
import Swal from "@/lib/nice-swal"

const GET_USERS = gql`
  query GetUsers {
    personnelStatus {
      user {
        id
        username
        departement
        role
        status
        zktime_id
        photo
      }
    }
  }
`

const BLOCK_FICHE = gql`
  mutation BlockPayrollFiche($month: String!, $userId: ID!, $block: Boolean!) {
    blockPayrollFiche(month: $month, userId: $userId, block: $block)
  }
`

export default function FicheDePaiePage() {
    const { data, loading, error } = useQuery(GET_USERS)
    const [searchTerm, setSearchTerm] = useState("")

    // Admin-only block dialog
    const [isAdmin, setIsAdmin] = useState(false)
    const [blockDialogOpen, setBlockDialogOpen] = useState(false)
    const [blockMonth, setBlockMonth] = useState(format(new Date(), "yyyy_MM"))
    const [blockAction, setBlockAction] = useState<"block" | "unblock">("block")
    const [selectedUserIds, setSelectedUserIds] = useState<string[]>([])
    const [blockSearch, setBlockSearch] = useState("")
    const [isProcessing, setIsProcessing] = useState(false)
    const [blockFiche] = useMutation(BLOCK_FICHE)

    useEffect(() => {
        const u = getCurrentUser()
        setIsAdmin(String(u?.role || "").toLowerCase() === "admin")
    }, [])

    const months = useMemo(() => {
        const list = []
        const now = new Date()
        for (let i = 0; i < 6; i++) {
            const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
            list.push({ value: format(d, "yyyy_MM"), label: format(d, "MMMM yyyy", { locale: fr }) })
        }
        return list
    }, [])

    const toggleUser = (id: string) => {
        setSelectedUserIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id])
    }

    const handleApplyBlock = async () => {
        if (selectedUserIds.length === 0 || isProcessing) return
        setIsProcessing(true)
        try {
            for (const uid of selectedUserIds) {
                await blockFiche({ variables: { month: blockMonth, userId: String(uid), block: blockAction === "block" } })
            }
            setBlockDialogOpen(false)
            setSelectedUserIds([])
            Swal.fire({
                icon: "success",
                title: blockAction === "block" ? "Fiches bloquées" : "Fiches débloquées",
                text: blockAction === "block"
                    ? `${selectedUserIds.length} fiche(s) bloquée(s) pour les managers.`
                    : `${selectedUserIds.length} fiche(s) débloquée(s).`,
                confirmButtonColor: "#1f6f54",
            })
        } catch (e: any) {
            Swal.fire({ icon: "error", title: "Erreur", text: e.message || "Action impossible.", confirmButtonColor: "#1f6f54" })
        } finally {
            setIsProcessing(false)
        }
    }

    const allUsers = useMemo(() => {
        if (!data?.personnelStatus) return []
        return data.personnelStatus.map((p: any) => p.user).filter((u: any) => u.role !== "admin")
    }, [data])

    const people = usePeopleIndex()
    const users = useMemo(() => {
        return allUsers.filter((u: any) =>
            matchPerson(searchTerm, people, u.id, u.username, u.departement)
        )
    }, [allUsers, searchTerm, people])

    const blockDialogUsers = useMemo(() => {
        const q = blockSearch.trim().toLowerCase()
        if (!q) return allUsers
        return allUsers.filter((u: any) =>
            matchPerson(q, people, u.id, u.username, u.departement)
        )
    }, [allUsers, blockSearch])

    if (error) return (
        <div className="flex h-screen bg-[#f4f8f5]">
            <Sidebar />
            <main className="flex-1 p-10 text-red-600 font-bold">
                Erreur de chargement: {error.message}
            </main>
        </div>
    )

    return (
        <div className="flex h-screen overflow-hidden flex-col bg-[#f4f8f5] lg:flex-row">
            <Sidebar />
            <main className="flex-1 overflow-y-auto pt-16 lg:pt-0">
                <div className="border-b border-[#b9cfc4] bg-white p-6 sm:p-8 lg:p-10 shadow-sm">
                    <div className="flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                            <p className="pa-eyebrow">Paie</p>
                            <h1 className="font-[family-name:var(--font-heading)] text-3xl sm:text-4xl lg:text-5xl font-bold text-[#1f6f54]">
                                Fiches de Présence
                            </h1>
                            <p className="mt-2 text-base sm:text-lg lg:text-xl text-[#4d665d]">
                                Sélectionnez un employé pour voir sa fiche détaillée
                            </p>
                        </div>
                        <div className="flex items-center gap-3">
                            {isAdmin && (
                                <Button
                                    onClick={() => { setSelectedUserIds([]); setBlockAction("block"); setBlockDialogOpen(true) }}
                                    className="bg-red-50 text-red-600 border-2 border-red-300 hover:bg-red-100 font-bold flex items-center gap-2 h-11 px-5"
                                >
                                    <Lock className="h-5 w-5" /> Bloquer (Managers)
                                </Button>
                            )}
                            <NotificationBell />
                        </div>
                    </div>
                </div>

                <div className="p-6 sm:p-8 lg:p-10">
                    <div className="mb-8 relative max-w-md">
                        <Search className="absolute left-4 top-1/2 -translate-y-1/2 h-5 w-5 text-[#1f6f54]/50" />
                        <Input
                            placeholder="Rechercher un employé..."
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            className="pl-12 bg-white border-[#b9cfc4] focus:border-[#1f6f54] h-12 text-lg rounded-xl shadow-sm"
                        />
                    </div>

                    {loading ? (
                        <div className="flex items-center justify-center p-20">
                            <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-[#1f6f54]"></div>
                        </div>
                    ) : (
                        <div className="grid gap-4 sm:gap-6 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
                            {users.map((user: any) => (
                                <Link key={user.id} href={`/payroll/fiche/${user.id}`}>
                                    <Card className="group border-[#b9cfc4] bg-white p-6 shadow-md hover:shadow-xl transition-all cursor-pointer hover:border-[#1f6f54] relative overflow-hidden">
                                        <div className="absolute top-0 right-0 p-4 opacity-0 group-hover:opacity-100 transition-opacity">
                                            <ChevronRight className="h-6 w-6 text-[#1f6f54]" />
                                        </div>
                                        <div className="flex items-center gap-5">
                                            <div className="h-14 w-14 rounded-full bg-gradient-to-br from-[#1f6f54] to-[#a67c2e] flex items-center justify-center text-white shadow-md overflow-hidden shrink-0 border border-[#b9cfc4]/30">
                                                {user.photo ? (
                                                    <img src={user.photo} alt={user.username} className="w-full h-full object-cover" />
                                                ) : (
                                                    <User className="h-7 w-7" />
                                                )}
                                            </div>
                                            <div className="min-w-0">
                                                <h3 className="font-bold text-xl text-[#12332a] truncate">{user.username}</h3>
                                                <p className="text-sm text-[#1f6f54] font-medium">{user.departement || "Non assigné"}</p>
                                                <p className="text-xs text-[#4d665d] mt-1">ID: {user.zktime_id || user.id}</p>
                                            </div>
                                        </div>
                                    </Card>
                                </Link>
                            ))}

                            {users.length === 0 && (
                                <div className="col-span-full py-20 text-center">
                                    <p className="text-xl text-[#4d665d]">Aucun employé trouvé</p>
                                </div>
                            )}
                        </div>
                    )}
                </div>

                {/* Admin-only: block fiches for managers */}
                {isAdmin && (
                    <Dialog open={blockDialogOpen} onOpenChange={setBlockDialogOpen}>
                        <DialogContent className="bg-white sm:max-w-[560px] w-[95vw] rounded-[2rem] p-0 overflow-hidden border-none shadow-2xl max-h-[88vh] flex flex-col">
                            <div className="bg-gradient-to-r from-[#1f6f54] to-[#a67c2e] p-6 text-white shrink-0">
                                <DialogTitle className="text-xl font-black uppercase tracking-tight flex items-center gap-3">
                                    <Lock className="h-6 w-6" /> Bloquer les Fiches (Managers)
                                </DialogTitle>
                                <DialogDescription className="text-white/80 font-bold text-[11px] uppercase tracking-[0.15em] mt-1">
                                    Choisir le mois et les employés
                                </DialogDescription>
                            </div>

                            <div className="p-5 sm:p-6 space-y-4 overflow-y-auto custom-scrollbar">
                                {/* Month + action */}
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    <div className="space-y-1.5">
                                        <label className="text-[10px] font-black uppercase tracking-widest text-[#1f6f54]">Mois</label>
                                        <Select value={blockMonth} onValueChange={setBlockMonth}>
                                            <SelectTrigger className="h-11 border-[#b9cfc4]/40 bg-[#fafcfb] font-bold text-[#12332a]">
                                                <SelectValue />
                                            </SelectTrigger>
                                            <SelectContent>
                                                {months.map(m => <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>)}
                                            </SelectContent>
                                        </Select>
                                    </div>
                                    <div className="space-y-1.5">
                                        <label className="text-[10px] font-black uppercase tracking-widest text-[#1f6f54]">Action</label>
                                        <Select value={blockAction} onValueChange={(v) => setBlockAction(v as "block" | "unblock")}>
                                            <SelectTrigger className="h-11 border-[#b9cfc4]/40 bg-[#fafcfb] font-bold text-[#12332a]">
                                                <SelectValue />
                                            </SelectTrigger>
                                            <SelectContent>
                                                <SelectItem value="block">Bloquer</SelectItem>
                                                <SelectItem value="unblock">Débloquer</SelectItem>
                                            </SelectContent>
                                        </Select>
                                    </div>
                                </div>

                                {/* Search + select all */}
                                <div className="flex items-center gap-2">
                                    <div className="relative flex-1">
                                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#1f6f54]/50" />
                                        <Input
                                            placeholder="Rechercher un employé…"
                                            value={blockSearch}
                                            onChange={(e) => setBlockSearch(e.target.value)}
                                            className="pl-9 h-10 border-[#b9cfc4]/40 bg-[#fafcfb] font-medium"
                                        />
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => setSelectedUserIds(
                                            selectedUserIds.length === blockDialogUsers.length ? [] : blockDialogUsers.map((u: any) => String(u.id))
                                        )}
                                        className="text-[10px] font-black uppercase tracking-wider px-3 py-2 rounded-lg border border-[#1f6f54]/30 text-[#1f6f54] hover:bg-[#1f6f54]/10 shrink-0"
                                    >
                                        {selectedUserIds.length === blockDialogUsers.length ? "Aucun" : "Tous"}
                                    </button>
                                </div>

                                {/* Employee list */}
                                <div className="border border-[#b9cfc4]/30 rounded-2xl divide-y divide-[#b9cfc4]/15 max-h-[300px] overflow-y-auto custom-scrollbar">
                                    {blockDialogUsers.map((u: any) => {
                                        const on = selectedUserIds.includes(String(u.id))
                                        return (
                                            <button
                                                key={u.id}
                                                type="button"
                                                onClick={() => toggleUser(String(u.id))}
                                                className={cn("w-full flex items-center gap-3 text-left p-3 transition-colors", on ? "bg-[#1f6f54]/5" : "hover:bg-[#f4f8f5]/70")}
                                            >
                                                <div className="h-9 w-9 rounded-full bg-gradient-to-br from-[#1f6f54] to-[#a67c2e] flex items-center justify-center text-white overflow-hidden shrink-0">
                                                    {u.photo ? <img src={u.photo} alt={u.username} className="w-full h-full object-cover" /> : <User className="h-4 w-4" />}
                                                </div>
                                                <div className="min-w-0 flex-1">
                                                    <p className="font-bold text-sm text-[#12332a] truncate">{u.username}</p>
                                                    <p className="text-[11px] text-[#1f6f54]">{u.departement || "Non assigné"}</p>
                                                </div>
                                                {on
                                                    ? <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
                                                    : <Circle className="h-5 w-5 text-gray-300 shrink-0" />}
                                            </button>
                                        )
                                    })}
                                    {blockDialogUsers.length === 0 && (
                                        <p className="text-center text-sm text-[#4d665d]/60 py-6">Aucun employé</p>
                                    )}
                                </div>
                            </div>

                            <div className="p-4 sm:p-5 bg-white border-t border-[#b9cfc4]/20 flex items-center justify-between gap-3 shrink-0">
                                <span className="text-xs font-bold text-[#4d665d]">{selectedUserIds.length} sélectionné(s)</span>
                                <div className="flex items-center gap-2">
                                    <Button variant="link" onClick={() => setBlockDialogOpen(false)} className="text-[#1f6f54]/50 font-black uppercase text-xs">Annuler</Button>
                                    <Button
                                        onClick={handleApplyBlock}
                                        disabled={isProcessing || selectedUserIds.length === 0}
                                        className={cn(
                                            "font-bold flex items-center gap-2 px-6",
                                            blockAction === "block" ? "bg-red-600 text-white hover:bg-red-700" : "bg-emerald-600 text-white hover:bg-emerald-700"
                                        )}
                                    >
                                        {isProcessing ? <Loader2 className="h-5 w-5 animate-spin" /> : <Lock className="h-5 w-5" />}
                                        {blockAction === "block" ? "Bloquer" : "Débloquer"}
                                    </Button>
                                </div>
                            </div>
                        </DialogContent>
                    </Dialog>
                )}
            </main>
        </div>
    )
}
