"use client"

import { Sidebar } from "@/components/sidebar"
import { Card } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Edit, Shield, Save, Plus, Trash2, Loader2, Eye, EyeOff, Ban, UserCheck, Search, CheckCircle2, Circle, LayoutGrid, X } from "lucide-react"

import { useState, useEffect, useRef } from "react"
import { gql, useQuery, useMutation } from "@apollo/client"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { cn } from "@/lib/utils"
import Swal from "@/lib/nice-swal"

const GET_MANAGERS = gql`
  query GetLogins {
    getLogins {
      id
      username
      role
      photo
      permissions
      full_name
    }
  }
`

const UPDATE_ACCOUNT = gql`
  mutation UpdateLoginAccount($id: ID!, $username: String, $password: String, $role: String, $permissions: String) {
    updateLoginAccount(id: $id, username: $username, password: $password, role: $role, permissions: $permissions) {
      id
      username
      role
      permissions
    }
  }
`

const CREATE_ACCOUNT = gql`
  mutation CreateLoginAccount($username: String!, $password: String!, $role: String!, $permissions: String) {
    createLoginAccount(username: $username, password: $password, role: $role, permissions: $permissions) {
      id
      username
      role
      permissions
    }
  }
`

const DELETE_ACCOUNT = gql`
  mutation DeleteLoginAccount($id: ID!) {
    deleteLoginAccount(id: $id)
  }
`

const BLOCK_ACCOUNT = gql`
  mutation BlockLoginAccount($id: ID!, $blocked: Boolean!) {
    blockLoginAccount(id: $id, blocked: $blocked) {
      id
      username
      full_name
    }
  }
`

const initialPermissions = {
    sidebar: {
        dashboard: true,
        attendance: true,
        employees: true,
        schedule: true,
        calendar: true,
        payroll: true,
        fiche_payroll: true,
        notebook: true,
        finance: true,
        advances: true,
    },
    dashboard: {
        total_personnel: true,
        presence_actuelle: true,
        en_retard: true,
        absences: true,
        les_avances: true,
        reste_a_payer: true
    },
    attendance: {
        top_performers: true,
        pardon: true
    },
    employees: {
        add_employee: true,
        view_salary: false
    },
    payroll: {
        // Stats
        stats_total_base: true,
        stats_avances: true,
        stats_net_global: true,
        stats_extras: true,
        stats_doublages: true,

        // Actions
        action_extra: true,
        action_doublage: true,
        action_rapport: true,

        // Table Columns
        col_employee: true,
        col_base: true,
        col_abs_days: true,
        col_primes: true,
        col_extra: true,
        col_doublage: true,
        col_retenues: true,
        col_avance: true,
        col_net: true,
        col_action: true, // "Payer" button / Details
        user_details_modal: true,
    },
    advances: {
        stats_hidden: false
    },
    notifications: {
        view: true
    }
}

// ---------------------------------------------------------------------------
// Permission catalog: single source of truth for the dialog.
// Each item maps to a real { category, key } in the saved permissions object,
// so the data shape stays identical to what the rest of the app consumes.
// `invert: true` means the stored value is the opposite of the displayed toggle
// (e.g. advances.stats_hidden === false  =>  "Statistiques visibles" is ON).
// ---------------------------------------------------------------------------
type PermItem = { category: string; key: string; label: string; desc: string; invert?: boolean }
type PermGroup = { id: string; title: string; subtitle: string; cols?: string; items: PermItem[] }

const PERMISSION_GROUPS: PermGroup[] = [
    {
        id: "sidebar",
        title: "Accès au menu",
        subtitle: "Les pages visibles dans la barre latérale",
        cols: "grid-cols-1 sm:grid-cols-2",
        items: [
            { category: "sidebar", key: "dashboard", label: "Tableau de bord", desc: "Page d'accueil et widgets" },
            { category: "sidebar", key: "attendance", label: "Présences", desc: "Pointages et retards" },
            { category: "sidebar", key: "employees", label: "Employés", desc: "Annuaire du personnel" },
            { category: "sidebar", key: "calendar", label: "Calendrier", desc: "Planning et congés" },
            { category: "sidebar", key: "payroll", label: "Paie", desc: "Tableau de paie principal" },
            { category: "sidebar", key: "fiche_payroll", label: "Fiche de présence", desc: "Fiches individuelles" },
            { category: "sidebar", key: "notebook", label: "Réclamations", desc: "Cahier de réclamations" },
            { category: "sidebar", key: "finance", label: "Chiffres de paie", desc: "Statistiques financières" },
            { category: "sidebar", key: "advances", label: "Avances", desc: "Gestion des acomptes" },
        ],
    },
    {
        id: "dashboard",
        title: "Widgets du tableau de bord",
        subtitle: "Les cartes affichées sur la page d'accueil",
        cols: "grid-cols-1 sm:grid-cols-2",
        items: [
            { category: "dashboard", key: "total_personnel", label: "Total personnel", desc: "Nombre d'employés" },
            { category: "dashboard", key: "presence_actuelle", label: "Présence", desc: "Présents aujourd'hui" },
            { category: "dashboard", key: "en_retard", label: "En retard", desc: "Retards du jour" },
            { category: "dashboard", key: "absences", label: "Absences", desc: "Absents du jour" },
            { category: "dashboard", key: "les_avances", label: "Les avances", desc: "Acomptes en cours" },
            { category: "dashboard", key: "reste_a_payer", label: "Reste à payer", desc: "Solde restant dû" },
        ],
    },
    {
        id: "payroll_stats",
        title: "Statistiques de paie",
        subtitle: "Les totaux affichés en haut de la page Paie",
        cols: "grid-cols-1 sm:grid-cols-2",
        items: [
            { category: "payroll", key: "stats_total_base", label: "Salaires de base", desc: "Total des salaires bruts" },
            { category: "payroll", key: "stats_avances", label: "Total avances", desc: "Somme des acomptes" },
            { category: "payroll", key: "stats_net_global", label: "Net global", desc: "Total net à payer" },
            { category: "payroll", key: "stats_extras", label: "Total extras", desc: "Somme des extras" },
            { category: "payroll", key: "stats_doublages", label: "Doublages", desc: "Somme des doublages" },
        ],
    },
    {
        id: "actions",
        title: "Actions autorisées",
        subtitle: "Ce que le compte peut faire (boutons et droits sensibles)",
        cols: "grid-cols-1 sm:grid-cols-2",
        items: [
            { category: "payroll", key: "action_extra", label: "Bouton Extra", desc: "Ajouter un extra" },
            { category: "payroll", key: "action_doublage", label: "Bouton Doublage", desc: "Ajouter un doublage" },
            { category: "payroll", key: "action_rapport", label: "Bouton Rapport", desc: "Générer un rapport" },
            { category: "employees", key: "add_employee", label: "Ajouter un employé", desc: "Créer une fiche employé" },
            { category: "attendance", key: "pardon", label: "Pardonner un retard", desc: "Annuler un retard" },
            { category: "advances", key: "stats_hidden", label: "Stats avances visibles", desc: "Voir les totaux d'avances", invert: true },
            { category: "employees", key: "view_salary", label: "Voir les salaires", desc: "Salaires dans l'annuaire" },
            { category: "notifications", key: "view", label: "Voir les notifications", desc: "Cloche de notifications" },
        ],
    },
    {
        id: "columns",
        title: "Colonnes du tableau de paie",
        subtitle: "Les colonnes visibles dans le tableau de paie",
        cols: "grid-cols-2 sm:grid-cols-3",
        items: [
            { category: "payroll", key: "col_employee", label: "Employé", desc: "Nom de l'employé" },
            { category: "payroll", key: "col_base", label: "Base", desc: "Salaire de base" },
            { category: "payroll", key: "col_abs_days", label: "Absences", desc: "Jours d'absence" },
            { category: "payroll", key: "col_primes", label: "Primes", desc: "Colonne primes" },
            { category: "payroll", key: "col_extra", label: "Extra", desc: "Colonne extras" },
            { category: "payroll", key: "col_doublage", label: "Doublage", desc: "Colonne doublages" },
            { category: "payroll", key: "col_retenues", label: "Retenues", desc: "Déductions" },
            { category: "payroll", key: "col_avance", label: "Avance", desc: "Colonne avances" },
            { category: "payroll", key: "col_net", label: "Net", desc: "Net à payer" },
            { category: "payroll", key: "col_action", label: "Payer", desc: "Bouton de paiement" },
            { category: "payroll", key: "user_details_modal", label: "Détails", desc: "Ouvrir les détails" },
        ],
    },
]

// Read/write a single permission, honoring the `invert` flag.
const readPerm = (permissions: any, item: PermItem): boolean => {
    const raw = permissions?.[item.category]?.[item.key]
    const fallback = item.invert ? false : true
    const value = raw === undefined ? fallback : !!raw
    return item.invert ? !value : value
}

export default function ManagementPage() {
    const { data, loading, refetch } = useQuery(GET_MANAGERS, {
        fetchPolicy: "network-only"
    })

    const managers = data?.getLogins || []

    const [selectedUser, setSelectedUser] = useState<any>(null)
    const [permissions, setPermissions] = useState<any>(initialPermissions)
    const [isDialogOpen, setIsDialogOpen] = useState(false)
    const [editPassword, setEditPassword] = useState("")
    const [editRole, setEditRole] = useState("manager")
    const [editUsername, setEditUsername] = useState("")
    const [isAddMode, setIsAddMode] = useState(false)
    const [showPassword, setShowPassword] = useState(false)
    // Departments (teams) this account may see and work on. Manager: only these. Admin: empty = all of them.
    const [teams, setTeams] = useState<string[]>([])
    const [scopes, setScopes] = useState<Record<string, string[]>>({})
    const [scope, setScope] = useState<string[]>([])
    const pendingScope = useRef<{ username: string; list: string[] } | null>(null)
    const loadScopes = async () => {
        const d = await fetch("/api/admin/espace/accounts", { cache: "no-store" }).then((r) => r.json()).catch(() => null)
        if (!d?.ok) return
        setTeams(d.departments || [])
        setScopes(Object.fromEntries((d.accounts || []).map((a: any) => [String(a.username).toLowerCase(), a.departments || []])))
    }
    useEffect(() => { loadScopes() }, [])
    const applyScope = async () => {
        const p = pendingScope.current
        pendingScope.current = null
        if (!p) return
        const d = await fetch("/api/admin/espace/accounts/scope", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: p.username, departments: p.list }) }).then((r) => r.json()).catch(() => null)
        if (!d?.ok) Swal.fire({ icon: 'error', title: 'Départements non enregistrés', text: d?.message || "Le compte est enregistré, mais pas ses départements. Réessayez.", confirmButtonColor: '#1f6f54' })
        loadScopes()
    }

    const [updateAccount, { loading: isUpdating }] = useMutation(UPDATE_ACCOUNT, {
        onCompleted: (data) => {
            setIsDialogOpen(false)
            refetch()
            applyScope()
            Swal.fire({
                icon: 'success',
                title: 'Compte mis à jour',
                text: 'Compte mis à jour avec succès',
                confirmButtonColor: '#1f6f54',
            })

            // Sync current user session if editing self
            const updatedUser = data?.updateLoginAccount;
            const currentUser = typeof window !== 'undefined' ? JSON.parse(localStorage.getItem('palmariom_user') || 'null') : null;
            if (currentUser && updatedUser && currentUser.username === updatedUser.username) {
                // Update local session
                const newSessionUser = {
                    ...currentUser,
                    name: updatedUser.username,
                    username: updatedUser.username,
                    role: updatedUser.role,
                    permissions: updatedUser.permissions
                };
                localStorage.setItem('palmariom_user', JSON.stringify(newSessionUser));
                window.dispatchEvent(new CustomEvent("userChanged"));
            }
        },
        onError: (error) => {
            Swal.fire({
                icon: 'error',
                title: 'Erreur',
                text: "Erreur lors de la mise à jour: " + error.message,
                confirmButtonColor: '#1f6f54',
            })
        }
    })

    const [createAccount, { loading: isCreating }] = useMutation(CREATE_ACCOUNT, {
        onCompleted: (data) => {
            setIsDialogOpen(false)
            refetch()
            applyScope()
            Swal.fire({
                icon: 'success',
                title: 'Compte créé',
                text: 'Compte créé avec succès',
                confirmButtonColor: '#1f6f54',
            })

            // Sync if matched
            const newUser = data?.createLoginAccount;
            const currentUser = typeof window !== 'undefined' ? JSON.parse(localStorage.getItem('palmariom_user') || 'null') : null;
            if (currentUser && newUser && currentUser.username === newUser.username) {
                const newSessionUser = {
                    ...currentUser,
                    name: newUser.username,
                    username: newUser.username,
                    role: newUser.role,
                    permissions: newUser.permissions
                };
                localStorage.setItem('palmariom_user', JSON.stringify(newSessionUser));
                window.dispatchEvent(new CustomEvent("userChanged"));
            }
        },
        onError: (error) => {
            Swal.fire({
                icon: 'error',
                title: 'Erreur',
                text: "Erreur lors de la création: " + error.message,
                confirmButtonColor: '#1f6f54',
            })
        }
    })

    const isSubmitting = isUpdating || isCreating;

    const [deleteAccount] = useMutation(DELETE_ACCOUNT, {
        onCompleted: () => {
            refetch()
            Swal.fire({
                icon: 'success',
                title: 'Compte supprimé',
                text: 'Compte supprimé avec succès',
                confirmButtonColor: '#1f6f54',
            })
        }
    })

    const [blockAccount, { loading: isBlocking }] = useMutation(BLOCK_ACCOUNT, {
        onCompleted: (data) => {
            refetch()
            const isBlocked = data?.blockLoginAccount?.full_name?.toLowerCase() === 'block';
            Swal.fire({
                icon: 'success',
                title: isBlocked ? 'Compte bloqué' : 'Compte débloqué',
                text: isBlocked ? 'Compte bloqué avec succès' : 'Compte débloqué avec succès',
                confirmButtonColor: '#1f6f54',
            })
        },
        onError: (error) => {
            Swal.fire({
                icon: 'error',
                title: 'Erreur',
                text: error.message,
                confirmButtonColor: '#1f6f54',
            })
        }
    })

    const handleBlockToggle = (manager: any, e: any) => {
        e.stopPropagation()
        const isCurrentlyBlocked = manager.full_name?.toLowerCase() === 'block';
        const action = isCurrentlyBlocked ? "débloquer" : "bloquer";
        Swal.fire({
            title: `${isCurrentlyBlocked ? 'Débloquer' : 'Bloquer'} ce compte ?`,
            text: `Êtes-vous sûr de vouloir ${action} ce compte ?`,
            icon: 'warning',
            showCancelButton: true,
            confirmButtonColor: isCurrentlyBlocked ? '#059669' : '#dc2626',
            cancelButtonColor: '#6b7280',
            confirmButtonText: isCurrentlyBlocked ? 'Oui, débloquer' : 'Oui, bloquer',
            cancelButtonText: 'Annuler',
        }).then((result) => {
            if (result.isConfirmed) {
                blockAccount({ variables: { id: manager.id, blocked: !isCurrentlyBlocked } })
            }
        })
    }

    const handleOpenPermissions = (user: any) => {
        setIsAddMode(false)
        setPermSearch("")
        setSelectedUser(user)
        setEditUsername(user.username)
        setEditRole(user.role)
        setEditPassword("")
        setScope(scopes[String(user.username).toLowerCase()] || [])
        if (user.permissions) {
            try {
                const parsed = JSON.parse(user.permissions) || {};
                setPermissions({
                    ...initialPermissions,
                    ...parsed,
                    sidebar: { ...initialPermissions.sidebar, ...(parsed.sidebar || {}) },
                    dashboard: { ...initialPermissions.dashboard, ...(parsed.dashboard || {}) },
                    attendance: { ...initialPermissions.attendance, ...(parsed.attendance || {}) },
                    employees: { ...initialPermissions.employees, ...(parsed.employees || {}) },
                    payroll: { ...initialPermissions.payroll, ...(parsed.payroll || {}) },
                    advances: { ...initialPermissions.advances, ...(parsed.advances || {}) },
                    notifications: { ...initialPermissions.notifications, ...(parsed.notifications || {}) },
                })
            } catch (e) {
                setPermissions(initialPermissions)
            }
        } else {
            setPermissions(initialPermissions)
        }
        setIsDialogOpen(true)
    }

    const handleOpenAdd = () => {
        setIsAddMode(true)
        setPermSearch("")
        setSelectedUser(null)
        setEditUsername("")
        setEditRole("manager")
        setEditPassword("")
        setScope([])
        setPermissions(initialPermissions)
        setIsDialogOpen(true)
    }

    const handleSave = () => {
        if (editRole === "manager" && teams.length > 0 && scope.length === 0) {
            Swal.fire({ icon: 'warning', title: 'Choisissez un département', text: "Un manager ne voit que les départements qu'on lui donne. Choisissez-en au moins un, ou « Tous ».", confirmButtonColor: '#1f6f54' })
            return
        }
        pendingScope.current = { username: editUsername, list: scope.filter((d) => teams.includes(d)) }
        const variables = {
            id: selectedUser?.id,
            username: editUsername,
            password: editPassword || undefined,
            role: editRole,
            permissions: JSON.stringify(permissions)
        }

        if (isAddMode) {
            if (!editUsername || !editPassword) {
                Swal.fire({
                    icon: 'warning',
                    title: 'Champs requis',
                    text: "Nom d'utilisateur et mot de passe requis",
                    confirmButtonColor: '#1f6f54',
                })
                return
            }
            createAccount({
                variables: {
                    username: editUsername,
                    password: editPassword,
                    role: editRole,
                    permissions: JSON.stringify(permissions)
                }
            })
        } else {
            // First time enabling access for a personnel record (no login row yet)
            // and no password typed: the backend defaults the password to the username.
            const isFirstTimeLogin = String(selectedUser?.id || "").startsWith("user-")
            if (isFirstTimeLogin && !editPassword) {
                Swal.fire({
                    title: "Premier accès pour ce compte",
                    html: `Aucun mot de passe n'est défini.<br/>Le mot de passe sera initialisé à : <b>${editUsername}</b><br/><span style="font-size:12px;color:#4d665d">(modifiable plus tard)</span>`,
                    icon: "info",
                    showCancelButton: true,
                    confirmButtonColor: "#1f6f54",
                    cancelButtonColor: "#6b7280",
                    confirmButtonText: "Continuer",
                    cancelButtonText: "Annuler",
                }).then((result) => {
                    if (result.isConfirmed) {
                        updateAccount({
                            variables: {
                                id: selectedUser.id,
                                username: editUsername,
                                password: editPassword || undefined,
                                role: editRole,
                                permissions: JSON.stringify(permissions)
                            }
                        })
                    }
                })
                return
            }

            updateAccount({
                variables: {
                    id: selectedUser.id,
                    username: editUsername,
                    password: editPassword || undefined,
                    role: editRole,
                    permissions: JSON.stringify(permissions)
                }
            })
        }
    }

    const handleDelete = (id: string, e: any) => {
        e.stopPropagation()
        Swal.fire({
            title: 'Supprimer ce compte ?',
            text: 'Êtes-vous sûr de vouloir supprimer ce compte ?',
            icon: 'warning',
            showCancelButton: true,
            confirmButtonColor: '#dc2626',
            cancelButtonColor: '#6b7280',
            confirmButtonText: 'Oui, supprimer',
            cancelButtonText: 'Annuler',
        }).then((result) => {
            if (result.isConfirmed) {
                deleteAccount({ variables: { id } })
            }
        })
    }

    const [permSearch, setPermSearch] = useState("")

    // Set a stored permission to an explicit boolean (handles missing category).
    const setStoredPerm = (category: string, key: string, storedValue: boolean) => {
        setPermissions((prev: any) => ({
            ...prev,
            [category]: {
                ...(prev?.[category] || {}),
                [key]: storedValue,
            },
        }))
    }

    // Toggle from the user's point of view (respecting `invert`).
    const toggleItem = (item: PermItem) => {
        const displayed = readPerm(permissions, item)
        const nextDisplayed = !displayed
        setStoredPerm(item.category, item.key, item.invert ? !nextDisplayed : nextDisplayed)
    }

    // Turn an entire group on or off in one batch update.
    const setGroup = (group: PermGroup, on: boolean) => {
        setPermissions((prev: any) => {
            const next = { ...prev }
            for (const item of group.items) {
                const stored = item.invert ? !on : on
                next[item.category] = { ...(next[item.category] || {}), [item.key]: stored }
            }
            return next
        })
    }

    const groupActiveCount = (group: PermGroup) =>
        group.items.filter((item) => readPerm(permissions, item)).length

    const filterItems = (group: PermGroup) => {
        const q = permSearch.trim().toLowerCase()
        if (!q) return group.items
        return group.items.filter(
            (i) => i.label.toLowerCase().includes(q) || i.desc.toLowerCase().includes(q)
        )
    }

    if (loading) return <div className="p-10">Chargement...</div>

    return (
        <div className="flex h-screen overflow-hidden flex-col bg-[#f4f8f5] lg:flex-row">
            <Sidebar />
            <main className="flex-1 overflow-y-auto h-full px-4 sm:px-6 pt-24 pb-24 lg:p-10">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between mb-8 pb-6 border-b border-[#b9cfc4]/20">
                    <div>
                        <p className="pa-eyebrow">Administration</p>
                        <h1 className="font-[family-name:var(--font-heading)] text-3xl sm:text-4xl font-black text-[#1f6f54] uppercase tracking-tighter">
                            Gestion Accès
                        </h1>
                        <p className="text-[#4d665d] font-bold text-xs sm:text-sm uppercase tracking-widest mt-1 opacity-70">
                            Contrôle des permissions gérants
                        </p>
                    </div>
                    <Button
                        onClick={handleOpenAdd}
                        className="bg-gradient-to-r from-[#1f6f54] to-[#a67c2e] text-white hover:opacity-90 shadow-lg h-12 px-6 rounded-xl font-black uppercase tracking-widest text-xs w-full sm:w-auto"
                    >
                        <Plus className="mr-2 h-5 w-5" /> Ajouter un Compte
                    </Button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 sm:gap-6">
                    {managers.map((manager: any) => (
                        <Card
                            key={manager.id}
                            onClick={() => handleOpenPermissions(manager)}
                            className="bg-white p-5 shadow-md hover:shadow-2xl transition-all cursor-pointer border border-[#b9cfc4]/30 group relative overflow-hidden rounded-2xl active:scale-[0.98]"
                        >
                            <div className="absolute top-0 right-0 p-3 flex gap-2 sm:opacity-0 group-hover:opacity-100 transition-opacity z-10">
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    className={cn(
                                        "h-8 w-8 p-0 rounded-lg border sm:border-none",
                                        manager.full_name?.toLowerCase() === 'block'
                                            ? "text-emerald-500 hover:text-emerald-700 hover:bg-emerald-50 border-emerald-100 bg-emerald-50/50 sm:bg-transparent"
                                            : "text-orange-500 hover:text-orange-700 hover:bg-orange-50 border-orange-100 bg-orange-50/50 sm:bg-transparent"
                                    )}
                                    onClick={(e) => handleBlockToggle(manager, e)}
                                    disabled={isBlocking}
                                    title={manager.full_name?.toLowerCase() === 'block' ? "Débloquer" : "Bloquer"}
                                >
                                    {manager.full_name?.toLowerCase() === 'block' ? <UserCheck className="h-4 w-4" /> : <Ban className="h-4 w-4" />}
                                </Button>
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    className="h-8 w-8 p-0 rounded-lg text-rose-500 hover:text-rose-700 hover:bg-rose-50 border border-rose-100 sm:border-none bg-rose-50/50 sm:bg-transparent"
                                    onClick={(e) => handleDelete(manager.id, e)}
                                >
                                    <Trash2 className="h-4 w-4" />
                                </Button>
                            </div>

                            <div className="flex flex-row sm:flex-col items-center gap-4 sm:text-center">
                                <div className="h-16 w-16 sm:h-24 sm:w-24 rounded-2xl bg-gradient-to-br from-[#f4f8f5] to-[#dde9e3] border-2 border-[#1f6f54]/10 overflow-hidden flex items-center justify-center shrink-0 shadow-inner group-hover:border-[#1f6f54]/30 transition-colors">
                                    {manager.photo ? (
                                        <img src={manager.photo} alt={manager.username} className="w-full h-full object-cover" />
                                    ) : (
                                        <span className="text-2xl sm:text-3xl font-black text-[#1f6f54] uppercase">{manager.username.charAt(0)}</span>
                                    )}
                                </div>
                                <div className="min-w-0 flex-1 sm:w-full pr-20 sm:pr-0">
                                    <h3 className={cn(
                                        "font-black text-lg sm:text-xl break-words uppercase leading-tight transition-colors",
                                        manager.full_name?.toLowerCase() === 'block'
                                            ? "text-gray-400 line-through"
                                            : "text-[#12332a] group-hover:text-[#1f6f54]"
                                    )}>
                                        {manager.username}
                                    </h3>
                                    <div className="flex flex-wrap gap-1 mt-1">
                                        <span className={cn(
                                            "inline-block px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-widest border",
                                            manager.role === "admin"
                                                ? "bg-indigo-50 text-indigo-700 border-indigo-100"
                                                : "bg-amber-50 text-amber-700 border-amber-100"
                                        )}>
                                            {manager.role}
                                        </span>
                                        {manager.full_name?.toLowerCase() === 'block' && (
                                            <span className="inline-block px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-widest border bg-rose-50 text-rose-700 border-rose-100">
                                                BLOQUÉ
                                            </span>
                                        )}
                                    </div>
                                </div>
                                <div className="hidden sm:flex items-center justify-center w-full pt-4 mt-2 border-t border-[#f4f8f5]">
                                    <span className="text-[10px] font-black text-[#1f6f54] uppercase tracking-[0.2em] opacity-40 group-hover:opacity-100 transition-opacity flex items-center gap-1">
                                        <Edit className="h-3 w-3" /> Gérer l'Accès
                                    </span>
                                </div>
                            </div>
                        </Card>
                    ))}
                </div>

                {/* Permissions Modal */}
                <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
                    <DialogContent className="max-w-4xl w-[95vw] sm:w-full max-h-[90vh] overflow-y-auto bg-white border-[#b9cfc4] p-0 rounded-2xl shadow-2xl">
                        <div className="bg-gradient-to-r from-[#1f6f54] to-[#a67c2e] p-6 text-white sticky top-0 z-20 shadow-md">
                            <DialogHeader>
                                <DialogTitle className="text-2xl font-black uppercase tracking-tighter flex items-center gap-3">
                                    <Shield className="h-7 w-7" />
                                    {isAddMode ? "Nouvel Accès" : `Permissions - ${selectedUser?.username}`}
                                </DialogTitle>
                                <DialogDescription className="text-white/80 font-bold text-[10px] uppercase tracking-[0.2em] mt-1">
                                    CONFIGURATION DES DROITS D'UTILISATION
                                </DialogDescription>
                            </DialogHeader>
                        </div>

                        <div className="p-5 sm:p-8 space-y-8">
                            {/* Account Identity Section */}
                            <section className="bg-[#f4f8f5] p-5 rounded-2xl border border-[#b9cfc4]/20 shadow-inner">
                                <h3 className="text-[10px] font-black text-[#1f6f54] uppercase tracking-[0.2em] mb-4 flex items-center gap-2">
                                    <span className="w-4 h-[2px] bg-[#1f6f54]"></span> IDENTITÉ DU COMPTE
                                </h3>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                                    <div className="space-y-1.5">
                                        <Label className="text-[#4d665d] font-black text-[10px] uppercase tracking-widest ml-1">Utilisateur</Label>
                                        <Input
                                            value={editUsername}
                                            onChange={(e) => setEditUsername(e.target.value)}
                                            placeholder="Ex: admin_palmarium"
                                            autoComplete="off"
                                            className="bg-white border-[#b9cfc4]/30 h-11 font-bold text-[#12332a] focus:ring-2 focus:ring-[#1f6f54]/20"
                                            disabled={!isAddMode && String(selectedUser?.id || "").startsWith("user-")}
                                        />
                                        {!isAddMode && selectedUser && editUsername !== selectedUser.username && (
                                            <p className="text-[11px] font-semibold text-amber-700 ml-1">Ce compte devra se reconnecter avec le nouvel identifiant.</p>
                                        )}
                                    </div>
                                    <div className="space-y-1.5">
                                        <Label className="text-[#4d665d] font-black text-[10px] uppercase tracking-widest ml-1">Rôle Système</Label>
                                        <Select value={editRole} onValueChange={setEditRole}>
                                            <SelectTrigger className="w-full bg-white border-[#b9cfc4]/30 h-11 font-bold text-[#12332a] shadow-sm">
                                                <SelectValue placeholder="Choisir un rôle" />
                                            </SelectTrigger>
                                            <SelectContent className="bg-white border-[#b9cfc4]">
                                                <SelectItem value="manager">MANAGER</SelectItem>
                                                <SelectItem value="admin">ADMINISTRATEUR</SelectItem>
                                            </SelectContent>
                                        </Select>
                                    </div>
                                    <div className="space-y-1.5 sm:col-span-2">
                                        <Label className="text-[#4d665d] font-black text-[10px] uppercase tracking-widest ml-1">
                                            {isAddMode ? "Mot de passe" : "Changer le mot de passe (optionnel)"}
                                        </Label>
                                        <div className="relative">
                                            <Input
                                                type={showPassword ? "text" : "password"}
                                                value={editPassword}
                                                onChange={(e) => setEditPassword(e.target.value)}
                                                placeholder="••••••••"
                                                autoComplete="new-password"
                                                className="bg-white border-[#b9cfc4]/30 h-11 font-black tracking-widest focus:ring-2 focus:ring-[#1f6f54]/20 pr-10"
                                            />
                                            <button
                                                type="button"
                                                onClick={() => setShowPassword(!showPassword)}
                                                className="absolute right-3 top-1/2 -translate-y-1/2 text-[#1f6f54] hover:text-[#175542] focus:outline-none"
                                            >
                                                {showPassword ? (
                                                    <EyeOff className="h-4 w-4" />
                                                ) : (
                                                    <Eye className="h-4 w-4" />
                                                )}
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            </section>

                            {/* Departments this account may see */}
                            <section className="bg-[#f4f8f5]/60 border border-[#b9cfc4]/30 p-4 sm:p-5 rounded-2xl">
                                <div className="flex items-center justify-between gap-3 flex-wrap">
                                    <div>
                                        <h3 className="text-[10px] font-black uppercase tracking-widest text-[#1f6f54]">Départements visibles</h3>
                                        <p className="text-xs text-[#4d665d] mt-0.5">
                                            {editRole === "manager"
                                                ? "Ce compte ne voit et ne gère que les employés des départements choisis."
                                                : "Aucun choisi = tous les départements. Sinon, cet administrateur est limité à ceux choisis."}
                                        </p>
                                    </div>
                                    <div className="flex gap-2">
                                        <button type="button" onClick={() => setScope([...teams])} className="rounded-full border border-[#1f6f54]/40 bg-white px-3 py-1 text-[10px] font-black uppercase tracking-wider text-[#1f6f54]">Tous</button>
                                        <button type="button" onClick={() => setScope([])} className="rounded-full border border-rose-200 bg-white px-3 py-1 text-[10px] font-black uppercase tracking-wider text-rose-600">Aucun</button>
                                    </div>
                                </div>
                                <div className="mt-3 flex flex-wrap gap-2">
                                    {teams.length === 0 && <p className="text-sm text-[#4d665d]">Aucun département pour l'instant.</p>}
                                    {teams.map((d) => {
                                        const on = scope.includes(d)
                                        return (
                                            <button key={d} type="button" aria-pressed={on} onClick={() => setScope(on ? scope.filter((x) => x !== d) : [...scope, d])}
                                                className={cn("inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-sm font-bold transition", on ? "border-[#1f6f54] bg-[#1f6f54] text-white shadow-sm" : "border-[#b9cfc4] bg-white text-[#12332a] hover:border-[#1f6f54]")}>
                                                {on ? <CheckCircle2 className="h-4 w-4" /> : <Circle className="h-4 w-4 opacity-40" />}{d}
                                            </button>
                                        )
                                    })}
                                </div>
                                {editRole === "manager" && teams.length > 0 && scope.length === 0 && <p className="mt-3 text-xs font-bold text-rose-600">Sans département, ce manager ne verra aucun employé.</p>}
                            </section>

                            {/* Search across all permissions */}
                            <div className="relative">
                                <Search className="absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-[#1f6f54]/50" />
                                <Input
                                    value={permSearch}
                                    onChange={(e) => setPermSearch(e.target.value)}
                                    placeholder="Rechercher une permission…"
                                    className="bg-white border-[#b9cfc4]/30 h-12 pl-11 pr-10 font-bold text-[#12332a] focus:ring-2 focus:ring-[#1f6f54]/20"
                                />
                                {permSearch && (
                                    <button
                                        type="button"
                                        onClick={() => setPermSearch("")}
                                        className="absolute right-3 top-1/2 -translate-y-1/2 text-[#1f6f54]/50 hover:text-[#1f6f54]"
                                    >
                                        <X className="h-4 w-4" />
                                    </button>
                                )}
                            </div>

                            {/* Grouped permission sections */}
                            <div className="space-y-5">
                                {PERMISSION_GROUPS.map((group) => {
                                    const items = filterItems(group)
                                    if (items.length === 0) return null
                                    const active = groupActiveCount(group)
                                    const total = group.items.length
                                    const allOn = active === total

                                    return (
                                        <section key={group.id} className="rounded-2xl border border-[#b9cfc4]/30 bg-white overflow-hidden shadow-sm">
                                            {/* Group header */}
                                            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between bg-[#f4f8f5] px-4 sm:px-5 py-3.5 border-b border-[#b9cfc4]/30">
                                                <div className="flex items-start gap-3 min-w-0">
                                                    <div className="bg-[#1f6f54]/10 p-2 rounded-xl shrink-0">
                                                        <LayoutGrid className="h-4 w-4 text-[#1f6f54]" />
                                                    </div>
                                                    <div className="min-w-0">
                                                        <h3 className="text-sm font-black text-[#12332a] uppercase tracking-tight leading-tight">{group.title}</h3>
                                                        <p className="text-[11px] text-[#4d665d]/80 font-medium leading-tight">{group.subtitle}</p>
                                                    </div>
                                                </div>
                                                <div className="flex items-center gap-2 shrink-0">
                                                    <span className={cn(
                                                        "text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-full border",
                                                        active === 0
                                                            ? "bg-gray-50 text-gray-400 border-gray-200"
                                                            : allOn
                                                                ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                                                : "bg-amber-50 text-amber-700 border-amber-200"
                                                    )}>
                                                        {active} / {total} activées
                                                    </span>
                                                    <button
                                                        type="button"
                                                        onClick={() => setGroup(group, true)}
                                                        className="text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-full border border-emerald-200 text-emerald-700 bg-white hover:bg-emerald-50 transition-colors"
                                                    >
                                                        Tout
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => setGroup(group, false)}
                                                        className="text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-full border border-rose-200 text-rose-600 bg-white hover:bg-rose-50 transition-colors"
                                                    >
                                                        Aucun
                                                    </button>
                                                </div>
                                            </div>

                                            {/* Group items */}
                                            <div className={cn("grid gap-2 p-3 sm:p-4", group.cols || "grid-cols-1 sm:grid-cols-2")}>
                                                {items.map((item) => {
                                                    const on = readPerm(permissions, item)
                                                    return (
                                                        <button
                                                            key={item.category + "." + item.key}
                                                            type="button"
                                                            onClick={() => toggleItem(item)}
                                                            className={cn(
                                                                "flex items-center justify-between gap-2 p-3 rounded-xl border text-left transition-all",
                                                                on
                                                                    ? "bg-[#1f6f54]/5 border-[#1f6f54]/30"
                                                                    : "bg-white border-[#b9cfc4]/15 hover:border-[#1f6f54]/20"
                                                            )}
                                                        >
                                                            <span className="min-w-0">
                                                                <span className={cn(
                                                                    "block font-bold text-[13px] leading-tight truncate",
                                                                    on ? "text-[#12332a]" : "text-[#4d665d]"
                                                                )}>{item.label}</span>
                                                                <span className="block text-[10px] text-[#4d665d]/60 leading-tight truncate">{item.desc}</span>
                                                            </span>
                                                            {on
                                                                ? <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
                                                                : <Circle className="h-5 w-5 text-gray-300 shrink-0" />}
                                                        </button>
                                                    )
                                                })}
                                            </div>
                                        </section>
                                    )
                                })}

                                {PERMISSION_GROUPS.every((g) => filterItems(g).length === 0) && (
                                    <p className="text-center text-sm text-[#4d665d]/60 font-medium py-8">
                                        Aucune permission ne correspond à « {permSearch} »
                                    </p>
                                )}
                            </div>
                        </div>

                        <div className="p-6 sticky bottom-0 bg-white border-t border-[#b9cfc4]/20 flex items-center justify-end shadow-[0_-4px_20px_rgba(0,0,0,0.05)]">
                            <Button
                                onClick={handleSave}
                                disabled={isSubmitting}
                                className="bg-gradient-to-r from-[#1f6f54] to-[#a67c2e] text-white hover:opacity-90 shadow-lg px-8 py-6 h-auto font-black uppercase tracking-widest text-xs rounded-xl"
                            >
                                {isSubmitting ? (
                                    <>
                                        <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                                        TRAITEMENT...
                                    </>
                                ) : (
                                    <>
                                        <Save className="mr-2 h-5 w-5" />
                                        {isAddMode ? "CRÉER LE COMPTE" : "VALIDER LES DROITS"}
                                    </>
                                )}
                            </Button>
                        </div>
                    </DialogContent>
                </Dialog>
            </main>
        </div>
    )
}
