"use client"

import { pickFile } from "@/components/nice-file"
import { askConfirm } from "@/components/nice-dialogs"
import { Sidebar } from "@/components/sidebar"
import { Card } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { RoleBadge } from "@/components/role-badge"
import { AlertsPanel } from "./Alerts"
import { BellRing } from "lucide-react"
import { Search, UserPlus, Mail, Eye, Edit, X, Phone, CreditCard, Check, ChevronsUpDown, DollarSign, Camera, Upload, Trash2, AlertTriangle, Loader2, Clock, Fingerprint, Users, Building2, ShieldCheck, Lock, LayoutGrid, Rows3, CalendarDays, Copy, Network, ChevronLeft, ChevronRight, Palmtree } from "lucide-react"
import { NiceSelect } from "@/components/ui/nice-select"
import { useState, useMemo, useEffect, useRef, Suspense } from "react"
import { useSearchParams } from "next/navigation"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { NotificationBell } from "@/components/notification-bell"
import { gql, useQuery, useMutation } from "@apollo/client"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import { cn } from "@/lib/utils"
import { Switch } from "@/components/ui/switch"
import { TeamBoard, SelectionDock, MoveDialog } from "@/components/team-board"

// Define query to fetch all users and their status
// Added base_salary to the query
const GET_ALL_EMPLOYEES = gql`
  query GetAllEmployees {
    personnelStatus {
      user {
        id
        username
        role
        status
        zktime_id
        departement
        email
        phone
        cin
        cnss
        base_salary
        photo
        is_blocked
        nbmonth
        is_coupure
        is_fixed
      }
      clockIn
      clockOut
      state
      atWork
      shift
      is_blocked
        schedule {
        is_coupure
        is_fixed
        p1_in
        p1_out
        p2_in
        p2_out
        fixed_in
        fixed_out
        dim_in
        dim_out
        lun_in
        lun_out
        mar_in
        mar_out
        mer_in
        mer_out
        jeu_in
        jeu_out
        ven_in
        ven_out
        sam_in
        sam_out
      }
    }
  }
`

const ADD_USER = gql`
  mutation AddUser($input: UserInput!) {
    addUser(input: $input) {
      id
      username
      departement
    }
  }
`

const UPDATE_USER = gql`
  mutation UpdateUser($id: ID!, $input: UserInput!) {
    updateUser(id: $id, input: $input) {
      id
      username
      departement
    }
  }
`

const SET_DEPARTMENT = gql`
  mutation SetDepartment($userIds: [ID!]!, $departement: String!) {
    setDepartment(userIds: $userIds, departement: $departement)
  }
`

const DELETE_USER = gql`
  mutation DeleteUser($id: ID!) {
    deleteUser(id: $id)
  }
`

const UPLOAD_CIN_CARD = gql`
  mutation UploadCinCard($userId: ID!, $cinPhotoFront: String, $cinPhotoBack: String) {
    uploadCinCard(userId: $userId, cinPhotoFront: $cinPhotoFront, cinPhotoBack: $cinPhotoBack) {
      id
      cin_photo_front
      cin_photo_back
    }
  }
`

const GET_CIN_CARD = gql`
  query GetCinCard($userId: ID!) {
    getCinCard(userId: $userId) {
      id
      cin_photo_front
      cin_photo_back
      uploaded_at
    }
  }
`

const TOGGLE_USER_BLOCK = gql`
  mutation ToggleUserBlock($userId: ID!, $isBlocked: Boolean!) {
    toggleUserBlock(userId: $userId, isBlocked: $isBlocked) {
      id
      is_blocked
    }
  }
`

const UPDATE_USER_SCHEDULE = gql`
  mutation UpdateUserSchedule($userId: ID!, $schedule: ScheduleInput!) {
    updateUserSchedule(userId: $userId, schedule: $schedule) {
      user_id
      is_coupure
      is_fixed
      p1_in
      p1_out
      p2_in
      p2_out
      fixed_in
      fixed_out
      dim_in
      dim_out
      lun_in
      lun_out
      mar_in
      mar_out
      mer_in
      mer_out
      jeu_in
      jeu_out
      ven_in
      ven_out
      sam_in
      sam_out
    }
  }
`

import { getCurrentUser } from "@/lib/mock-data"

export default function EmployeesPage() {
  return (
    <Suspense fallback={<div className="flex h-screen w-full items-center justify-center bg-[#fafcfb] font-black uppercase tracking-widest text-[#1f6f54] animate-pulse">Chargement de l'annuaire...</div>}>
      <EmployeesContent />
    </Suspense>
  )
}

function EmployeesContent() {
  const [searchQuery, setSearchQuery] = useState("")
  const [selectedDepartment, setSelectedDepartment] = useState("all")
  const [cnssFilter, setCnssFilter] = useState("all") // all | with | without
  const [showAddDialog, setShowAddDialog] = useState(false)
  const [showEditDialog, setShowEditDialog] = useState(false)
  const [showProfileDialog, setShowProfileDialog] = useState(false)
  const [selectedEmployee, setSelectedEmployee] = useState<any | null>(null)
  const [isSaving, setIsSaving] = useState(false)

  const [openCombobox, setOpenCombobox] = useState(false)
  const [searchValue, setSearchValue] = useState("")
  const searchParams = useSearchParams()
  const userIdParam = searchParams.get("userId")

  const { data, loading, error, refetch } = useQuery(GET_ALL_EMPLOYEES, {
    fetchPolicy: "cache-first",
    nextFetchPolicy: "cache-and-network",
    notifyOnNetworkStatusChange: false,
  });

  const [addUser] = useMutation(ADD_USER);

  const currentUser = getCurrentUser();
  let permissions: any = {};
  if (currentUser?.permissions) {
    try { permissions = JSON.parse(currentUser.permissions) || {}; } catch (e) { }
  }

  const canAddEmployee = currentUser?.role === 'admin' || permissions?.employees?.add_employee !== false;

  const [updateUser] = useMutation(UPDATE_USER);

  const [formData, setFormData] = useState({
    name: "",
    email: "",
    zktecoId: "",
    department: "",
    role: "user",
    phone: "",
    cin: "",
    cnss: "",
    status: "IN" as "IN" | "OUT",
    baseSalary: "",
    photo: "",
    cinPhotoFront: "",
    cinPhotoBack: "",
    nbmonth: null as number | null,
    isCoupure: false,
    isFixed: false,
    p1_in: "08:00",
    p1_out: "12:00",
    p2_in: "14:00",
    p2_out: "18:00",
    fixed_in: "08:00",
    fixed_out: "17:00",
    dim_in: "08:00", dim_out: "17:00",
    lun_in: "08:00", lun_out: "17:00",
    mar_in: "08:00", mar_out: "17:00",
    mer_in: "08:00", mer_out: "17:00",
    jeu_in: "08:00", jeu_out: "17:00",
    ven_in: "08:00", ven_out: "17:00",
    sam_in: "08:00", sam_out: "17:00",
  })

  const [showCinPhotoDialog, setShowCinPhotoDialog] = useState(false)
  const [cinPhotoToView, setCinPhotoToView] = useState("")

  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false)

  const [uploadCinCard] = useMutation(UPLOAD_CIN_CARD);
  const [deleteUser] = useMutation(DELETE_USER, {
    onCompleted: () => {
      refetch();
      setShowDeleteConfirm(false);
      setShowEditDialog(false);
      setSelectedEmployee(null);
    }
  });

  const [toggleUserBlock] = useMutation(TOGGLE_USER_BLOCK, {
    onCompleted: () => refetch(),
    optimisticResponse: (variables) => ({
      toggleUserBlock: {
        __typename: 'User',
        id: variables.userId,
        is_blocked: variables.isBlocked
      }
    })
  });

  const [updateUserSchedule] = useMutation(UPDATE_USER_SCHEDULE);

  const { data: cinData, loading: loadingCin, refetch: refetchCin } = useQuery(GET_CIN_CARD, {
    variables: { userId: selectedEmployee?.id },
    skip: !selectedEmployee?.id,
    fetchPolicy: "network-only"
  });

  // Sync CIN photos to formData when they load and we are in edit mode
  useEffect(() => {
    if (showEditDialog && cinData?.getCinCard) {
      setFormData(prev => ({
        ...prev,
        cinPhotoFront: cinData.getCinCard.cin_photo_front || "",
        cinPhotoBack: cinData.getCinCard.cin_photo_back || ""
      }));
    }
  }, [cinData, showEditDialog]);

  // Transform Data
  const employees = useMemo(() => {
    if (!data?.personnelStatus) return [];
    return data.personnelStatus.map((p: any) => ({
      id: p.user.id,
      name: p.user.username,
      email: p.user.email || "",
      rawDepartment: p.user.departement || "",
      phone: p.user.phone || "",
      cin: p.user.cin || "",
      cnss: p.user.cnss || "",
      department: p.user.departement || "Non assigné",
      role: p.user.role || "user",
      zktecoId: p.user.zktime_id?.toString() || "",
      // Présent = a pointé aujourd'hui et sa dernière empreinte est une entrée (calculé par le serveur).
      status: p.atWork ? "IN" : "OUT",
      clockIn: p.clockIn || "",
      clockOut: p.clockOut || "",
      dayState: p.state || "",
      baseSalary: p.user.base_salary || 0,
      photo: p.user.photo || "",
      is_blocked: !!p.user.is_blocked,
      nbmonth: p.user.nbmonth || null,
      managerId: null,
      isCoupure: p.schedule?.is_coupure || false,
      isFixed: p.schedule?.is_fixed || false,
      p1_in: p.schedule?.p1_in || "08:00",
      p1_out: p.schedule?.p1_out || "12:00",
      p2_in: p.schedule?.p2_in || "14:00",
      p2_out: p.schedule?.p2_out || "18:00",
      fixed_in: p.schedule?.fixed_in || "08:00",
      fixed_out: p.schedule?.fixed_out || "17:00",
      dim_in: p.schedule?.dim_in || "08:00", dim_out: p.schedule?.dim_out || "17:00",
      lun_in: p.schedule?.lun_in || "08:00", lun_out: p.schedule?.lun_out || "17:00",
      mar_in: p.schedule?.mar_in || "08:00", mar_out: p.schedule?.mar_out || "17:00",
      mer_in: p.schedule?.mer_in || "08:00", mer_out: p.schedule?.mer_out || "17:00",
      jeu_in: p.schedule?.jeu_in || "08:00", jeu_out: p.schedule?.jeu_out || "17:00",
      ven_in: p.schedule?.ven_in || "08:00", ven_out: p.schedule?.ven_out || "17:00",
      sam_in: p.schedule?.sam_in || "08:00", sam_out: p.schedule?.sam_out || "17:00",
    }));
  }, [data]);

  // Handle auto-scroll to user from notification
  useEffect(() => {
    if (!userIdParam || employees.length === 0) return;

    // 1. Open profile if found
    const targetUser = employees.find((e: any) => e.id === userIdParam);
    if (targetUser) {
      setSelectedEmployee(targetUser);
      setShowProfileDialog(true);
    }

    // 2. Clear filters
    if (searchQuery) setSearchQuery("");
    if (selectedDepartment !== "all") setSelectedDepartment("all");
    if (cnssFilter !== "all") setCnssFilter("all");

    // 3. Poll for the card to scroll to
    let attempts = 0;
    const interval = setInterval(() => {
      const element = document.getElementById(`employee-card-${userIdParam}`);
      if (element) {
        element.scrollIntoView({ behavior: 'smooth', block: 'center' });
        element.classList.add('ring-8', 'ring-[#1f6f54]/40', 'ring-offset-4', 'transition-all', 'duration-500', 'z-20', 'relative');
        setTimeout(() => {
          element.classList.remove('ring-8', 'ring-[#1f6f54]/40', 'ring-offset-4');
        }, 5000);
        clearInterval(interval);
      }
      if (attempts++ > 20) clearInterval(interval);
    }, 200);

    return () => clearInterval(interval);
  }, [userIdParam, employees.length > 0]);

  const filteredEmployees = employees
    .filter((employee: any) => {
      const matchesSearch =
        employee.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (employee.email || "").toLowerCase().includes(searchQuery.toLowerCase()) ||
        employee.department.toLowerCase().includes(searchQuery.toLowerCase())

      const matchesDepartment = selectedDepartment === "all" || employee.department === selectedDepartment

      const hasCnss = !!(employee.cnss && String(employee.cnss).trim())
      const matchesCnss =
        cnssFilter === "all" ||
        (cnssFilter === "with" && hasCnss) ||
        (cnssFilter === "without" && !hasCnss)

      return matchesSearch && matchesDepartment && matchesCnss
    })
    .sort((a: any, b: any) => {
      if (a.is_blocked === b.is_blocked) return 0;
      return a.is_blocked ? 1 : -1;
    })

  const uniqueDepartments = useMemo(() => {
    // Départements réels : ceux des employés (nom de leur pointeuse, ou créés à la main).
    const fromEmployees = employees.map((e: any) => e.department).filter((d: string) => d && d !== "Non assigné");
    return Array.from(new Set<string>(fromEmployees)).sort((a, b) => a.localeCompare(b, "fr"));
  }, [employees]);

  // Choix du formulaire : départements réels + postes proposés par défaut.
  const formDepartments = useMemo(() =>
    Array.from(new Set<string>([...uniqueDepartments, "Caissier", "Agent sécurité", "Femme de ménage"]))
      .sort((a, b) => a.localeCompare(b, "fr")), [uniqueDepartments]);

  // « Solde congé » : read and saved through the Congés API (it adds the monthly days by itself).
  const [solde, setSolde] = useState({ value: "", initial: "", perMonth: 1.5, had: false, taken: 0, loading: false })
  const loadSolde = async (userId: string | null) => {
    if (!userId) { setSolde({ value: "", initial: "", perMonth: 1.5, had: false, taken: 0, loading: false }); return }
    setSolde((s) => ({ ...s, value: "", initial: "", loading: true }))
    try {
      const r = await fetch(`/api/admin/espace/solde?userId=${encodeURIComponent(userId)}`, { cache: "no-store" }).then((x) => x.json())
      const b = r?.balance
      const v = b?.solde ? String(b.remaining).replace(".", ",") : ""
      setSolde({ value: v, initial: v, perMonth: Number(r?.perMonth ?? 1.5), had: !!b?.solde, taken: Number(b?.solde ? b.taken : 0), loading: false })
    } catch { setSolde((s) => ({ ...s, loading: false })) }
  }
  const saveSolde = async (userId: string) => {
    const v = solde.value.trim()
    if (v === solde.initial.trim()) return
    if (v === "" && !solde.had) return
    const days = v === "" ? null : Number(v.replace(",", "."))
    if (days !== null && !Number.isFinite(days)) throw new Error("Solde congé invalide.")
    const r = await fetch("/api/admin/espace/solde", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ userIds: [Number(userId)], days }) }).then((x) => x.json()).catch(() => null)
    if (!r?.ok) throw new Error(r?.message || "Le solde congé n'a pas pu être enregistré.")
  }

  const resetForm = () => {
    setFormData({
      name: "",
      email: "",
      zktecoId: "",
      department: "",
      role: "user",
      phone: "",
      cin: "",
      cnss: "",
      status: "IN",
      baseSalary: "",
      photo: "",
      cinPhotoFront: "",
      cinPhotoBack: "",
      nbmonth: null,
      isCoupure: false,
      isFixed: false,
      p1_in: "08:00",
      p1_out: "12:00",
      p2_in: "14:00",
      p2_out: "18:00",
      fixed_in: "08:00",
      fixed_out: "17:00",
      dim_in: "08:00", dim_out: "17:00",
      lun_in: "08:00", lun_out: "17:00",
      mar_in: "08:00", mar_out: "17:00",
      mer_in: "08:00", mer_out: "17:00",
      jeu_in: "08:00", jeu_out: "17:00",
      ven_in: "08:00", ven_out: "17:00",
      sam_in: "08:00", sam_out: "17:00",
    })
  }

  const compressImage = (file: File, maxWidth = 1200, quality = 0.7): Promise<string> => {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.src = url;
      img.onload = () => {
        URL.revokeObjectURL(url);
        const canvas = document.createElement("canvas");
        let width = img.width;
        let height = img.height;

        if (width > height) {
          if (width > maxWidth) {
            height = Math.round((height * maxWidth) / width);
            width = maxWidth;
          }
        } else {
          if (height > maxWidth) {
            width = Math.round((width * maxWidth) / height);
            height = maxWidth;
          }
        }

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Could not get canvas context"));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL("image/jpeg", quality));
      };
      img.onerror = (err) => {
        URL.revokeObjectURL(url);
        reject(err);
      };
    });
  };

  const handleCinFrontFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) {
      if (file.size > 10 * 1024 * 1024) {
        alert("L'image est trop grande (max 10Mo)")
        return
      }
      try {
        const compressed = await compressImage(file, 1600, 0.8);
        setFormData({ ...formData, cinPhotoFront: compressed })
      } catch (e) {
        console.error("Compression error:", e);
        // Fallback to original if compression fails
        const reader = new FileReader()
        reader.onloadend = () => {
          setFormData({ ...formData, cinPhotoFront: reader.result as string })
        }
        reader.readAsDataURL(file)
      }
    }
  }

  const handleCinBackFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) {
      if (file.size > 10 * 1024 * 1024) {
        alert("L'image est trop grande (max 10Mo)")
        return
      }
      try {
        const compressed = await compressImage(file, 1600, 0.8);
        setFormData({ ...formData, cinPhotoBack: compressed })
      } catch (e) {
        console.error("Compression error:", e);
        const reader = new FileReader()
        reader.onloadend = () => {
          setFormData({ ...formData, cinPhotoBack: reader.result as string })
        }
        reader.readAsDataURL(file)
      }
    }
  }

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) {
      if (file.size > 10 * 1024 * 1024) { // 10MB limit
        alert("L'image est trop grande (max 10Mo)")
        return
      }
      try {
        const compressed = await compressImage(file, 800, 0.7); // Smaller for profile photo
        setFormData({ ...formData, photo: compressed })
      } catch (e) {
        console.error("Compression error:", e);
        const reader = new FileReader()
        reader.onloadend = () => {
          setFormData({ ...formData, photo: reader.result as string })
        }
        reader.readAsDataURL(file)
      }
    }
  }

  const handleAddEmployee = async () => {
    setIsSaving(true);
    try {
      const res = await addUser({
        variables: {
          input: {
            username: formData.name,
            email: formData.email,
            phone: formData.phone,
            cin: formData.cin,
            cnss: formData.cnss || null,
            departement: formData.department,
            role: formData.role,
            zktime_id: formData.zktecoId ? parseInt(formData.zktecoId) : null,
            status: formData.status,
            base_salary: formData.baseSalary ? parseFloat(formData.baseSalary) : 0,
            photo: formData.photo,
            nbmonth: formData.nbmonth,
            is_coupure: formData.isCoupure,
            is_fixed: formData.isFixed
          }
        }
      });

      const newUserId = res.data?.addUser?.id;

      if (newUserId && (formData.cinPhotoFront || formData.cinPhotoBack)) {
        await uploadCinCard({
          variables: {
            userId: newUserId,
            cinPhotoFront: formData.cinPhotoFront || null,
            cinPhotoBack: formData.cinPhotoBack || null
          }
        });
      }

      // Working hours are set in the weekly planning, not here.

      if (newUserId) { try { await saveSolde(String(newUserId)) } catch (err: any) { alert(err.message) } }

      setShowAddDialog(false)
      resetForm()
      await refetch()
    } catch (e) {
      console.error(e)
      alert("Erreur lors de la création")
    } finally {
      setIsSaving(false);
    }
  }

  const handleEditClick = (employee: any) => {
    setSelectedEmployee(employee)
    setFormData({
      name: employee.name,
      email: employee.email,
      zktecoId: employee.zktecoId,
      department: employee.rawDepartment ?? "",
      role: employee.role,
      phone: employee.phone || "",
      cin: employee.cin || "",
      cnss: employee.cnss || "",
      status: employee.status || "IN",
      baseSalary: employee.baseSalary?.toString() || "",
      photo: employee.photo || "",
      cinPhotoFront: employee.cinPhotoFront || "",
      cinPhotoBack: employee.cinPhotoBack || "",
      nbmonth: employee.nbmonth || null,
      isCoupure: employee.isCoupure || false,
      isFixed: employee.isFixed || false,
      p1_in: employee.p1_in || "",
      p1_out: employee.p1_out || "",
      p2_in: employee.p2_in || "",
      p2_out: employee.p2_out || "",
      fixed_in: employee.fixed_in || "",
      fixed_out: employee.fixed_out || "",
      dim_in: employee.dim_in || "08:00", dim_out: employee.dim_out || "17:00",
      lun_in: employee.lun_in || "08:00", lun_out: employee.lun_out || "17:00",
      mar_in: employee.mar_in || "08:00", mar_out: employee.mar_out || "17:00",
      mer_in: employee.mer_in || "08:00", mer_out: employee.mer_out || "17:00",
      jeu_in: employee.jeu_in || "08:00", jeu_out: employee.jeu_out || "17:00",
      ven_in: employee.ven_in || "08:00", ven_out: employee.ven_out || "17:00",
      sam_in: employee.sam_in || "08:00", sam_out: employee.sam_out || "17:00",
    })
    setShowEditDialog(true)
    loadSolde(String(employee.id))
  }

  const handleUpdateEmployee = async () => {
    if (!selectedEmployee) return;
    setIsSaving(true);
    try {
      await updateUser({
        variables: {
          id: selectedEmployee.id,
          input: {
            username: formData.name,
            email: formData.email,
            phone: formData.phone,
            cin: formData.cin,
            cnss: formData.cnss || null,
            departement: formData.department,
            role: formData.role,
            zktime_id: formData.zktecoId ? parseInt(formData.zktecoId) : null,
            status: formData.status,
            base_salary: formData.baseSalary ? parseFloat(formData.baseSalary) : 0,
            photo: formData.photo,
            nbmonth: formData.nbmonth,
            // Le mode d'horaires (fixe / coupure) est géré par le Planning : jamais écrasé ici.
          }
        }
      })

      // Upload CIN photos if provided
      if (formData.cinPhotoFront || formData.cinPhotoBack) {
        await uploadCinCard({
          variables: {
            userId: selectedEmployee.id,
            cinPhotoFront: formData.cinPhotoFront || null,
            cinPhotoBack: formData.cinPhotoBack || null
          }
        });
        await refetchCin();
      }

      // Working hours are set in the weekly planning: this form never rewrites them.

      try { await saveSolde(String(selectedEmployee.id)) } catch (err: any) { alert(err.message) }

      setShowEditDialog(false)
      setSelectedEmployee(null)
      resetForm()
      await refetch()
    } catch (e) {
      console.error(e)
      alert("Erreur lors de la modification")
    } finally {
      setIsSaving(false);
    }
  }

  const handleDeleteUser = async () => {
    if (!selectedEmployee) return;
    try {
      await deleteUser({
        variables: { id: selectedEmployee.id }
      });
      // The onCompleted callback in useMutation handles the rest (refetch, closing dialogs)
    } catch (e) {
      console.error(e);
      alert("Erreur lors de la suppression de l'employé");
    }
  }

  const handleViewProfile = (employee: any) => {
    setSelectedEmployee(employee)
    setShowProfileDialog(true)
  }

  const [localBlocking, setLocalBlocking] = useState<Record<string, boolean>>({})
  const [view, setViewState] = useState<"cards" | "list" | "team">("cards")
  useEffect(() => { const v = localStorage.getItem("bey_employees_view"); if (v === "list" || v === "team") setViewState(v) }, [])
  const [alertsOpen, setAlertsOpen] = useState(false)
  const setView = (v: "cards" | "list" | "team") => { setAlertsOpen(false); setViewState(v); localStorage.setItem("bey_employees_view", v) }

  // Multiple selection → one team for all (every view).
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [moved, setMoved] = useState<Set<string>>(new Set())
  const [showMove, setShowMove] = useState(false)
  const lastPick = useRef<string | null>(null)
  const [setDepartmentMut] = useMutation(SET_DEPARTMENT)
  const canMoveTeams = currentUser?.role === "admin" || currentUser?.role === "manager"
  const boardTeams = useMemo(() => {
    const list = [...formDepartments]
    if (employees.some((e: any) => e.department === "Non assigné")) list.push("Non assigné")
    return list
  }, [formDepartments, employees])
  const pick = (id: string, range: boolean, order: string[]) => {
    setPicked((prev) => {
      const next = new Set(prev)
      if (range && lastPick.current && order.includes(lastPick.current) && order.includes(id)) {
        const [a, b] = [order.indexOf(lastPick.current), order.indexOf(id)].sort((x, y) => x - y)
        order.slice(a, b + 1).forEach((x) => next.add(x))
      } else if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
    lastPick.current = id
  }
  const pickMany = (ids: string[], on: boolean) => setPicked((prev) => { const next = new Set(prev); ids.forEach((x) => on ? next.add(x) : next.delete(x)); return next })
  const moveTeam = async (ids: string[], team: string) => {
    if (!ids.length) return
    const r = await setDepartmentMut({ variables: { userIds: ids, departement: team } })
    await refetch()
    setPicked(new Set()); setMoved(new Set(ids))
    setTimeout(() => setMoved(new Set()), 1800)
    return r
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !showMove && !showAddDialog && !showEditDialog && !showProfileDialog) setPicked(new Set()) }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [showMove, showAddDialog, showEditDialog, showProfileDialog])

  if (loading) return <div className="flex h-screen items-center justify-center bg-[#f4f8f5]">Chargement des employés...</div>;
  if (error) return <div className="flex h-screen items-center justify-center bg-[#f4f8f5]">Erreur de chargement</div>;

  const toggleAccess = async (employee: any, checked: boolean) => {
    if (!(await askConfirm(`Voulez-vous ${checked ? 'débloquer' : 'bloquer'} l'employé ${employee.name} ?`))) return
    const newBlockedStatus = !checked
    setLocalBlocking(prev => ({ ...prev, [employee.id]: newBlockedStatus }))
    try {
      await toggleUserBlock({ variables: { userId: employee.id, isBlocked: newBlockedStatus } })
    } catch (e) {
      setLocalBlocking(prev => { const next = { ...prev }; delete next[employee.id]; return next })
      alert("Erreur lors de la modification de l'accès")
    }
  }

  return (
    <div className="flex h-screen overflow-hidden flex-col bg-[#f4f8f5] lg:flex-row">
      <Sidebar />

      <main className="flex-1 overflow-y-auto pt-16 lg:pt-0 h-full">
        <style>{EM_CSS}</style>
        <div className="em">
          {/* Header */}
          <div className="em-top">
            <div>
              <p className="pa-eyebrow">Équipe</p>
              <h1>Employés</h1>
              <p className="em-sub">Toutes les fiches de votre équipe, au même endroit.</p>
            </div>
            <div className="em-acts">
              <NotificationBell />
              {canAddEmployee && (
                <button type="button" className="em-add" onClick={() => { loadSolde(null); setShowAddDialog(true) }}><UserPlus />Ajouter un employé</button>
              )}
            </div>
          </div>

          {/* Summary */}
          <div className="em-hero">
            <div className="em-kpi big"><span><Users /></span><div><b>{employees.length}</b><small>{employees.length > 1 ? "employés" : "employé"}</small></div></div>
            <div className="em-kpi"><span className="live"><i /></span><div><b>{employees.filter((e: any) => e.status === "IN").length}</b><small>présents maintenant</small></div></div>
            <div className="em-kpi"><span><Building2 /></span><div><b>{uniqueDepartments.length}</b><small>{uniqueDepartments.length > 1 ? "équipes" : "équipe"}</small></div></div>
            <div className="em-kpi"><span><ShieldCheck /></span><div><b>{employees.filter((e: any) => e.cnss && String(e.cnss).trim()).length}</b><small>avec CNSS</small></div></div>
            <div className="em-kpi"><span><Lock /></span><div><b>{employees.filter((e: any) => (localBlocking[e.id] !== undefined ? localBlocking[e.id] : e.is_blocked)).length}</b><small>accès bloqués</small></div></div>
          </div>

          {/* Search and filters */}
          <div className="em-bar">
            <label className="em-search"><Search aria-hidden /><input value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder="Rechercher par nom, e-mail ou équipe…" aria-label="Rechercher un employé" />{searchQuery && <button type="button" onClick={() => setSearchQuery("")} aria-label="Effacer la recherche"><X /></button>}</label>
            <NiceSelect className="em-sel" aria-label="Équipe" value={selectedDepartment} onChange={(e: any) => setSelectedDepartment(e.target.value)}>
              <option value="all">Toutes les équipes</option>
              {uniqueDepartments.map((dept: string) => <option key={dept} value={dept}>{dept}</option>)}
            </NiceSelect>
            <NiceSelect className="em-sel" aria-label="CNSS" value={cnssFilter} onChange={(e: any) => setCnssFilter(e.target.value)}>
              <option value="all">CNSS : tous</option>
              <option value="with">Avec CNSS</option>
              <option value="without">Sans CNSS</option>
            </NiceSelect>
            <span className="em-count"><b>{filteredEmployees.length}</b> {filteredEmployees.length > 1 ? "affichés" : "affiché"}</span>
            <button type="button" className={`em-alert${alertsOpen ? " on" : ""}`} aria-pressed={alertsOpen} onClick={() => setAlertsOpen(!alertsOpen)} title="Régler les alertes envoyées aux employés">{alertsOpen ? <X /> : <BellRing />}{alertsOpen ? "Fermer les alertes" : "Alertes"}</button>
            <div className="em-view" role="group" aria-label="Affichage">
              <button type="button" className={view === "cards" ? "on" : ""} onClick={() => setView("cards")} title="Cartes" aria-label="Afficher en cartes" aria-pressed={view === "cards"}><LayoutGrid /></button>
              <button type="button" className={view === "list" ? "on" : ""} onClick={() => setView("list")} title="Liste" aria-label="Afficher en liste" aria-pressed={view === "list"}><Rows3 /></button>
              <button type="button" className={view === "team" ? "on" : ""} onClick={() => setView("team")} title="Équipes" aria-label="Afficher par équipes" aria-pressed={view === "team"}><Network /></button>
            </div>
          </div>

          {uniqueDepartments.length > 1 && (
            <div className="em-chips" role="group" aria-label="Équipes">
              <button type="button" className={selectedDepartment === "all" ? "on" : ""} onClick={() => setSelectedDepartment("all")}>Toutes<b>{employees.length}</b></button>
              {uniqueDepartments.map((dept: string) => (
                <button type="button" key={dept} className={selectedDepartment === dept ? "on" : ""} onClick={() => setSelectedDepartment(selectedDepartment === dept ? "all" : dept)}>{dept}<b>{employees.filter((e: any) => e.department === dept).length}</b></button>
              ))}
            </div>
          )}

          {alertsOpen && <AlertsPanel visible={new Set(filteredEmployees.map((e: any) => Number(e.id)))} />}

          {!alertsOpen && view === "list" && filteredEmployees.length > 0 && (
            <div className="em-list">
              <div className="em-row em-rhead"><span className="who">{canMoveTeams && (() => { const ids = filteredEmployees.map((e: any) => e.id); const all = ids.length > 0 && ids.every((id: string) => picked.has(id)); return <button type="button" className={cn("em-pick", all && "on")} aria-pressed={all} onClick={() => pickMany(ids, !all)} title={all ? "Tout désélectionner" : "Tout sélectionner"} aria-label="Tout sélectionner"><Check /></button> })()}Employé</span><span>Téléphone</span><span>CNSS</span><span>ID pointeuse</span><span>Salaire</span><span>Accès</span><span /></div>
              {filteredEmployees.map((employee: any) => {
                const blocked = localBlocking[employee.id] !== undefined ? localBlocking[employee.id] : employee.is_blocked
                const seeSalary = currentUser?.role === 'admin' || permissions.employees?.view_salary
                return (
                  <div key={employee.id} id={`employee-card-${employee.id}`} className={cn("em-row", blocked && "off", picked.has(employee.id) && "picked", moved.has(employee.id) && "moved")}>
                    <span className="who">
                      {canMoveTeams && <button type="button" className={cn("em-pick", picked.has(employee.id) && "on")} aria-pressed={picked.has(employee.id)} onClick={(ev) => pick(employee.id, ev.shiftKey, filteredEmployees.map((x: any) => x.id))} aria-label={`Sélectionner ${employee.name}`}><Check /></button>}
                      <span className="em-ava sm">{employee.photo ? <img src={employee.photo} alt="" /> : <span>{employee.name?.charAt(0)}</span>}{employee.status === "IN" && <i title="Présent maintenant" />}</span>
                      <span className="nm"><b title={employee.name}>{employee.name}</b><small>{employee.department}</small></span>
                    </span>
                    <span data-l="Téléphone">{employee.phone ? <a href={`tel:${employee.phone}`}>{employee.phone}</a> : <em>—</em>}</span>
                    <span data-l="CNSS">{employee.cnss ? <span className="em-ok">{employee.cnss}</span> : <em>—</em>}</span>
                    <span data-l="ID pointeuse">{employee.zktecoId || <em>—</em>}</span>
                    <span data-l="Salaire">{seeSalary ? (employee.baseSalary > 0 ? `${employee.baseSalary.toLocaleString('fr-FR')} TND` : <em>—</em>) : <span className="em-hide">••••••</span>}</span>
                    <span className="acc"><Switch checked={!blocked} onCheckedChange={(checked) => toggleAccess(employee, checked)} aria-label={`Accès de ${employee.name}`} /></span>
                    <span className="btns">
                      <button type="button" onClick={() => handleViewProfile(employee)} disabled={employee.is_blocked} title="Voir le profil" aria-label="Voir le profil"><Eye /></button>
                      <button type="button" className="go" onClick={() => handleEditClick(employee)} title="Modifier" aria-label="Modifier"><Edit /></button>
                    </span>
                  </div>
                )
              })}
            </div>
          )}

          {!alertsOpen && view === "team" && (
            <TeamBoard employees={filteredEmployees} departments={boardTeams} picked={picked} moved={moved} canMove={canMoveTeams}
              onPick={pick} onPickMany={pickMany}
              onMove={async (ids, team) => { try { await moveTeam(ids, team) } catch (e: any) { alert(e?.message || "Erreur lors du changement d'équipe.") } }}
              onOpen={(id) => { const e = employees.find((x: any) => x.id === id); if (e) handleViewProfile(e) }} />
          )}

          <div className="em-grid" hidden={alertsOpen || view !== "cards"}>
            {!alertsOpen && view === "cards" && filteredEmployees.map((employee: any) => {
              const blocked = localBlocking[employee.id] !== undefined ? localBlocking[employee.id] : employee.is_blocked
              const seeSalary = currentUser?.role === 'admin' || permissions.employees?.view_salary
              return (
                <article key={employee.id} id={`employee-card-${employee.id}`} className={cn("em-card", blocked && "off", picked.has(employee.id) && "picked", moved.has(employee.id) && "moved")}>
                  <div className="em-band">
                    <span className="em-bandl">
                      {canMoveTeams && <button type="button" className={cn("em-pick dark", picked.has(employee.id) && "on")} aria-pressed={picked.has(employee.id)} onClick={(ev) => pick(employee.id, ev.shiftKey, filteredEmployees.map((x: any) => x.id))} aria-label={`Sélectionner ${employee.name}`}><Check /></button>}
                      <RoleBadge role={employee.role} />
                    </span>
                    <label className="em-access" title={blocked ? "Accès bloqué" : "Accès autorisé"}>
                      <span>{blocked ? "Bloqué" : "Accès"}</span>
                      <Switch
                        checked={!blocked}
                        onCheckedChange={(checked) => toggleAccess(employee, checked)}
                      />
                    </label>
                  </div>

                  <div className="em-id">
                    <div className="em-ava">
                      {employee.photo ? <img src={employee.photo} alt="" /> : <span>{employee.name?.charAt(0)}</span>}
                      {employee.status === "IN" && <i title="Présent maintenant" />}
                    </div>
                    <div className="em-name">
                      <h3 title={employee.name}>{employee.name}</h3>
                      <p><span className="em-team">{employee.department}</span>{employee.status === "IN" && <span className="em-in">Présent</span>}</p>
                    </div>
                  </div>

                  <dl className="em-info">
                    <div className="wide"><dt><Mail />E-mail</dt><dd title={employee.email}>{employee.email || <em>Non renseigné</em>}</dd></div>
                    <div><dt><Phone />Téléphone</dt><dd>{employee.phone ? <a href={`tel:${employee.phone}`}>{employee.phone}</a> : <em>Non renseigné</em>}</dd></div>
                    <div><dt><CreditCard />CIN</dt><dd>{employee.cin || <em>Non renseigné</em>}</dd></div>
                    <div><dt><DollarSign />Salaire</dt><dd>{seeSalary ? (employee.baseSalary > 0 ? `${employee.baseSalary.toLocaleString('fr-FR')} TND` : <em>Non défini</em>) : <span className="em-hide">••••••</span>}</dd></div>
                    <div><dt><Fingerprint />ID pointeuse</dt><dd>{employee.zktecoId ? employee.zktecoId : <em>Non défini</em>}</dd></div>
                    <div><dt><ShieldCheck />CNSS</dt><dd>{employee.cnss ? <span className="em-ok">{employee.cnss}</span> : <em>Non défini</em>}</dd></div>
                    <div><dt><Clock />Horaire</dt><dd className="wrap">
                      {employee.isCoupure
                        ? <>{employee.p1_in?.slice(0, 5)} – {employee.p1_out?.slice(0, 5)}<br />{employee.p2_in?.slice(0, 5)} – {employee.p2_out?.slice(0, 5)}</>
                        : employee.isFixed ? "Planning hebdomadaire" : <em>Non défini</em>}
                      {(employee.isFixed || employee.isCoupure) && <small>{employee.isCoupure ? "Mode coupure" : "Mode fixe"}</small>}
                    </dd></div>
                  </dl>

                  <div className="em-foot">
                    <button type="button" onClick={() => handleViewProfile(employee)} disabled={employee.is_blocked}><Eye />Profil</button>
                    <button type="button" className="go" onClick={() => handleEditClick(employee)}><Edit />Modifier</button>
                  </div>
                </article>
              )
            })}
          </div>

          {canMoveTeams && !showMove && <SelectionDock picked={picked} employees={employees} total={filteredEmployees.length}
            onAll={() => pickMany(filteredEmployees.map((e: any) => e.id), true)} onClear={() => setPicked(new Set())} onMove={() => setShowMove(true)} />}
          <MoveDialog open={showMove} employees={employees.filter((e: any) => picked.has(e.id))} departments={boardTeams}
            onClose={() => setShowMove(false)} onMove={async (ids, team) => { await moveTeam(ids, team) }} />

          {/* Empty State */}
          {filteredEmployees.length === 0 && view !== "team" && (
            <div className="em-empty">
              <span><Search /></span>
              <h3>Aucun employé trouvé</h3>
              <p>Essayez de modifier la recherche ou les filtres.</p>
            </div>
          )}
        </div>
      </main>

      {/* Add/Edit Dialog */}
      <Dialog
        open={showAddDialog || showEditDialog}
        onOpenChange={(open) => {
          if (!open) {
            setShowAddDialog(false)
            setShowEditDialog(false)
            resetForm()
          }
        }}
      >
        <DialogContent showCloseButton={false} className="em-form bg-white border-0 w-[95vw] max-w-[95vw] p-0 overflow-hidden gap-0 overflow-y-auto">
          {(() => {
            const filled = [formData.photo, formData.cinPhotoFront, formData.cinPhotoBack, formData.name, formData.email, formData.phone, formData.cin, formData.cnss, formData.department, formData.zktecoId, formData.baseSalary].filter((v) => !!String(v ?? "").trim()).length
            const pct = Math.round((filled / 11) * 100)
            return (
              <DialogHeader className="ef-head">
                <span className="ep-shine" aria-hidden />
                <button type="button" className="ep-x" onClick={() => { setShowAddDialog(false); setShowEditDialog(false); resetForm() }} aria-label="Fermer"><X /></button>
                <div className="ef-top">
                  <span className="ef-ico">{showAddDialog ? <UserPlus /> : <Edit />}</span>
                  <div className="ef-tt">
                    <p className="ep-eye">{showAddDialog ? "Nouvelle fiche" : "Fiche employé"}</p>
                    <DialogTitle className="ef-title">{showAddDialog ? "Ajouter un employé" : (formData.name || "Modifier l'employé")}</DialogTitle>
                  </div>
                </div>
                <div className="ep-prog" aria-label={`Fiche complétée à ${pct} %`}>
                  <div><span>Fiche complétée</span><b>{pct} %</b></div>
                  <p><i style={{ width: `${pct}%` }} /></p>
                </div>
              </DialogHeader>
            )
          })()}

          <div className="ef-body">
            {/* 1. Photo et carte d'identité */}
            <section className="ef-card" style={{ ["--i" as any]: 0 }}>
              <h3><span>1</span>Photo et carte d'identité</h3>
              <div className="ef-media">
                <div className="ef-photo">
                  <button type="button" className={cn("ef-drop round", formData.photo && "has")} aria-label="Photo de profil" onClick={async () => { const f = await pickFile({ title: "Photo de profil", accept: "image/*", hint: "Image JPG ou PNG, 10 Mo maximum", maxMb: 10, camera: true }); if (f) handleFileChange({ target: { files: [f] } } as any) }}>
                    {formData.photo ? <img key={formData.photo.slice(-24)} src={formData.photo} alt="Photo de profil" /> : <><Camera /><small>Ajouter</small></>}
                    <em><Upload /></em>
                  </button>
                  <p>Photo de profil</p>
                </div>
                {([
                  ["front", "Recto (face)", formData.cinPhotoFront, handleCinFrontFileChange, "Carte d’identité, recto"],
                  ["back", "Verso (dos)", formData.cinPhotoBack, handleCinBackFileChange, "Carte d’identité, verso"],
                ] as const).map(([k, label, img, onPick, title]) => (
                  <div className="ef-cin" key={k}>
                    <div className={cn("ef-drop", img && "has")}>
                      {img ? (
                        <img key={String(img).slice(-24)} src={img} alt={title} className="zoom" onClick={() => { setCinPhotoToView(img); setShowCinPhotoDialog(true) }} />
                      ) : (
                        <button type="button" className="ef-empty" onClick={async () => { const f = await pickFile({ title, accept: "image/*", hint: "Image JPG ou PNG, 10 Mo maximum", maxMb: 10, camera: true }); if (f) (onPick as any)({ target: { files: [f] } } as any) }}>
                          <CreditCard /><small>Ajouter</small>
                        </button>
                      )}
                      <button type="button" className="ef-up" aria-label={title} onClick={async () => { const f = await pickFile({ title, accept: "image/*", hint: "Image JPG ou PNG, 10 Mo maximum", maxMb: 10, camera: true }); if (f) (onPick as any)({ target: { files: [f] } } as any) }}>
                        <Upload />
                      </button>
                    </div>
                    <p>{label}</p>
                  </div>
                ))}
              </div>
            </section>

            {/* 2. Informations personnelles */}
            <section className="ef-card" style={{ ["--i" as any]: 1 }}>
              <h3><span>2</span>Informations personnelles</h3>
              <div className="ef-grid">
                <div className="ef-f">
                  <label htmlFor="ef-name">Nom complet <i>*</i></label>
                  <div className="ef-in"><Users />
                    <Input id="ef-name" placeholder="Ex : Jean Dupont" value={formData.name} onChange={(e) => setFormData({ ...formData, name: e.target.value })} />
                  </div>
                </div>
                <div className="ef-f">
                  <label htmlFor="ef-mail">E-mail professionnel</label>
                  <div className="ef-in"><Mail />
                    <Input id="ef-mail" type="email" placeholder="jean@gestion.com" value={formData.email} onChange={(e) => setFormData({ ...formData, email: e.target.value })} />
                  </div>
                </div>
                <div className="ef-f">
                  <label htmlFor="ef-tel">Téléphone</label>
                  <div className="ef-in"><Phone />
                    <Input id="ef-tel" inputMode="tel" placeholder="Ex : 20 123 456" value={formData.phone} onChange={(e) => setFormData({ ...formData, phone: e.target.value })} />
                  </div>
                </div>
                <div className="ef-f">
                  <label htmlFor="ef-cin">CIN</label>
                  <div className="ef-in"><CreditCard />
                    <Input id="ef-cin" placeholder="Numéro de carte d'identité" value={formData.cin} onChange={(e) => setFormData({ ...formData, cin: e.target.value })} />
                  </div>
                </div>
                <div className="ef-f wide">
                  <label htmlFor="ef-cnss">CNSS <small className={cn((formData.cnss?.length || 0) === 15 && "ok")}>{formData.cnss?.length || 0}/15</small></label>
                  <div className="ef-in"><ShieldCheck />
                    <Input id="ef-cnss" placeholder="Numéro CNSS (15 caractères)" value={formData.cnss} maxLength={15} onChange={(e) => setFormData({ ...formData, cnss: e.target.value.slice(0, 15) })} />
                  </div>
                </div>
              </div>
            </section>

            {/* 3. Informations professionnelles */}
            <section className="ef-card" style={{ ["--i" as any]: 2 }}>
              <h3><span>3</span>Informations professionnelles</h3>
              <div className="ef-grid">
                <div className="ef-f">
                  <label>Département</label>
                  <Popover open={openCombobox} onOpenChange={setOpenCombobox}>
                    <PopoverTrigger asChild>
                      <Button variant="outline" role="combobox" aria-expanded={openCombobox} className="ef-combo justify-between w-full font-normal hover:bg-white">
                        <span className="ef-cv"><Building2 />{formData.department ? formData.department : <em>Sélectionner un département…</em>}</span>
                        <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-[300px] p-0 shadow-xl" align="start">
                      <Command>
                        <CommandInput placeholder="Rechercher ou créer..." onValueChange={setSearchValue} />
                        <CommandList>
                          <CommandEmpty>
                            <div className="p-2">
                              <p className="text-sm text-gray-500 mb-2">Aucun département trouvé.</p>
                              <Button variant="outline" size="sm" className="w-full justify-start text-left text-[#0a6a45] border-[#cfe3d8] hover:bg-[#eaf6ef]" onClick={() => { setFormData({ ...formData, department: searchValue }); setOpenCombobox(false) }}>
                                Créer "{searchValue}"
                              </Button>
                            </div>
                          </CommandEmpty>
                          <CommandGroup>
                            {formDepartments.map((dept) => (
                              <CommandItem key={dept} value={dept} onSelect={() => { setFormData({ ...formData, department: dept }); setOpenCombobox(false) }}>
                                <Check className={cn("mr-2 h-4 w-4", formData.department === dept ? "opacity-100" : "opacity-0")} />
                                {dept}
                              </CommandItem>
                            ))}
                          </CommandGroup>
                        </CommandList>
                      </Command>
                    </PopoverContent>
                  </Popover>
                </div>
                <div className="ef-f">
                  <label>Rôle</label>
                  <div className="ef-roles" role="radiogroup" aria-label="Rôle">
                    {([["user", "Employé"], ["manager", "Manager"]] as const).map(([v, l]) => (
                      <button key={v} type="button" role="radio" aria-checked={formData.role === v} className={cn(formData.role === v && "on")} onClick={() => setFormData({ ...formData, role: v as any })}>{l}</button>
                    ))}
                  </div>
                </div>
                <div className="ef-f">
                  <label htmlFor="ef-zk">ID pointeuse (ZKTeco)</label>
                  <div className="ef-in"><Fingerprint />
                    <Input id="ef-zk" inputMode="numeric" placeholder="Identifiant sur la pointeuse" value={formData.zktecoId} onChange={(e) => setFormData({ ...formData, zktecoId: e.target.value })} />
                  </div>
                </div>
                <div className="ef-f">
                  <label htmlFor="ef-sal">Salaire de base (TND)</label>
                  <div className="ef-in"><DollarSign />
                    {(currentUser?.role === 'admin' || permissions.employees?.view_salary) ? (
                      <Input id="ef-sal" type="number" placeholder="Ex : 1200.00" value={formData.baseSalary} onChange={(e) => setFormData({ ...formData, baseSalary: e.target.value })} />
                    ) : (
                      <Input id="ef-sal" type="text" value="••••••" disabled className="cursor-not-allowed" />
                    )}
                  </div>
                </div>
                <div className="ef-f">
                  <label htmlFor="ef-solde">Solde congé (jours)<small className={solde.value ? "ok" : ""}>+{solde.perMonth.toLocaleString("fr-FR")} j / mois</small></label>
                  <div className="ef-in"><Palmtree />
                    <Input id="ef-solde" inputMode="decimal" placeholder={solde.loading ? "Chargement…" : "Ex : 12,5"} disabled={solde.loading} value={solde.value} onChange={(e) => setSolde({ ...solde, value: e.target.value.replace(/[^0-9,.-]/g, "") })} />
                  </div>
                  <p className="ef-note">{solde.had ? `Solde actuel${solde.taken > 0 ? `, après ${solde.taken.toLocaleString("fr-FR")} j de congé pris` : ""}. ` : ""}Chaque mois terminé ajoute {solde.perMonth.toLocaleString("fr-FR")} jour(s) automatiquement.</p>
                </div>
              </div>
            </section>

            {/* 4. Horaires */}
            <section className="ef-card" style={{ ["--i" as any]: 3 }}>
              <h3><span>4</span>Horaires</h3>
              <WeekHours userId={showEditDialog && selectedEmployee ? Number(selectedEmployee.id) : null} />
            </section>
          </div>

          <DialogFooter className="ef-foot">
            <div className="ef-bar flex flex-row w-full items-center justify-between gap-3">
              {!showAddDialog && currentUser?.role === "admin" && (
                <Button variant="ghost" onClick={() => setShowDeleteConfirm(true)} aria-label="Supprimer l'employé" className="ef-del text-red-600 hover:text-red-700 hover:bg-red-50">
                  <Trash2 className="mr-2 h-5 w-5" />
                  <span className="ef-del-t">Supprimer</span>
                </Button>
              )}
              <div className="ef-acts flex flex-row flex-1 justify-end gap-3">
                <Button variant="outline" onClick={() => { setShowAddDialog(false); setShowEditDialog(false); resetForm() }} className="ef-cancel">
                  Annuler
                </Button>
                <Button onClick={showAddDialog ? handleAddEmployee : handleUpdateEmployee} className="ef-save" disabled={!formData.name || isSaving}>
                  {isSaving ? (<><Loader2 className="mr-2 h-4 w-4 animate-spin" />Enregistrement…</>) : (<><Check className="mr-2 h-5 w-5" />{showAddDialog ? "Créer le profil" : "Enregistrer"}</>)}
                </Button>
              </div>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* View Profile Dialog : badge professionnel */}
      <Dialog open={showProfileDialog} onOpenChange={setShowProfileDialog}>
        <DialogContent showCloseButton={false} aria-describedby={undefined} className="em-pro max-w-[95vw]">
          {selectedEmployee && (
            <EmployeeProfile
              key={selectedEmployee.id}
              e={selectedEmployee}
              seeSalary={!!(currentUser?.role === 'admin' || permissions.employees?.view_salary)}
              cin={cinData?.getCinCard}
              loadingCin={!!loadingCin}
              onClose={() => setShowProfileDialog(false)}
              onEdit={() => { const e = selectedEmployee; setShowProfileDialog(false); handleEditClick(e) }}
              onViewCin={(src) => { setCinPhotoToView(src); setShowCinPhotoDialog(true) }}
            />
          )}
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog open={showDeleteConfirm} onOpenChange={setShowDeleteConfirm}>
        <DialogContent className="em-del bg-white border-red-200 max-w-md">
          <DialogHeader>
            <DialogTitle className="text-2xl font-bold text-red-600 flex items-center gap-2">
              <AlertTriangle className="h-6 w-6" />
              Confirmation de suppression
            </DialogTitle>
            <DialogDescription className="text-base text-[#4d665d] pt-2">
              Attention : Cette action est irréversible.
            </DialogDescription>
          </DialogHeader>

          <div className="py-4 text-[#12332a]">
            <p>Êtes-vous sûr de vouloir supprimer définitivement l'employé <strong>{selectedEmployee?.name}</strong> ?</p>
            <p className="mt-2 text-sm text-red-500 font-medium">
              Cette action supprimera également :
            </p>
            <ul className="list-disc pl-5 mt-1 text-sm text-[#4d665d] space-y-1">
              <li>Les données personnelles et photos</li>
              <li>L'historique des fiches de présence et avances</li>
              <li>Les données de présence, retards et absences</li>
              <li>Les plannings et horaires</li>
            </ul>
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              variant="outline"
              onClick={() => setShowDeleteConfirm(false)}
              className="border-[#b9cfc4] text-[#12332a]"
            >
              Annuler
            </Button>
            <Button
              onClick={handleDeleteUser}
              className="bg-red-600 hover:bg-red-700 text-white"
            >
              <Trash2 className="mr-2 h-4 w-4" />
              Confirmer la suppression
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* CIN View Dialog */}
      <Dialog open={showCinPhotoDialog} onOpenChange={setShowCinPhotoDialog}>
        <DialogContent className="bg-transparent border-0 shadow-none max-w-4xl w-full p-0 flex items-center justify-center">
          <div className="relative bg-white p-2 rounded-lg shadow-2xl">
            <button
              onClick={() => setShowCinPhotoDialog(false)}
              className="absolute -top-4 -right-4 bg-white text-black rounded-full p-2 hover:bg-gray-100 shadow-lg z-50 border border-gray-200"
            >
              <X className="h-6 w-6" />
            </button>
            {cinPhotoToView && (
              <img
                src={cinPhotoToView}
                alt="CIN Full View"
                className="max-h-[85vh] max-w-full rounded object-contain"
              />
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}

const WH_DAYS = [["lun", "Lundi"], ["mar", "Mardi"], ["mer", "Mercredi"], ["jeu", "Jeudi"], ["ven", "Vendredi"], ["sam", "Samedi"], ["dim", "Dimanche"]] as const

/** The employee's hours of this week, read from the planning. Read-only: the planning is the only place where hours are set. */
/* ───────────────────────── Fiche employé : badge professionnel ─────────────────────────
 * Ordinateur : badge 3D sur un panneau sombre à gauche (il se tourne vers vous à l'ouverture,
 * suit la souris avec un reflet métallisé), détails à droite.
 * Téléphone : feuille du bas, badge horizontal en haut, détails en dessous. */
const PF_ROLES: Record<string, string> = { admin: "Administrateur", manager: "Gérant", user: "Employé" }
const PF_DAY: Record<string, string> = { "Présent": "À l'heure", "Retard": "En retard", "Absent": "Absent", "Repos": "Repos", "Congé": "En congé", "Non Connecté": "Pas encore pointé", "Missing_Exit": "Sortie manquante" }

function EmployeeProfile({ e, seeSalary, cin, loadingCin, onClose, onEdit, onViewCin }: {
  e: any; seeSalary: boolean; cin: any; loadingCin: boolean
  onClose: () => void; onEdit: () => void; onViewCin: (src: string) => void
}) {
  const tilt = useRef<HTMLDivElement>(null)
  const [copied, setCopied] = useState<string | null>(null)
  const hasDept = !!e.department && e.department !== "Non assigné"
  const present = e.status === "IN"
  const role = PF_ROLES[e.role] || e.role
  const num = String(e.zktecoId || e.id || "").padStart(6, "0")

  const move = (ev: React.PointerEvent<HTMLDivElement>) => {
    if (ev.pointerType !== "mouse" || !tilt.current) return
    const r = tilt.current.getBoundingClientRect()
    const x = (ev.clientX - r.left) / r.width, y = (ev.clientY - r.top) / r.height
    const s = tilt.current.style
    s.setProperty("--pf-rx", `${((0.5 - y) * 14).toFixed(2)}deg`)
    s.setProperty("--pf-ry", `${((x - 0.5) * 18).toFixed(2)}deg`)
    s.setProperty("--pf-mx", `${(x * 100).toFixed(1)}%`)
    s.setProperty("--pf-my", `${(y * 100).toFixed(1)}%`)
    s.setProperty("--pf-hover", "1")
  }
  const leave = () => {
    const s = tilt.current?.style; if (!s) return
    s.setProperty("--pf-rx", "0deg"); s.setProperty("--pf-ry", "0deg"); s.setProperty("--pf-hover", "0")
  }
  const copy = (key: string, value: string) => {
    navigator.clipboard?.writeText(value).then(() => { setCopied(key); setTimeout(() => setCopied((k) => (k === key ? null : k)), 1400) }).catch(() => { })
  }
  let i = 0
  const nx = () => ({ ["--i" as any]: i++ })

  const contact = [
    { k: "mail", icon: <Mail />, label: "E-mail", value: e.email, href: e.email ? `mailto:${e.email}` : "" },
    { k: "tel", icon: <Phone />, label: "Téléphone", value: e.phone, href: e.phone ? `tel:${e.phone}` : "" },
    { k: "cin", icon: <CreditCard />, label: "CIN", value: e.cin, href: "" },
  ]
  const work = [
    { icon: <Fingerprint />, label: "ID pointeuse", value: e.zktecoId ? `#${e.zktecoId}` : "", tone: "gold" },
    { icon: <ShieldCheck />, label: "CNSS", value: e.cnss, tone: "green" },
    { icon: <DollarSign />, label: "Salaire de base", value: seeSalary ? (e.baseSalary > 0 ? `${e.baseSalary.toLocaleString("fr-FR")} TND` : "") : "••••••", tone: "gold" },
    {
      icon: <Clock />, label: "Horaire", tone: "green",
      value: e.isCoupure ? `${e.p1_in?.slice(0, 5)}–${e.p1_out?.slice(0, 5)} · ${e.p2_in?.slice(0, 5)}–${e.p2_out?.slice(0, 5)}` : e.isFixed ? "Planning hebdomadaire" : "",
      sub: e.isCoupure ? "Mode coupure" : e.isFixed ? "Mode fixe" : "",
    },
  ]

  return (
    <div className={cn("pf", e.is_blocked && "off")}>
      {/* ── Le badge ── */}
      <aside className="pf-side">
        <span className="pf-aura" aria-hidden />
        <div className="pf-tilt" ref={tilt} onPointerMove={move} onPointerLeave={leave}>
          <div className="pf-card">
            <div className="pf-ct">
              <b>PALMARIUM</b>
              <span className={cn("pf-live", present && "in")}><i />{present ? "En poste" : "Hors poste"}</span>
            </div>
            <div className="pf-photo">{e.photo ? <img src={e.photo} alt="" /> : <span>{e.name.charAt(0).toUpperCase()}</span>}</div>
            <div className="pf-id">
              <p className="pf-cn">{e.name}</p>
              <p className="pf-cr">{role}</p>
              <p className={cn("pf-cd", !hasDept && "dim")}>{hasDept ? e.department : "Sans département"}</p>
            </div>
            <div className="pf-cf">
              <div><small>ID pointeuse</small><b>{e.zktecoId ? `#${e.zktecoId}` : "—"}</b></div>
              <div><small>N° badge</small><b>{num}</b></div>
            </div>
            <span className="pf-foil" aria-hidden />
            <span className="pf-shine" aria-hidden />
            {e.is_blocked && <span className="pf-stamp">Accès bloqué</span>}
          </div>
        </div>
        <p className="pf-cap">Badge professionnel</p>
      </aside>

      {/* ── Les détails ── */}
      <section className="pf-main">
        <header className="pf-head" style={nx()}>
          <div className="pf-ht">
            <p className="pf-eye">Fiche employé</p>
            <DialogTitle asChild><h2>{e.name}</h2></DialogTitle>
            <div className="pf-tags">
              <span>{role}</span>
              <span className={cn(!hasDept && "dim")}><Building2 />{hasDept ? e.department : "Sans département"}</span>
              <span className={cn("st", present ? "in" : "out")}><i />{present ? "Présent" : "Absent"}</span>
            </div>
          </div>
          <button type="button" className="pf-x" onClick={onClose} aria-label="Fermer"><X /></button>
        </header>

        <div className="pf-acts" style={nx()}>
          <button type="button" className="go" onClick={onEdit}><Edit />Modifier la fiche</button>
          {e.phone && <a href={`tel:${e.phone}`}><Phone />Appeler</a>}
          {e.email && <a href={`mailto:${e.email}`}><Mail />Écrire</a>}
        </div>

        <div className="pf-today" style={nx()}>
          <div><small>Arrivée</small><b>{e.clockIn || "—"}</b></div>
          <div><small>Départ</small><b>{e.clockOut || "—"}</b></div>
          <div className={cn("state", e.dayState === "Retard" && "late", (e.dayState === "Présent") && "ok")}><small>Aujourd'hui</small><b>{PF_DAY[e.dayState] || e.dayState || "—"}</b></div>
        </div>

        <h3 className="pf-sec" style={nx()}>Coordonnées</h3>
        <div className="pf-list">
          {contact.map((c) => (
            <div key={c.k} className={cn("pf-row", !c.value && "empty")} style={nx()}>
              <span className="ic">{c.icon}</span>
              <div><small>{c.label}</small>{c.value ? (c.href ? <a href={c.href}>{c.value}</a> : <b>{c.value}</b>) : <em>Non renseigné</em>}</div>
              {c.value && (
                <button type="button" className={cn("cp", copied === c.k && "done")} onClick={() => copy(c.k, c.value)} aria-label={`Copier ${c.label}`}>
                  {copied === c.k ? <Check /> : <Copy />}
                </button>
              )}
            </div>
          ))}
        </div>

        <h3 className="pf-sec" style={nx()}>Travail</h3>
        <div className="pf-grid">
          {work.map((w) => (
            <div key={w.label} className={cn("pf-tile", !w.value && "empty")} data-tone={w.tone} style={nx()}>
              <span className="ic">{w.icon}</span>
              <small>{w.label}</small>
              <b>{w.value || <em>Non défini</em>}</b>
              {w.sub && <i>{w.sub}</i>}
            </div>
          ))}
        </div>

        {(cin?.cin_photo_front || cin?.cin_photo_back) && (
          <>
            <h3 className="pf-sec" style={nx()}>Carte d'identité</h3>
            <div className="pf-docs" style={nx()}>
              {cin.cin_photo_front && <button type="button" onClick={() => onViewCin(cin.cin_photo_front)}><img src={cin.cin_photo_front} alt="CIN recto" /><span>Recto</span></button>}
              {cin.cin_photo_back && <button type="button" onClick={() => onViewCin(cin.cin_photo_back)}><img src={cin.cin_photo_back} alt="CIN verso" /><span>Verso</span></button>}
            </div>
          </>
        )}
        {loadingCin && <p className="pf-load"><Loader2 className="animate-spin" />Chargement des documents…</p>}
      </section>
    </div>
  )
}

function WeekHours({ userId }: { userId: number | null }) {
  const [week, setWeek] = useState("")
  const [state, setState] = useState<{ loading: boolean; row: any | null; week: string; current: string; last: string }>({ loading: !!userId, row: null, week: "", current: "", last: "" })
  useEffect(() => { setWeek("") }, [userId])
  useEffect(() => {
    if (!userId) { setState({ loading: false, row: null, week: "", current: "", last: "" }); return }
    let alive = true
    setState((s) => ({ ...s, loading: true }))
    fetch(`/api/admin/espace/planning/week${week ? `?week=${week}` : ""}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (alive) setState({
          loading: false, week: d?.week || "", current: d?.current || d?.week || "", last: d?.last || "",
          row: (d?.rows || []).find((x: any) => Number(x.userId) === userId) || null,
        })
      })
      .catch(() => { if (alive) setState((s) => ({ ...s, loading: false, row: null })) })
    return () => { alive = false }
  }, [userId, week])

  const addDays = (iso: string, n: number) => {
    const d = new Date(`${iso}T12:00:00`); d.setDate(d.getDate() + n)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
  }
  const dayLabel = (iso: string, opts: Intl.DateTimeFormatOptions) => iso ? new Date(`${iso}T12:00:00`).toLocaleDateString("fr-FR", opts) : ""
  const toMin = (t: string) => { const [h, m] = String(t || "").split(":").map(Number); return Number.isFinite(h) ? h * 60 + (m || 0) : NaN }
  const fmtDur = (min: number) => { const h = Math.floor(min / 60), m = min % 60; return m ? `${h} h ${String(m).padStart(2, "0")}` : `${h} h` }
  const today = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}` })()

  const days = state.row && state.week ? WH_DAYS.map(([key, label], i) => {
    const d = state.row.days?.[key], leave = state.row.leave?.[key]
    const shift = String(d?.shift || "").trim()
    const work = !!shift && shift.toLowerCase() !== "repos"
    const a = toMin(d?.in), b = toMin(d?.out)
    const timed = work && Number.isFinite(a) && Number.isFinite(b)
    const night = timed && b <= a
    const minutes = timed ? (night ? b + 1440 - a : b - a) : 0
    const kind = leave && !leave.pending ? "leave" : !shift ? "none" : !work ? "rest" : night ? "night" : "day"
    const date = addDays(state.week, i)
    return { key, label, date, d, leave, kind, timed, a, b, minutes, shift }
  }) : []
  const worked = days.filter((x) => x.kind === "day" || x.kind === "night")
  const total = worked.reduce((s, x) => s + x.minutes, 0)
  const rest = days.filter((x) => x.kind === "rest").map((x) => x.label.slice(0, 3).toLowerCase() + ".")
  const leaves = days.filter((x) => x.kind === "leave").length
  const canPrev = !!state.week && !!state.current && state.week > state.current
  const canNext = !!state.week && (!state.last || state.week < state.last)
  const pct = (m: number) => `${(m / 1440) * 100}%`

  return (
    <div className="wh">
      <div className="wh-top">
        <div className="min-w-0">
          <p className="wh-title"><CalendarDays />Horaires de travail</p>
          <p className="wh-sub">Réglés semaine par semaine dans le Planning. Les retards et absences sont calculés à partir de ces heures.</p>
        </div>
        <a className="wh-link" href="/planning"><Edit />Modifier dans le planning</a>
      </div>

      {!userId ? (
        <p className="wh-note">Une fois la fiche créée, donnez ses jours de travail à cet employé dans le Planning. Tant qu'il n'a pas de planning, aucun retard ni aucune absence n'est compté.</p>
      ) : (
        <>
          <div className="wh-nav">
            <button type="button" aria-label="Semaine précédente" disabled={!canPrev || state.loading} onClick={() => setWeek(addDays(state.week, -7))}><ChevronLeft /></button>
            <div className="wh-navt">
              <b>{state.week ? `Semaine du ${dayLabel(state.week, { day: "numeric", month: "long" })}` : "Semaine"}</b>
              <span>{state.week ? (state.week === state.current ? "Cette semaine" : `au ${dayLabel(addDays(state.week, 6), { day: "numeric", month: "long" })}`) : ""}</span>
            </div>
            <button type="button" aria-label="Semaine suivante" disabled={!canNext || state.loading} onClick={() => setWeek(addDays(state.week, 7))}><ChevronRight /></button>
          </div>

          {state.loading && !state.row ? (
            <div className="wh-skel">{WH_DAYS.map(([k]) => <i key={k} />)}</div>
          ) : !state.row ? (
            <p className="wh-note">Le planning de cet employé n'est pas visible avec votre compte.</p>
          ) : (
            <div className={cn("wh-body", state.loading && "busy")}>
              <div className="wh-chips">
                <span className="wh-chip"><b>{worked.length}</b> jour{worked.length > 1 ? "s" : ""} de travail</span>
                <span className="wh-chip"><Clock /><b>{fmtDur(total)}</b> par semaine</span>
                {rest.length > 0 && <span className="wh-chip soft">Repos : {rest.join(", ")}</span>}
                {leaves > 0 && <span className="wh-chip leave">Congé : {leaves} j</span>}
              </div>

              <div className="wh-grid">
                <div className="wh-scale" aria-hidden>
                  <span />
                  <div className="wh-ticks">{[0, 6, 12, 18, 24].map((h) => <em key={h} style={{ left: pct(h * 60) }}>{String(h).padStart(2, "0")}h</em>)}</div>
                  <span />
                </div>
                {days.map((x) => (
                  <div key={x.key} className={cn("wh-row", `k-${x.kind}`, x.date === today && "today")}>
                    <div className="wh-day">
                      <b>{x.label}</b>
                      <small>{x.date === today ? "Aujourd'hui" : dayLabel(x.date, { day: "numeric", month: "short" })}</small>
                    </div>
                    <div className="wh-track">
                      {[6, 12, 18].map((h) => <i key={h} className="wh-line" style={{ left: pct(h * 60) }} />)}
                      {(x.kind === "day" || x.kind === "night") && x.timed && (x.kind === "night" ? (
                        <>
                          <span className="wh-bar night" style={{ left: pct(x.a), right: 0 }} />
                          <span className="wh-bar night" style={{ left: 0, width: pct(x.b) }} />
                        </>
                      ) : (
                        <span className="wh-bar day" style={{ left: pct(x.a), width: pct(x.minutes) }} />
                      ))}
                      {(x.kind === "day" || x.kind === "night") && !x.timed && <span className="wh-fill todo">{x.shift} · heures à préciser</span>}
                      {x.kind === "rest" && <span className="wh-fill rest">Repos</span>}
                      {x.kind === "leave" && <span className="wh-fill leave">{x.leave?.type || "Congé"}</span>}
                      {x.kind === "none" && <span className="wh-fill none">Non planifié</span>}
                    </div>
                    <div className="wh-hours">
                      {x.timed && (x.kind === "day" || x.kind === "night") ? (
                        <>
                          <b>{x.d.in} – {x.d.out}</b>
                          <small>{x.kind === "night" ? "Nuit" : "Jour"} · {fmtDur(x.minutes)}</small>
                        </>
                      ) : <small className="dim">{x.kind === "rest" ? "—" : x.kind === "leave" ? "Absent" : x.kind === "none" ? "À planifier" : "—"}</small>}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
}

const EM_CSS = `
.wh{border:1px solid #d6e7de;border-radius:20px;background:linear-gradient(180deg,#f7fbf9,#fff 60%);padding:18px 18px 16px}
.wh-top{display:flex;gap:12px;align-items:flex-start;justify-content:space-between}
.wh-title{display:flex;align-items:center;gap:8px;font-size:16px;font-weight:800;color:#12332a;margin:0}
.wh-title svg{width:18px;height:18px;color:#1f6f54}
.wh-sub{font-size:13px;line-height:1.5;color:#5b7268;margin:3px 0 0;max-width:460px}
.wh-link{display:inline-flex;align-items:center;gap:7px;height:36px;padding:0 13px;border-radius:11px;font-weight:700;font-size:13px;color:#1f6f54;background:#fff;border:1px solid #cfe3d8;white-space:nowrap;text-decoration:none;transition:background .15s,border-color .15s;flex:none}
.wh-link:hover{background:#eef7f2;border-color:#a9cdb9}
.wh-link svg{width:15px;height:15px}
.wh-note{margin:14px 0 0;padding:12px 14px;border-radius:12px;background:#eaf6ef;color:#12332a;font-size:13.5px;line-height:1.5}
.wh-nav{display:flex;align-items:center;gap:8px;margin:16px 0 12px;padding:6px;border-radius:14px;background:#f1f7f3;border:1px solid #e1ede6}
.wh-nav button{width:34px;height:34px;border-radius:10px;display:grid;place-items:center;background:#fff;border:1px solid #dbe9e1;color:#1f6f54;flex:none;transition:background .15s}
.wh-nav button:hover:not(:disabled){background:#e7f3ec}
.wh-nav button:disabled{opacity:.35;cursor:default}
.wh-nav button svg{width:17px;height:17px}
.wh-navt{flex:1;min-width:0;text-align:center;line-height:1.2}
.wh-navt b{display:block;font-size:14px;font-weight:800;color:#12332a}
.wh-navt span{font-size:11.5px;font-weight:600;color:#b08a2e}
.wh-chips{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px}
.wh-chip{display:inline-flex;align-items:center;gap:5px;height:28px;padding:0 11px;border-radius:99px;background:#e9f5ee;color:#1f5a45;font-size:12.5px;font-weight:600}
.wh-chip b{font-weight:800;color:#12332a}
.wh-chip svg{width:13px;height:13px}
.wh-chip.soft{background:#f2f4f3;color:#5b6b65}
.wh-chip.leave{background:#e2f6f3;color:#0f6f66}
.wh-body{transition:opacity .2s}.wh-body.busy{opacity:.5}
.wh-grid{display:flex;flex-direction:column;gap:6px}
.wh-scale,.wh-row{display:grid;grid-template-columns:96px minmax(0,1fr) 112px;gap:12px;align-items:center}
.wh-ticks{position:relative;height:14px}
.wh-ticks em{position:absolute;top:0;transform:translateX(-50%);font-style:normal;font-size:10px;font-weight:700;color:#9aaca4}
.wh-ticks em:first-child{transform:none}.wh-ticks em:last-child{transform:translateX(-100%)}
.wh-row{padding:7px 10px;border-radius:13px;border:1px solid transparent;transition:background .15s}
.wh-row:hover{background:#f6faf8}
.wh-row.today{background:#fffaf0;border-color:#f0dca6}
.wh-day{display:flex;flex-direction:column;line-height:1.15;min-width:0}
.wh-day b{font-size:13.5px;font-weight:800;color:#12332a}
.wh-day small{font-size:11.5px;color:#8a9c95;font-weight:600}
.wh-row.today .wh-day small{color:#a77b14;font-weight:800}
.wh-track{position:relative;height:30px;border-radius:9px;background:#f1f5f3;overflow:hidden}
.wh-line{position:absolute;top:0;bottom:0;width:1px;background:#e0e8e4}
.wh-bar{position:absolute;top:5px;bottom:5px;border-radius:7px}
.wh-bar.day{background:linear-gradient(90deg,#f3cf72,#e2a93a);box-shadow:0 3px 10px -5px #c48a1c}
.wh-bar.night{background:linear-gradient(90deg,#2b4373,#16264a);box-shadow:0 3px 10px -5px #16264a}
.wh-fill{position:absolute;inset:4px;border-radius:7px;display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:0 8px}
.wh-fill.rest{background:repeating-linear-gradient(135deg,#eef1f0 0 6px,#e6eae8 6px 12px);color:#7b8a84}
.wh-fill.leave{background:#d6f1ec;color:#0f6f66}
.wh-fill.none{border:1.5px dashed #cdd9d3;color:#9aa8a2;background:transparent}
.wh-fill.todo{background:#fff3d6;color:#8a6410}
.wh-hours{display:flex;flex-direction:column;align-items:flex-end;line-height:1.15;min-width:0}
.wh-hours b{font-size:13.5px;font-weight:800;color:#12332a;font-variant-numeric:tabular-nums;white-space:nowrap}
.wh-hours small{font-size:11.5px;font-weight:600;color:#8a9c95;white-space:nowrap}
.wh-hours small.dim{color:#b3c0ba}
.wh-row.k-night .wh-hours small{color:#3b5487}
.wh-row.k-day .wh-hours small{color:#a77b14}
.wh-skel{display:flex;flex-direction:column;gap:8px;margin-top:4px}
.wh-skel i{height:40px;border-radius:12px;background:linear-gradient(90deg,#eef4f1,#f8fbf9,#eef4f1);background-size:200% 100%;animation:whs 1.2s linear infinite}
@keyframes whs{to{background-position:-200% 0}}
@media (max-width:719px){
.wh{padding:14px}
.wh-top{flex-direction:column}.wh-link{width:100%;justify-content:center}
.wh-scale{display:none}
.wh-row{grid-template-columns:minmax(0,1fr) auto;grid-template-areas:"d h" "t t";row-gap:7px;padding:9px 10px;background:#fbfdfc;border-color:#e8f0ec}
.wh-day{grid-area:d;flex-direction:row;align-items:baseline;gap:6px}
.wh-hours{grid-area:h}
.wh-track{grid-area:t;height:24px}
}

.em{padding:26px 16px 60px;max-width:1680px;margin:0 auto;color:#12332a}
.em-top{display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:14px 20px;margin-bottom:18px}
.em-sub{margin:4px 0 0;font-size:14.5px;color:#4d665d}
.em-acts{display:flex;align-items:center;gap:10px}
.em-add{display:inline-flex;align-items:center;gap:9px;height:48px;padding:0 20px;border-radius:15px;border:1px solid #0a6a45;background:linear-gradient(155deg,#12a86a,#0a6a45);color:#fff;font:inherit;font-size:15px;font-weight:800;cursor:pointer;box-shadow:0 14px 26px -14px rgba(10,106,69,.95),inset 0 1px 0 rgba(255,255,255,.22);transition:filter .12s,transform .12s;white-space:nowrap}
.em-add:hover{filter:brightness(1.07);transform:translateY(-1px)}
.em-add svg{width:18px;height:18px}
.em-hero{position:relative;overflow:hidden;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;padding:16px;border-radius:26px;color:#fff;background:linear-gradient(150deg,#04261a 0%,#0b5a3c 62%,#0f7a50 100%);box-shadow:0 26px 50px -30px rgba(5,42,28,.8)}
.em-hero:before{content:"";position:absolute;inset:-60% -8% auto auto;width:440px;height:440px;border-radius:50%;background:radial-gradient(closest-side,rgba(233,200,119,.38),transparent);filter:blur(8px);pointer-events:none}
.em-kpi{position:relative;display:flex;align-items:center;gap:12px;padding:12px 14px;border-radius:18px;background:rgba(255,255,255,.09);border:1px solid rgba(255,255,255,.15);min-width:0}
.em-kpi.big{grid-column:1/-1;background:none;border-color:transparent;padding:6px 8px}
.em-kpi>span{flex:none;width:40px;height:40px;border-radius:13px;display:flex;align-items:center;justify-content:center;background:rgba(255,255,255,.12);color:#e9c877}
.em-kpi.big>span{width:52px;height:52px;border-radius:17px;background:linear-gradient(145deg,#f0d58c,#c9a03d);color:#3d2f05;box-shadow:inset 0 1px 0 rgba(255,255,255,.4)}
.em-kpi>span svg{width:19px;height:19px}.em-kpi.big>span svg{width:25px;height:25px}
.em-kpi>span.live i{width:11px;height:11px;border-radius:50%;background:#3ff0a0;box-shadow:0 0 0 5px rgba(63,240,160,.22);animation:emPulse 1.8s ease-in-out infinite}
.em-kpi>div{min-width:0}
.em-kpi b{display:block;font-size:22px;font-weight:800;line-height:1.05}
.em-kpi.big b{font-size:38px;letter-spacing:-.02em}
.em-kpi small{display:block;font-size:12px;font-weight:600;color:rgba(255,255,255,.72);margin-top:2px;line-height:1.2}
.em-kpi.big small{font-size:12px;font-weight:800;letter-spacing:.16em;text-transform:uppercase;color:#e9c877}
.em-bar{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin:16px 0 18px}
.em-search{flex:1 1 100%;display:flex;align-items:center;gap:10px;height:48px;padding:0 14px;border-radius:15px;border:1px solid #cfe3d8;background:#fff;box-shadow:0 10px 24px -20px rgba(5,42,28,.5);transition:border-color .15s,box-shadow .15s}
.em-search:focus-within{border-color:#12a86a;box-shadow:0 0 0 3px rgba(18,168,106,.18)}
.em-search>svg{flex:none;width:18px;height:18px;color:#0a6a45}
.em-search input{flex:1;min-width:0;height:100%;border:0!important;background:none;outline:none;box-shadow:none!important;font:inherit;font-size:15px;color:#12332a}
.em-search input::placeholder{color:#8fa39a}
.em-search button{flex:none;width:28px;height:28px;border:0;border-radius:9px;background:#eaf6ef;color:#0a6a45;display:flex;align-items:center;justify-content:center;cursor:pointer}
.em-search button svg{width:15px;height:15px}
.em-sel{flex:1 1 150px;height:48px;padding:0 14px;border-radius:15px;border:1px solid #cfe3d8;background:#fff;font-size:14.5px;font-weight:700;color:#12332a;box-shadow:0 10px 24px -20px rgba(5,42,28,.5)}
.em-count{flex:1 1 auto;font-size:13px;color:#4d665d;text-align:right}
.em-count b{color:#0a6a45;font-size:15px}
.em-grid{display:grid;grid-template-columns:minmax(0,1fr);gap:16px}
.em-grid[hidden]{display:none}
.em-card{position:relative;display:flex;flex-direction:column;background:#fff;border:1px solid #cfe3d8;border-radius:24px;overflow:hidden;box-shadow:0 1px 2px rgba(5,42,28,.04),0 20px 44px -34px rgba(5,42,28,.55);transition:transform .2s,box-shadow .2s,border-color .2s}
.em-card:hover{transform:translateY(-3px);border-color:#9fd5b9;box-shadow:0 1px 2px rgba(5,42,28,.04),0 30px 56px -32px rgba(5,42,28,.65)}
.em-band{position:relative;height:74px;padding:12px 14px;display:flex;align-items:flex-start;justify-content:space-between;gap:10px;background:linear-gradient(140deg,#04261a,#0b5a3c 70%,#0f7a50);overflow:hidden}
.em-band:before{content:"";position:absolute;inset:-120% -10% auto auto;width:240px;height:240px;border-radius:50%;background:radial-gradient(closest-side,rgba(233,200,119,.42),transparent);pointer-events:none}
.em-band:after{content:"";position:absolute;inset:0;background-image:linear-gradient(rgba(255,255,255,.05) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.05) 1px,transparent 1px);background-size:22px 22px;pointer-events:none}
.em-band>*{position:relative;z-index:1}
.em-band>span:first-child{background:rgba(255,255,255,.14)!important;border-color:rgba(233,200,119,.6)!important;color:#f3dc9c!important;font-weight:800!important;font-size:11px!important;letter-spacing:.06em;text-transform:uppercase;padding:4px 10px!important;-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px)}
.em-access{display:flex;align-items:center;gap:8px;padding:4px 5px 4px 11px;border-radius:999px;background:rgba(255,255,255,.14);border:1px solid rgba(255,255,255,.2);cursor:pointer;-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px)}
.em-access>span{font-size:10.5px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:#fff}
.em-access [data-slot="switch"][data-state="checked"]{background:linear-gradient(155deg,#3ff0a0,#12a86a)!important}
.em-access [data-slot="switch"][data-state="unchecked"]{background:rgba(255,255,255,.3)!important}
.em-id{display:flex;align-items:flex-start;gap:13px;padding:0 18px;margin-top:-34px;position:relative;z-index:2}
.em-ava{position:relative;flex:none;width:76px;height:76px;border-radius:24px;background:linear-gradient(145deg,#12a86a,#0a5c3d);border:4px solid #fff;box-shadow:0 0 0 1.5px #e9c877,0 14px 24px -14px rgba(5,42,28,.8);display:flex;align-items:center;justify-content:center;color:#fff;font-size:30px;font-weight:800}
.em-ava img{width:100%;height:100%;object-fit:cover;border-radius:20px}
.em-ava i{position:absolute;right:-3px;bottom:-3px;width:17px;height:17px;border-radius:50%;background:#22d98f;border:3px solid #fff;box-shadow:0 0 0 3px rgba(34,217,143,.25)}
.em-name{min-width:0;flex:1;margin-top:44px}
.em-name h3{margin:0;font-size:18px;font-weight:800;line-height:1.2;color:#12332a;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.em-name p{margin:5px 0 0;display:flex;flex-wrap:wrap;align-items:center;gap:6px}
.em-team{display:inline-block;max-width:100%;padding:3px 10px;border-radius:999px;background:#eaf6ef;border:1px solid #cfe3d8;color:#0a6a45;font-size:12px;font-weight:800;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.em-in{display:inline-flex;align-items:center;gap:5px;padding:3px 9px;border-radius:999px;background:#d9f5e6;color:#0a6a45;font-size:11.5px;font-weight:800}
.em-in:before{content:"";width:7px;height:7px;border-radius:50%;background:#12a86a}
.em-info{flex:1;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:1px;margin:16px 18px 0;border:1px solid #dcebe3;border-radius:18px;overflow:hidden;background:#dcebe3;align-content:start}
.em-info>div{background:#fbfdfc;padding:10px 13px;min-width:0}
.em-info>div.wide{grid-column:1/-1}
.em-info dt{display:flex;align-items:center;gap:6px;font-size:10.5px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:#7a8f86}
.em-info dt svg{width:13px;height:13px;color:#b08a2e;flex:none}
.em-info dd{margin:4px 0 0;font-size:14.5px;font-weight:700;color:#12332a;line-height:1.35;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.em-info dd.wrap{white-space:normal}
.em-info dd a{color:inherit;text-decoration:none}.em-info dd a:hover{color:#0a6a45;text-decoration:underline}
.em-info dd em{font-style:normal;font-weight:600;color:#a9b8b1}
.em-info dd small{display:block;font-size:11px;font-weight:700;color:#7a8f86;margin-top:1px}
.em-hide{letter-spacing:.18em;color:#a9b8b1}
.em-ok{display:inline-flex;align-items:center;gap:6px;color:#0a6a45}
.em-ok:before{content:"";flex:none;width:8px;height:8px;border-radius:50%;background:#12a86a;box-shadow:0 0 0 3px rgba(18,168,106,.18)}
.em-foot{display:flex;gap:10px;padding:16px 18px 18px}
.em-foot button{flex:1;height:44px;display:inline-flex;align-items:center;justify-content:center;gap:8px;border-radius:13px;border:1px solid #cfe3d8;background:#fff;color:#12332a;font:inherit;font-size:14.5px;font-weight:800;cursor:pointer;transition:border-color .12s,filter .12s,transform .12s}
.em-foot button:hover:not(:disabled){border-color:#12a86a;transform:translateY(-1px)}
.em-foot button:disabled{opacity:.45;cursor:not-allowed}
.em-foot button.go{border-color:#0a6a45;color:#fff;background:linear-gradient(155deg,#12a86a,#0a6a45);box-shadow:0 12px 22px -14px rgba(10,106,69,.95),inset 0 1px 0 rgba(255,255,255,.22)}
.em-foot button.go:hover{filter:brightness(1.07)}
.em-foot svg{width:16px;height:16px}
.em-card.off .em-band{background:linear-gradient(140deg,#3b4743,#5d6b66)}
.em-card.off .em-band:before{display:none}
.em-card.off .em-ava{background:linear-gradient(145deg,#8c9a95,#5d6b66);box-shadow:0 0 0 1.5px #cfd8d4,0 14px 24px -14px rgba(0,0,0,.5)}
.em-card.off .em-ava img{filter:grayscale(1)}
.em-card.off .em-name h3{color:#7a8f86;text-decoration:line-through}
.em-card.off .em-info{opacity:.6}
.em-empty{text-align:center;padding:56px 20px;border:2px dashed #cfe3d8;border-radius:24px;background:#fff}
.em-empty span{width:64px;height:64px;margin:0 auto 14px;border-radius:21px;display:flex;align-items:center;justify-content:center;background:#eaf6ef;color:#0a6a45}
.em-empty span svg{width:28px;height:28px}
.em-empty h3{margin:0;font-size:20px;font-weight:800}
.em-empty p{margin:6px 0 0;font-size:14.5px;color:#4d665d}
.em-chips{display:flex;gap:8px;overflow-x:auto;padding:2px 2px 10px;margin:0 -2px 6px;scrollbar-width:none}
.em-chips::-webkit-scrollbar{display:none}
.em-chips button{flex:none;display:inline-flex;align-items:center;gap:8px;height:38px;padding:0 14px;border-radius:999px;border:1px solid #cfe3d8;background:#fff;color:#12332a;font:inherit;font-size:13.5px;font-weight:700;cursor:pointer;transition:border-color .12s,background .12s,transform .12s;white-space:nowrap}
.em-chips button:hover{border-color:#12a86a;transform:translateY(-1px)}
.em-chips button b{min-width:22px;height:22px;padding:0 6px;border-radius:999px;background:#eaf6ef;color:#0a6a45;font-size:12px;font-weight:800;display:inline-flex;align-items:center;justify-content:center}
.em-chips button.on{border-color:#0a4a32;background:linear-gradient(135deg,#0a4a32,#0f7a50);color:#fff;box-shadow:0 12px 22px -14px rgba(10,74,50,.95),inset 0 1px 0 rgba(255,255,255,.16)}
.em-chips button.on b{background:#e9c877;color:#3d2f05}
.em-alert{display:inline-flex;align-items:center;gap:8px;height:46px;padding:0 16px;border-radius:14px;border:0;background:linear-gradient(155deg,#0f7a50,#052a1c);color:#e9c877;font-weight:800;font-size:14px;cursor:pointer;box-shadow:0 8px 16px -10px rgba(5,42,28,.9)}
.em-alert.on{background:#bef264;color:#0d2417}
.em-alert svg{width:18px;height:18px}.em-alert:hover{filter:brightness(1.12)}
.em-view{display:inline-flex;padding:4px;border-radius:14px;background:#e6f3ec;border:1px solid #cfe3d8}
.em-view button{width:40px;height:38px;border:0;border-radius:10px;background:none;color:#4d665d;display:flex;align-items:center;justify-content:center;cursor:pointer}
.em-view button svg{width:18px;height:18px}
.em-view button.on{background:linear-gradient(155deg,#0f7a50,#052a1c);color:#e9c877;box-shadow:0 8px 16px -10px rgba(5,42,28,.9)}
.em-list{background:#fff;border:1px solid #cfe3d8;border-radius:24px;overflow:hidden;box-shadow:0 1px 2px rgba(5,42,28,.04),0 20px 44px -34px rgba(5,42,28,.55)}
.em-row{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:8px 12px;padding:12px 14px;border-top:1px solid #e3efe8;font-size:14px;font-weight:700;color:#12332a;transition:background .12s}
.em-row:first-child{border-top:0}
.em-row:not(.em-rhead):hover{background:#f3faf6}
.em-rhead{display:none}
.em-row>span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.em-row>span[data-l]{display:none}
.em-row em{font-style:normal;color:#b3c2bb;font-weight:600}
.em-row a{color:inherit;text-decoration:none}.em-row a:hover{color:#0a6a45;text-decoration:underline}
.em-row .who{display:flex;align-items:center;gap:12px;overflow:visible}
.em-row .nm{min-width:0;display:flex;flex-direction:column}
.em-row .nm b{font-size:15px;font-weight:800;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.em-row .nm small{font-size:12px;font-weight:700;color:#0a6a45}
.em-row .acc{display:none}
.em-row .btns{display:flex;gap:6px;overflow:visible}
.em-row .btns button{width:38px;height:38px;border-radius:12px;border:1px solid #cfe3d8;background:#fff;color:#12332a;display:flex;align-items:center;justify-content:center;cursor:pointer;transition:border-color .12s,transform .12s}
.em-row .btns button:hover:not(:disabled){border-color:#12a86a;transform:translateY(-1px)}
.em-row .btns button:disabled{opacity:.4;cursor:not-allowed}
.em-row .btns button.go{border-color:#0a6a45;color:#fff;background:linear-gradient(155deg,#12a86a,#0a6a45)}
.em-row .btns svg{width:16px;height:16px}
.em-row.off .nm b{text-decoration:line-through;color:#7a8f86}
.em-row.off .em-ava{background:linear-gradient(145deg,#8c9a95,#5d6b66)}
.em-ava.sm{width:44px;height:44px;border-radius:15px;border-width:2px;font-size:18px;box-shadow:0 0 0 1.5px #e9c877}
.em-ava.sm img{border-radius:12px}.em-ava.sm i{width:13px;height:13px;border-width:2px}
.em-row [data-slot="switch"][data-state="checked"]{background:linear-gradient(155deg,#12a86a,#0a6a45)!important}
@media (min-width:900px){
.em-row{grid-template-columns:minmax(0,2.2fr) minmax(0,1fr) minmax(0,1.2fr) minmax(0,.8fr) minmax(0,1fr) 70px 90px;padding:11px 18px}
.em-row>span[data-l]{display:block}.em-row .acc{display:flex}
.em-rhead{display:grid;background:linear-gradient(180deg,#f3fbf6,#eaf6ef);font-size:10.5px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:#0a6a45;padding-top:13px;padding-bottom:13px}
}

/* ── Profile window and add / edit form (rendered outside .em, in the dialog layer) ── */
.em-prof,.em-form,.em-del{border-radius:28px!important;border:1px solid #cfe3d8!important;box-shadow:0 40px 90px -30px rgba(5,42,28,.75)!important;color:#12332a}
.em-prof{max-width:min(640px,95vw)!important;max-height:92dvh!important}
.em-form{max-width:min(820px,95vw)!important;max-height:92dvh!important}
.ep-head,.ef-head{position:relative;overflow:hidden;color:#fff;background:linear-gradient(150deg,#04261a 0%,#0b5a3c 62%,#0f7a50 100%)}
.ep-head:before,.ef-head:before{content:"";position:absolute;inset:-70% -12% auto auto;width:420px;height:420px;border-radius:50%;background:radial-gradient(closest-side,rgba(233,200,119,.42),transparent);filter:blur(6px);pointer-events:none}
.ep-head:after,.ef-head:after{content:"";position:absolute;inset:0;background-image:linear-gradient(rgba(255,255,255,.05) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.05) 1px,transparent 1px);background-size:26px 26px;-webkit-mask-image:linear-gradient(180deg,rgba(0,0,0,.8),transparent);mask-image:linear-gradient(180deg,rgba(0,0,0,.8),transparent);pointer-events:none}
.ep-head>*,.ef-head>*{position:relative;z-index:1}
.ep-head{padding:22px 24px 20px}
.ep-head.off{background:linear-gradient(150deg,#2b3532,#55625d)}.ep-head.off:before{display:none}
.ep-x{position:absolute!important;top:16px;right:16px;z-index:3!important;width:38px;height:38px;border-radius:13px;border:1px solid rgba(255,255,255,.24);background:rgba(255,255,255,.12);color:#fff;display:flex;align-items:center;justify-content:center;cursor:pointer;transition:background .12s}
.ep-x:hover{background:rgba(255,255,255,.28)}.ep-x svg{width:18px;height:18px}
.ep-eye{margin:0;font-size:11px;font-weight:800;letter-spacing:.2em;text-transform:uppercase;color:#e9c877}
.ep-who{display:flex;align-items:center;gap:16px;margin-top:16px}
.ep-ava{position:relative;flex:none;width:92px;height:92px;border-radius:28px;background:linear-gradient(145deg,#12a86a,#0a5c3d);border:4px solid #fff;box-shadow:0 0 0 2px #e9c877,0 18px 30px -16px rgba(0,0,0,.7);display:flex;align-items:center;justify-content:center;font-size:38px;font-weight:800;color:#fff}
.ep-ava img{width:100%;height:100%;object-fit:cover;border-radius:24px}
.ep-ava i{position:absolute;right:-3px;bottom:-3px;width:20px;height:20px;border-radius:50%;background:#22d98f;border:3px solid #fff}
.ep-name{min-width:0;flex:1}
.ep-name h2{margin:0;font-size:26px;font-weight:800;line-height:1.15;letter-spacing:-.01em;color:#fff;overflow-wrap:anywhere}
.ep-name p{margin:10px 0 0;display:flex;flex-wrap:wrap;align-items:center;gap:6px}
.ep-chip,.ep-name p>span{display:inline-flex;align-items:center;gap:6px;padding:4px 11px!important;border-radius:999px!important;background:rgba(255,255,255,.14)!important;border:1px solid rgba(255,255,255,.22)!important;color:#fff!important;font-size:12px!important;font-weight:800!important}
.ep-chip.in{background:rgba(63,240,160,.2)!important;border-color:rgba(63,240,160,.5)!important;color:#b9ffdf!important}
.ep-chip.in:before{content:"";width:7px;height:7px;border-radius:50%;background:#3ff0a0}
.ep-chip.out{color:rgba(255,255,255,.75)!important}
.ep-chip.lock{background:rgba(239,91,77,.3)!important;border-color:rgba(239,91,77,.6)!important}
.ep-quick{display:flex;gap:8px;margin-top:16px}
.ep-quick:empty{display:none}
.ep-quick a{display:inline-flex;align-items:center;gap:8px;height:40px;padding:0 15px;border-radius:13px;background:linear-gradient(145deg,#f0d58c,#c9a03d);color:#3d2f05;font-size:13.5px;font-weight:800;text-decoration:none;box-shadow:inset 0 1px 0 rgba(255,255,255,.4);transition:filter .12s,transform .12s}
.ep-quick a+a{background:rgba(255,255,255,.12);border:1px solid rgba(255,255,255,.24);color:#fff;box-shadow:none}
.ep-quick a:hover{filter:brightness(1.07);transform:translateY(-1px)}
.ep-quick svg{width:15px;height:15px}
.ep-body{padding:6px 24px 4px}
.ep-sec{margin:18px 0 9px;font-size:11px;font-weight:800;letter-spacing:.18em;text-transform:uppercase;color:#b08a2e;display:flex;align-items:center;gap:10px}
.ep-sec:after{content:"";flex:1;height:1px;background:linear-gradient(90deg,#e6d7ab,transparent)}
.ep-info{margin:0!important}
.ep-info dd{font-size:15.5px}
.ep-docs{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
.ep-docs button{position:relative;padding:0;border:1px solid #cfe3d8;border-radius:16px;overflow:hidden;background:#f4f8f5;cursor:zoom-in;aspect-ratio:16/10;transition:transform .15s,box-shadow .15s}
.ep-docs button:hover{transform:translateY(-2px);box-shadow:0 16px 28px -18px rgba(5,42,28,.7)}
.ep-docs img{width:100%;height:100%;object-fit:cover;display:block}
.ep-docs span{position:absolute;left:8px;bottom:8px;padding:3px 9px;border-radius:999px;background:rgba(5,42,28,.78);color:#e9c877;font-size:10.5px;font-weight:800;letter-spacing:.1em;text-transform:uppercase}
.ep-load{display:flex;align-items:center;justify-content:center;gap:8px;margin:14px 0 0;font-size:13.5px;color:#0a6a45}
.ep-load svg{width:17px;height:17px}
.ep-foot{display:flex;gap:10px;padding:20px 24px 24px}
.ep-foot button{flex:1;height:48px;display:inline-flex;align-items:center;justify-content:center;gap:8px;border-radius:14px;border:1px solid #cfe3d8;background:#fff;color:#12332a;font:inherit;font-size:15px;font-weight:800;cursor:pointer;transition:border-color .12s,filter .12s,transform .12s}
.ep-foot button:hover{border-color:#12a86a;transform:translateY(-1px)}
.ep-foot button.go{flex:1.4;border-color:#0a6a45;color:#fff;background:linear-gradient(155deg,#12a86a,#0a6a45);box-shadow:0 12px 22px -14px rgba(10,106,69,.95),inset 0 1px 0 rgba(255,255,255,.22)}
.ep-foot button.go:hover{filter:brightness(1.07)}
.ep-foot svg{width:16px;height:16px}
.ef-head{display:flex!important;flex-direction:row!important;align-items:center;gap:14px;padding:20px 64px 20px 24px!important;text-align:left!important}
.ef-ico{flex:none;width:50px;height:50px;border-radius:17px;display:flex;align-items:center;justify-content:center;background:linear-gradient(145deg,#f0d58c,#c9a03d);color:#3d2f05;box-shadow:inset 0 1px 0 rgba(255,255,255,.4)}
.ef-ico svg{width:23px;height:23px}
.ef-title{margin:2px 0 0!important;font-size:24px!important;font-weight:800!important;line-height:1.2!important;color:#fff!important;letter-spacing:-.01em}
.em-form label[class*="font-medium"]{font-size:13.5px!important;font-weight:700!important;color:#12332a!important}
.em-form :is(label,p)[class*="uppercase"]{font-size:11px!important;font-weight:800!important;letter-spacing:.18em!important;color:#b08a2e!important}
.em-form label[class*="uppercase"]{display:flex;align-items:center;gap:10px}
.em-form label[class*="uppercase"]:after{content:"";flex:1;height:1px;background:linear-gradient(90deg,#e6d7ab,transparent)}
.em-form :is([data-slot="input"],[data-slot="select-trigger"],button[role="combobox"]:not(.ns-btn)){height:48px!important;border-radius:14px!important;border:1px solid #cfe3d8!important;background:#fbfdfc!important;font-size:15px!important;box-shadow:none!important}
.em-form :is([data-slot="input"],[data-slot="select-trigger"]):focus-visible{border-color:#12a86a!important;background:#fff!important;box-shadow:0 0 0 3px rgba(18,168,106,.18)!important}
.em-form div[class*="rounded-full"][class*="h-28"]{border-radius:32px!important;border:4px solid #fff!important;box-shadow:0 0 0 2px #e9c877,0 18px 30px -18px rgba(5,42,28,.6)!important;background:linear-gradient(145deg,#eaf6ef,#d3efe0)!important}
.em-form button[aria-label][class*="rounded-full"]{background:linear-gradient(145deg,#12a86a,#0a5c3d)!important;box-shadow:0 10px 18px -10px rgba(10,92,61,.9)!important}
.em-form [data-slot="dialog-footer"]{background:#f6fbf8!important;border-top:1px solid #e3efe8!important;padding:16px 24px 20px!important;position:sticky;bottom:0;z-index:5}
.em-form,.em-prof{padding:0!important}
@media (max-width:639px){
.em-form [data-slot="dialog-footer"]{padding:10px 12px 12px!important}
.em-form .ef-bar{flex-direction:row!important;gap:8px!important;align-items:center}
.em-form .ef-acts{flex-direction:row!important;gap:8px!important;flex:1;min-width:0}
.em-form .ef-acts>*{flex:1;width:auto!important;min-width:0!important;padding:0 10px!important}
.em-form .ef-del{width:46px!important;flex:none;padding:0!important;background:#fdecec!important}
.em-form .ef-del svg{margin:0!important}
.em-form .ef-del-t{display:none}
}
.em-form [data-slot="dialog-footer"] [data-slot="button"]{height:46px!important;border-radius:14px!important;font-weight:800!important;font-size:15px!important}
.em-form [data-slot="select-trigger"]{width:100%!important}
.em-form button[class~="bg-[#1f6f54]"]{background-image:linear-gradient(155deg,#12a86a,#0a6a45)!important;border-color:#0a6a45!important}
.em-del [data-slot="dialog-title"]{font-size:20px!important}
@media (max-width:640px){
.ep-head{padding:20px 18px 18px}.ep-who{gap:13px}.ep-ava{width:74px;height:74px;border-radius:23px;font-size:30px}.ep-ava img{border-radius:19px}
.ep-name h2{font-size:21px}.ep-body{padding:2px 18px 4px}.ep-foot{padding:18px 18px calc(18px + env(safe-area-inset-bottom))}
.ef-head{padding:18px 60px 18px 18px!important}.ef-title{font-size:20px!important}.ef-ico{width:44px;height:44px;border-radius:15px}
}
@keyframes emPulse{0%,100%{box-shadow:0 0 0 4px rgba(63,240,160,.25)}50%{box-shadow:0 0 0 9px rgba(63,240,160,.05)}}
@media (min-width:640px){
.em{padding:30px 28px 70px}
.em-hero{grid-template-columns:repeat(4,minmax(0,1fr));padding:18px}
.em-search{flex:1 1 280px}.em-sel{flex:0 0 auto;min-width:190px}.em-count{flex:0 0 auto;margin-left:auto}
.em-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:18px}
}
@media (min-width:1024px){
.em{padding:34px 40px 80px}
.em-hero{grid-template-columns:minmax(0,1.25fr) repeat(4,minmax(0,1fr));align-items:center;padding:20px 22px;gap:12px}
.em-kpi.big{grid-column:auto}
}
@media (min-width:1280px){.em-grid{grid-template-columns:repeat(3,minmax(0,1fr));gap:20px}}
@media (min-width:1800px){.em-grid{grid-template-columns:repeat(4,minmax(0,1fr))}}
/* ── Fenêtres employé : nouvelle mise en page et animations ── */
@keyframes emPop{0%{opacity:0;transform:translateY(28px) scale(.94)}60%{opacity:1;transform:translateY(-4px) scale(1.01)}100%{opacity:1;transform:none}}
@keyframes emRise{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}
@keyframes emAva{0%{opacity:0;transform:scale(.5) rotate(-12deg)}70%{transform:scale(1.08) rotate(3deg)}100%{opacity:1;transform:none}}
@keyframes emSpin{to{transform:rotate(360deg)}}
@keyframes emSweep{0%{transform:translateX(-120%) skewX(-18deg)}100%{transform:translateX(260%) skewX(-18deg)}}
@keyframes emFloat{0%,100%{transform:translate(0,0)}50%{transform:translate(-30px,18px)}}
@keyframes emFill{from{width:0}}
@keyframes emFade{from{opacity:0;transform:scale(1.06)}to{opacity:1;transform:none}}
@keyframes emWiggle{0%,100%{transform:none}30%{transform:translateY(-3px) rotate(-6deg)}60%{transform:translateY(-1px) rotate(4deg)}}
.ep-head:before,.ef-head:before{animation:emFloat 9s ease-in-out infinite}
.ep-shine{position:absolute!important;z-index:0!important;top:0;bottom:0;left:0;width:38%;background:linear-gradient(90deg,transparent,rgba(255,255,255,.16),transparent);animation:emSweep 1.4s .35s cubic-bezier(.4,0,.2,1) both;pointer-events:none}
.ep-ava{animation:emAva .7s .12s cubic-bezier(.2,.9,.3,1.2) both}
.ep-ava:before{content:"";position:absolute;inset:-7px;border-radius:34px;background:conic-gradient(from var(--a,0deg),#e9c877,rgba(233,200,119,0) 35%,#3ff0a0 60%,rgba(63,240,160,0) 85%,#e9c877);z-index:-1;padding:3px;-webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);-webkit-mask-composite:xor;mask:linear-gradient(#000 0 0) content-box exclude,linear-gradient(#000 0 0);pointer-events:none;animation:emRing 5s linear infinite}
@property --a{syntax:"<angle>";inherits:false;initial-value:0deg}
@keyframes emRing{to{--a:360deg}}
.ep-ava i{animation:emPulse 2s ease-in-out infinite}
.ep-name h2,.ep-name p,.ep-eye{animation:emRise .5s both}
.ep-name h2{animation-delay:.18s}.ep-name p{animation-delay:.26s}
.ep-chip svg{width:13px;height:13px}
.ep-chip.dim{color:rgba(255,255,255,.7)!important;border-style:dashed!important}
.ep-prog{margin-top:16px;animation:emRise .5s .32s both}
.ep-prog>div{display:flex;justify-content:space-between;font-size:11.5px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:rgba(255,255,255,.75)}
.ep-prog b{color:#e9c877;letter-spacing:0;font-size:13px}
.ep-prog p{margin:7px 0 0;height:7px;border-radius:999px;background:rgba(255,255,255,.14);overflow:hidden}
.ep-prog i{display:block;height:100%;border-radius:inherit;background:linear-gradient(90deg,#3ff0a0,#e9c877);box-shadow:0 0 12px rgba(233,200,119,.6);animation:emFill 1.1s .45s cubic-bezier(.2,.8,.2,1) both;transition:width .5s cubic-bezier(.2,.8,.2,1)}
.ep-quick{animation:emRise .5s .38s both}
.ep-sec{animation:emRise .45s both;animation-delay:calc(var(--i,0) * 55ms + .25s)}
.ep-tiles{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin:0}
.ep-tile{display:flex;align-items:center;gap:12px;min-width:0;padding:12px 14px;border-radius:18px;background:#fbfdfc;border:1px solid #e1eee7;animation:emRise .5s both;animation-delay:calc(var(--i,0) * 55ms + .25s);transition:transform .18s,box-shadow .18s,border-color .18s}
.ep-tile.wide{grid-column:1/-1}
.ep-tile:hover{transform:translateY(-2px);border-color:#bfe0cf;box-shadow:0 14px 26px -20px rgba(5,42,28,.7)}
.ep-tile .ic{flex:none;width:40px;height:40px;border-radius:13px;display:flex;align-items:center;justify-content:center;background:linear-gradient(145deg,#e3f5ec,#c9ebd9);color:#0a6a45;transition:transform .25s cubic-bezier(.2,.9,.3,1.4)}
.ep-tile[data-tone="blue"] .ic{background:linear-gradient(145deg,#e6f0fb,#cfe0f5);color:#1d5c9c}
.ep-tile[data-tone="gold"] .ic{background:linear-gradient(145deg,#fbf3dc,#f1dfaa);color:#8a6512}
.ep-tile:hover .ic{transform:scale(1.12) rotate(-6deg)}
.ep-tile .ic svg{width:18px;height:18px}
.ep-tile>div{min-width:0;flex:1}
.ep-tile dt{font-size:10.5px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:#6b8379}
.ep-tile dd{margin:3px 0 0;font-size:15.5px;font-weight:800;color:#12332a;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ep-tile dd .wrap{white-space:normal;display:block;line-height:1.35}
.ep-tile dd small{display:block;font-size:11.5px;font-weight:700;color:#0a6a45}
.ep-tile dd em{font-style:normal;font-weight:700;color:#a9b9b2}
.ep-tile.empty{background:repeating-linear-gradient(135deg,#fbfdfc 0 10px,#f5f9f7 10px 20px);border-style:dashed}
.ep-tile.empty .ic{filter:grayscale(.7);opacity:.7}
.ep-id{display:inline-block;padding:1px 10px;border-radius:9px;background:#0b3d2a;color:#e9c877;font-variant-numeric:tabular-nums;letter-spacing:.04em}
.ep-docs{animation:emRise .5s both;animation-delay:calc(var(--i,0) * 55ms + .25s)}
.ep-foot{animation:emRise .5s .6s both}
.ep-foot button.go,.ef-save{position:relative;overflow:hidden}
.ep-foot button.go:after,.ef-save:after{content:"";position:absolute;top:0;bottom:0;left:0;width:40%;background:linear-gradient(90deg,transparent,rgba(255,255,255,.3),transparent);transform:translateX(-150%) skewX(-18deg);transition:none}
.ep-foot button.go:hover:after,.ef-save:hover:not(:disabled):after{transform:translateX(300%) skewX(-18deg);transition:transform .7s ease}
.ef-head{flex-direction:column!important;align-items:stretch!important;gap:0!important;padding:20px 24px 18px!important}
.ef-top{display:flex;align-items:center;gap:14px;padding-right:44px}
.ef-ico{animation:emAva .6s .1s cubic-bezier(.2,.9,.3,1.2) both}
.ef-tt{min-width:0;animation:emRise .5s .18s both}
.ef-title{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ef-body{padding:18px 20px 22px;display:grid;gap:14px;background:linear-gradient(180deg,#f3f9f6,#fff 220px)}
.ef-card{background:#fff;border:1px solid #e1eee7;border-radius:22px;padding:16px 18px 18px;box-shadow:0 1px 2px rgba(5,42,28,.04),0 18px 36px -30px rgba(5,42,28,.55);animation:emRise .55s both;animation-delay:calc(var(--i,0) * 80ms + .2s);transition:border-color .2s,box-shadow .2s}
.ef-card:focus-within{border-color:#9fd6bb;box-shadow:0 0 0 4px rgba(18,168,106,.08),0 22px 40px -30px rgba(5,42,28,.6)}
.ef-card h3{margin:0 0 14px;display:flex;align-items:center;gap:10px;font-size:15px;font-weight:800;color:#12332a}
.ef-card h3 span{width:26px;height:26px;border-radius:9px;display:flex;align-items:center;justify-content:center;font-size:12.5px;font-weight:800;background:linear-gradient(145deg,#12a86a,#0a5c3d);color:#fff;box-shadow:0 6px 12px -6px rgba(10,92,61,.9)}
.ef-card:focus-within h3 span{background:linear-gradient(145deg,#f0d58c,#c9a03d);color:#3d2f05}
.ef-media{display:grid;grid-template-columns:auto minmax(0,1fr) minmax(0,1fr);gap:16px;align-items:start}
.ef-photo,.ef-cin{display:flex;flex-direction:column;align-items:center;min-width:0}
.ef-photo p,.ef-cin p{margin:8px 0 0;font-size:11px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:#b08a2e}
.ef-drop{position:relative;width:100%;aspect-ratio:16/10;border-radius:18px;border:2px dashed #b9dcc9;background:linear-gradient(145deg,#f6fbf8,#eaf6ef);display:flex;align-items:center;justify-content:center;overflow:hidden;color:#0a6a45;transition:border-color .2s,transform .2s,box-shadow .2s,background .2s}
.ef-drop.round{width:124px;height:124px;aspect-ratio:auto;border-radius:34px;padding:0;cursor:pointer;flex-direction:column;gap:4px;font:inherit}
.ef-drop:hover{border-color:#12a86a;transform:translateY(-2px);box-shadow:0 16px 28px -20px rgba(5,42,28,.7);background:linear-gradient(145deg,#f0faf5,#dcf1e6)}
.ef-drop.has{border-style:solid;border-color:#e9c877;box-shadow:0 0 0 3px #fff inset}
.ef-drop img{width:100%;height:100%;object-fit:cover;display:block;animation:emFade .45s both}
.ef-drop img.zoom{cursor:zoom-in}
.ef-drop>svg,.ef-empty svg{width:30px;height:30px;opacity:.55;transition:opacity .2s}
.ef-drop:hover>svg,.ef-drop:hover .ef-empty svg{opacity:.9;animation:emWiggle .6s}
.ef-drop small,.ef-empty small{font-size:12px;font-weight:800;color:#0a6a45;opacity:.8}
.ef-empty{all:unset;box-sizing:border-box;position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;cursor:pointer}
.ef-drop.round>em,.ef-up{position:absolute;right:8px;bottom:8px;width:34px;height:34px;border-radius:12px;border:2px solid #fff;display:flex;align-items:center;justify-content:center;background:linear-gradient(145deg,#12a86a,#0a5c3d);color:#fff;box-shadow:0 8px 16px -8px rgba(10,92,61,.9);cursor:pointer;transition:transform .2s cubic-bezier(.2,.9,.3,1.4)}
.ef-drop.round>em{right:4px;bottom:4px}
.ef-drop:hover>em,.ef-up:hover{transform:scale(1.12) translateY(-1px)}
.ef-drop.round>em svg,.ef-up svg{width:16px;height:16px}
.ef-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px 16px}
.ef-f{display:flex;flex-direction:column;gap:7px;min-width:0}
.ef-f.wide{grid-column:1/-1}
.ef-note{margin:0;font-size:11.5px;line-height:1.4;color:#6b8379}
.ef-f>label{display:flex;align-items:center;gap:8px;font-size:13px;font-weight:800;color:#12332a}
.ef-f>label i{font-style:normal;color:#d24b3e}
.ef-f>label small{margin-left:auto;padding:1px 8px;border-radius:999px;background:#eef4f1;color:#6b8379;font-size:11.5px;font-weight:800;transition:background .2s,color .2s}
.ef-f>label small.ok{background:#dff5ea;color:#0a6a45}
.ef-in{position:relative}
.ef-in>svg{position:absolute;left:14px;top:50%;width:17px;height:17px;transform:translateY(-50%);color:#8aa59a;pointer-events:none;z-index:1;transition:color .2s,transform .2s}
.ef-in:focus-within>svg{color:#0a6a45;transform:translateY(-50%) scale(1.12)}
.em-form .ef-in [data-slot="input"]{padding-left:42px!important}
.em-form .ef-combo{height:48px!important;border-radius:14px!important;border:1px solid #cfe3d8!important;background:#fbfdfc!important;font-size:15px!important;box-shadow:none!important;padding:0 14px!important}
.ef-cv{display:flex;align-items:center;gap:11px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ef-cv svg{width:17px;height:17px;color:#8aa59a;flex:none}
.ef-cv em{font-style:normal;color:#8aa59a}
.ef-roles{position:relative;display:grid;grid-template-columns:1fr 1fr;padding:4px;height:48px;border-radius:14px;background:#eef6f2;border:1px solid #cfe3d8}
.ef-roles button{border:0;border-radius:10px;background:none;font:inherit;font-size:14.5px;font-weight:800;color:#4d665d;cursor:pointer;transition:background .25s,color .25s,box-shadow .25s,transform .15s}
.ef-roles button:hover:not(.on){color:#0a6a45}
.ef-roles button:active{transform:scale(.97)}
.ef-roles button.on{background:linear-gradient(155deg,#12a86a,#0a6a45);color:#fff;box-shadow:0 8px 16px -10px rgba(10,106,69,.9)}
.em-form [data-slot="dialog-footer"].ef-foot{animation:emRise .5s .5s both}
.em-form .ef-cancel{height:46px;padding:0 20px;border-radius:14px;border-color:#cfe3d8!important;color:#4d665d}
.em-form .ef-save{height:46px;min-width:170px;padding:0 22px;border-radius:14px;color:#fff;border:1px solid #0a6a45;background:linear-gradient(155deg,#12a86a,#0a6a45)!important;box-shadow:0 12px 22px -14px rgba(10,106,69,.95),inset 0 1px 0 rgba(255,255,255,.22);transition:filter .15s,transform .15s}
.em-form .ef-save:hover:not(:disabled){filter:brightness(1.07);transform:translateY(-1px)}
.em-form .ef-del{height:46px;border-radius:14px}
@media (max-width:640px){
.ef-body{padding:12px 10px 16px;gap:10px}.ef-card{padding:14px 14px 16px;border-radius:18px}
.ef-media{grid-template-columns:1fr 1fr;gap:12px}.ef-photo{grid-column:1/-1}
.ef-grid,.ep-tiles{grid-template-columns:1fr}
.ef-head{padding:16px 18px 16px!important}
.em-form .ef-save{min-width:0}
}
@media (prefers-reduced-motion:reduce){
.em-prof,.em-form,.em-prof *,.em-form *,.em-prof *:before,.em-form *:before{animation:none!important;transition:none!important}
}
/* ── Fiche employé : badge professionnel ── */
@property --pf-rx{syntax:"<angle>";inherits:true;initial-value:0deg}
@property --pf-ry{syntax:"<angle>";inherits:true;initial-value:0deg}
@keyframes pfTurn{from{opacity:0;transform:rotateY(-78deg) rotateX(12deg) scale(.8)}35%{opacity:1}}
@keyframes pfShine{from{transform:translateX(-140%) skewX(-18deg)}to{transform:translateX(340%) skewX(-18deg)}}
@keyframes pfAura{0%,100%{transform:scale(1);opacity:.75}50%{transform:scale(1.12);opacity:1}}
@keyframes pfUp{from{opacity:0;transform:translateY(16px)}}
@keyframes pfDot{0%,100%{box-shadow:0 0 0 0 rgba(52,226,145,.55)}60%{box-shadow:0 0 0 7px rgba(52,226,145,0)}}
.em-pro{padding:0!important;gap:0!important;overflow:hidden!important;max-width:min(980px,95vw)!important;border-radius:28px!important;border:1px solid rgba(233,200,119,.35)!important;background:#fff!important;box-shadow:0 50px 120px -40px rgba(2,20,13,.85),0 0 0 1px rgba(255,255,255,.6) inset!important}
.pf{display:grid;grid-template-columns:380px minmax(0,1fr);max-height:min(700px,90dvh);color:#0f2a21}
.pf-side{position:relative;overflow:hidden;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;padding:40px 30px;background:radial-gradient(120% 80% at 20% 0%,rgba(233,200,119,.18),transparent 55%),radial-gradient(90% 70% at 100% 100%,rgba(18,168,106,.28),transparent 60%),linear-gradient(165deg,#062a1d,#031a12 70%)}
.pf-side:after{content:"";position:absolute;inset:0;background-image:radial-gradient(rgba(255,255,255,.06) 1px,transparent 1px);background-size:18px 18px;-webkit-mask-image:radial-gradient(circle at 50% 45%,#000,transparent 75%);mask-image:radial-gradient(circle at 50% 45%,#000,transparent 75%);pointer-events:none}
.pf-aura{position:absolute;left:50%;top:46%;width:340px;height:340px;margin:-170px 0 0 -170px;border-radius:50%;background:radial-gradient(closest-side,rgba(233,200,119,.28),rgba(18,168,106,.12) 55%,transparent);filter:blur(12px);animation:pfAura 6s ease-in-out infinite;pointer-events:none}
.pf-tilt{--pf-rx:0deg;--pf-ry:0deg;--pf-mx:50%;--pf-my:30%;--pf-hover:0;position:relative;z-index:1;width:276px;perspective:1100px;transition:--pf-rx .6s cubic-bezier(.2,.8,.2,1),--pf-ry .6s cubic-bezier(.2,.8,.2,1)}
.pf-card{position:relative;aspect-ratio:54/86;border-radius:22px;padding:20px 20px 18px;display:flex;flex-direction:column;align-items:center;overflow:hidden;color:#fff;transform:rotateX(var(--pf-rx)) rotateY(var(--pf-ry));transform-style:preserve-3d;
  background:repeating-linear-gradient(135deg,rgba(255,255,255,.028) 0 1px,transparent 1px 7px),radial-gradient(110% 60% at 50% 0%,rgba(233,200,119,.2),transparent 60%),linear-gradient(160deg,#0f4430,#072519 58%,#0b3f2c);
  box-shadow:inset 0 0 0 1px rgba(233,200,119,.55),inset 0 0 0 5px rgba(255,255,255,.03),0 40px 70px -28px rgba(0,0,0,.9),0 0 calc(var(--pf-hover) * 50px) rgba(233,200,119,.18);
  animation:pfTurn 1.15s var(--spring-bouncy,ease) .16s backwards}
.pf-ct{width:100%;display:flex;align-items:center;justify-content:space-between}
.pf-ct b{font-size:12.5px;font-weight:900;letter-spacing:.34em;background:linear-gradient(90deg,#f7e6b0,#c9a03d 50%,#f7e6b0);-webkit-background-clip:text;background-clip:text;color:transparent}
.pf-live{display:inline-flex;align-items:center;gap:6px;padding:4px 9px;border-radius:999px;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.14);font-size:10.5px;font-weight:800;color:rgba(255,255,255,.7)}
.pf-live i{width:7px;height:7px;border-radius:50%;background:#8a9a94}
.pf-live.in{color:#a9ffd6;border-color:rgba(52,226,145,.4);background:rgba(52,226,145,.12)}
.pf-live.in i{background:#34e291;animation:pfDot 1.8s ease-out infinite}
.pf-photo{margin-top:22px;width:132px;height:132px;padding:3px;border-radius:34px;background:conic-gradient(from 200deg,#f7e6b0,#b8892b,#f7e6b0,#8a6512,#f7e6b0);box-shadow:0 22px 36px -20px rgba(0,0,0,.95)}
.pf-photo img,.pf-photo span{width:100%;height:100%;display:flex;align-items:center;justify-content:center;object-fit:cover;border-radius:31px;border:3px solid #072519;background:linear-gradient(150deg,#15a56b,#0a5c3d);font-size:54px;font-weight:900;color:#fff}
.pf-id{text-align:center;margin-top:16px;min-width:0;width:100%}
.pf-cn{margin:0;font-size:21px;font-weight:900;line-height:1.15;letter-spacing:-.01em;overflow-wrap:anywhere}
.pf-cr{margin:7px 0 0;font-size:10.5px;font-weight:800;letter-spacing:.3em;text-transform:uppercase;color:#e9c877}
.pf-cd{margin:9px 0 0;font-size:12.5px;font-weight:700;color:rgba(255,255,255,.75)}
.pf-cd.dim{color:rgba(255,255,255,.45);font-style:italic}
.pf-cf{width:100%;margin-top:auto;padding-top:13px;border-top:1px solid rgba(233,200,119,.25);display:grid;grid-template-columns:1fr 1fr;gap:10px}
.pf-cf small{display:block;font-size:9px;font-weight:800;letter-spacing:.18em;text-transform:uppercase;color:rgba(255,255,255,.5)}
.pf-cf b{display:block;margin-top:3px;font:800 15px/1.1 ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.06em;color:#fff}
.pf-cf>div+div{text-align:right}
.pf-foil{position:absolute;inset:0;pointer-events:none;mix-blend-mode:color-dodge;opacity:calc(.1 + var(--pf-hover) * .32);transition:opacity .4s;background:radial-gradient(circle at var(--pf-mx) var(--pf-my),rgba(255,255,255,.5),transparent 40%),linear-gradient(115deg,transparent 25%,rgba(255,170,220,.35) 40%,rgba(160,210,255,.35) 50%,rgba(170,255,210,.35) 60%,transparent 75%);background-size:100% 100%,250% 250%;background-position:0 0,var(--pf-mx) var(--pf-my)}
.pf-shine{position:absolute;top:0;bottom:0;left:0;width:42%;pointer-events:none;background:linear-gradient(90deg,transparent,rgba(255,255,255,.22),transparent);animation:pfShine 1.2s .95s cubic-bezier(.4,0,.2,1) backwards;transform:translateX(340%) skewX(-18deg)}
.pf-stamp{position:absolute;top:47%;left:50%;transform:translate(-50%,-50%) rotate(-16deg);padding:5px 16px;border:3px solid #ef5b4d;border-radius:10px;background:rgba(40,0,0,.3);color:#ff8174;font-size:17px;font-weight:900;letter-spacing:.14em;text-transform:uppercase;white-space:nowrap}
.pf.off .pf-card{filter:grayscale(.85) brightness(.85)}
.pf-cap{position:relative;z-index:1;margin:0;font-size:10.5px;font-weight:800;letter-spacing:.32em;text-transform:uppercase;color:rgba(233,200,119,.6);animation:pfUp .6s .7s backwards}
.pf-main{min-width:0;overflow-y:auto;overscroll-behavior:contain;padding:30px 32px 30px;display:flex;flex-direction:column;gap:14px;background:linear-gradient(180deg,#fff,#f8fbf9)}
.pf-main>*{flex-shrink:0}
.pf-main>*,.pf-list>*,.pf-grid>*{animation:pfUp .6s cubic-bezier(.2,.8,.2,1) backwards;animation-delay:calc(.2s + var(--i,0) * 45ms)}
.pf-head{display:flex;align-items:flex-start;gap:14px}
.pf-ht{flex:1;min-width:0}
.pf-eye{margin:0;font-size:11px;font-weight:800;letter-spacing:.24em;text-transform:uppercase;color:#b08a2e}
.pf-head h2{margin:6px 0 0;font-size:30px;font-weight:900;line-height:1.1;letter-spacing:-.025em;color:#0b261c;overflow-wrap:anywhere}
.pf-tags{display:flex;flex-wrap:wrap;gap:6px;margin-top:12px}
.pf-tags span{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 11px;border-radius:999px;background:#f1f7f4;border:1px solid #dfece5;font-size:12.5px;font-weight:800;color:#24473a}
.pf-tags svg{width:13px;height:13px;color:#b08a2e}
.pf-tags .dim{color:#8aa59a;border-style:dashed}
.pf-tags .st i{width:7px;height:7px;border-radius:50%;background:#a7b6b0}
.pf-tags .st.in{background:#e3f9ee;border-color:#a9e8c8;color:#087a4b}.pf-tags .st.in i{background:#16c47a;animation:pfDot 1.8s ease-out infinite}
.pf-x{flex:none;width:42px;height:42px;border-radius:14px;border:1px solid #e1ece6;background:#fff;color:#24473a;display:flex;align-items:center;justify-content:center;cursor:pointer;transition:transform .25s cubic-bezier(.2,.9,.3,1.3),background .15s,border-color .15s}
.pf-x:hover{transform:rotate(90deg);background:#f1f7f4;border-color:#c8ddd2}.pf-x svg{width:19px;height:19px}
.pf-acts{display:flex;flex-wrap:wrap;gap:8px}
.pf-acts>*{position:relative;overflow:hidden;display:inline-flex;align-items:center;justify-content:center;gap:8px;height:44px;padding:0 16px;border-radius:14px;border:1px solid #dfece5;background:#fff;color:#0f2a21;font:inherit;font-size:14px;font-weight:800;text-decoration:none;cursor:pointer;transition:transform .2s cubic-bezier(.2,.9,.3,1.3),box-shadow .2s,border-color .2s}
.pf-acts>*:hover{transform:translateY(-2px);border-color:#b9d7c7;box-shadow:0 12px 22px -16px rgba(5,42,28,.6)}
.pf-acts>*:active{transform:scale(.97)}
.pf-acts svg{width:16px;height:16px}
.pf-acts .go{border-color:#0a4a32;color:#f7e6b0;background:linear-gradient(150deg,#0f6b47,#063a27);box-shadow:0 14px 26px -16px rgba(6,58,39,.95),inset 0 1px 0 rgba(255,255,255,.12)}
.pf-acts .go:after{content:"";position:absolute;inset:0;background:linear-gradient(105deg,transparent 35%,rgba(255,255,255,.25),transparent 65%);transform:translateX(-120%);transition:transform .7s ease}
.pf-acts .go:hover:after{transform:translateX(120%)}
.pf-today{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));border-radius:18px;border:1px solid #e1ece6;background:#fff;overflow:hidden}
.pf-today>div{padding:12px 15px;min-width:0}
.pf-today>div+div{border-left:1px solid #e9f1ed}
.pf-today small{display:block;font-size:10px;font-weight:800;letter-spacing:.16em;text-transform:uppercase;color:#7d968c}
.pf-today b{display:block;margin-top:4px;font-size:19px;font-weight:900;font-variant-numeric:tabular-nums;color:#0b261c;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pf-today .state b{font-size:14.5px;margin-top:7px}
.pf-today .state.ok{background:linear-gradient(180deg,#f0fbf5,#fff)}.pf-today .state.ok b{color:#087a4b}
.pf-today .state.late{background:linear-gradient(180deg,#fff7e8,#fff)}.pf-today .state.late b{color:#b4690e}
.pf-sec{margin:6px 0 0;display:flex;align-items:center;gap:10px;font-size:11px;font-weight:800;letter-spacing:.2em;text-transform:uppercase;color:#8aa59a}
.pf-sec:after{content:"";flex:1;height:1px;background:linear-gradient(90deg,#e3ece7,transparent)}
.pf-list{display:flex;flex-direction:column;gap:8px}
.pf-row{display:flex;align-items:center;gap:12px;padding:10px 12px;border-radius:16px;border:1px solid #e9f1ed;background:#fff;transition:border-color .2s,box-shadow .2s}
.pf-row:hover{border-color:#cfe3d8;box-shadow:0 10px 22px -18px rgba(5,42,28,.55)}
.pf-row .ic,.pf-tile .ic{flex:none;width:38px;height:38px;border-radius:12px;display:flex;align-items:center;justify-content:center;background:#eef6f2;color:#0a6a45;transition:transform .3s cubic-bezier(.2,.9,.3,1.4)}
.pf-row:hover .ic,.pf-tile:hover .ic{transform:scale(1.1) rotate(-6deg)}
.pf-row .ic svg,.pf-tile .ic svg{width:17px;height:17px}
.pf-row>div{flex:1;min-width:0}
.pf-row small,.pf-tile small{display:block;font-size:10px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:#7d968c}
.pf-row :is(a,b){display:block;margin-top:2px;font-size:15px;font-weight:800;color:#0b261c;text-decoration:none;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.pf-row a:hover{color:#0a6a45;text-decoration:underline}
.pf-row em,.pf-tile em{font-style:normal;font-weight:700;color:#a9bab3}
.pf-row.empty,.pf-tile.empty{border-style:dashed;background:transparent}
.cp{flex:none;width:34px;height:34px;border-radius:11px;border:1px solid #e1ece6;background:#fff;color:#5f7a6f;display:flex;align-items:center;justify-content:center;cursor:pointer;opacity:0;transform:scale(.85);transition:opacity .2s,transform .2s,background .2s,color .2s}
.pf-row:hover .cp,.cp:focus-visible,.cp.done{opacity:1;transform:none}
.cp.done{background:#e3f9ee;border-color:#a9e8c8;color:#087a4b}
.cp svg{width:15px;height:15px}
@media (hover:none){.cp{opacity:.75;transform:none}}
.pf-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}
.pf-tile{position:relative;padding:13px 14px;border-radius:16px;border:1px solid #e9f1ed;background:#fff;min-width:0;transition:transform .2s,border-color .2s,box-shadow .2s}
.pf-tile:hover{transform:translateY(-2px);border-color:#cfe3d8;box-shadow:0 14px 26px -20px rgba(5,42,28,.6)}
.pf-tile[data-tone="gold"] .ic{background:#fbf4df;color:#9a7217}
.pf-tile .ic{margin-bottom:10px}
.pf-tile b{display:block;margin-top:3px;font-size:15.5px;font-weight:900;color:#0b261c;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.pf-tile i{display:block;margin-top:2px;font-style:normal;font-size:11.5px;font-weight:700;color:#0a6a45}
.pf-docs{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.pf-docs button{position:relative;padding:0;border:1px solid #e1ece6;border-radius:14px;overflow:hidden;aspect-ratio:16/10;background:#f4f8f6;cursor:zoom-in;transition:transform .2s,box-shadow .2s}
.pf-docs button:hover{transform:translateY(-2px);box-shadow:0 16px 28px -18px rgba(5,42,28,.7)}
.pf-docs img{width:100%;height:100%;object-fit:cover;display:block}
.pf-docs span{position:absolute;left:8px;bottom:8px;padding:3px 9px;border-radius:999px;background:rgba(6,42,29,.82);color:#f7e6b0;font-size:10px;font-weight:800;letter-spacing:.1em;text-transform:uppercase}
.pf-load{display:flex;align-items:center;gap:8px;margin:0;font-size:13px;color:#0a6a45}.pf-load svg{width:16px;height:16px}
/* Tablette et téléphone : une colonne, badge horizontal */
@media (max-width:899px){
.em-pro{max-width:min(620px,96vw)!important;overflow-y:auto!important;max-height:92dvh!important}
.pf{grid-template-columns:1fr;max-height:none}
.pf-side{padding:30px 18px 22px}
.pf-aura{width:300px;height:300px;margin:-150px 0 0 -150px}
.pf-tilt{width:min(400px,100%)}
.pf-card{aspect-ratio:86/54;display:grid;grid-template-columns:auto minmax(0,1fr);grid-template-rows:auto 1fr auto;column-gap:16px;padding:16px 18px 14px;align-items:center}
.pf-ct{grid-column:1/-1}
.pf-photo{grid-row:2;margin:0;width:96px;height:96px;border-radius:26px}
.pf-photo img,.pf-photo span{border-radius:23px;font-size:40px}
.pf-id{grid-row:2;margin:0;text-align:left}
.pf-cn{font-size:19px}.pf-cr{margin-top:5px}.pf-cd{margin-top:6px}
.pf-cf{grid-column:1/-1;margin-top:10px;padding-top:10px}
.pf-cap{display:none}
.pf-main{overflow:visible;padding:22px 20px 26px}
.pf-head h2{font-size:24px}
.pf-acts .go{flex:1 1 100%}
.pf-acts>a{flex:1 1 0}
}
@media (max-width:380px){.pf-grid{grid-template-columns:1fr}.pf-today b{font-size:16px}.pf-photo{width:80px;height:80px}.pf-cn{font-size:17px}}
@media (prefers-reduced-motion:reduce){.pf *,.pf-card{animation:none!important;transition:none!important}}
.em-pick{flex:none;width:24px;height:24px;border-radius:8px;border:1.5px solid #b9cfc4;background:#fff;color:transparent;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;padding:0;transition:all .18s var(--spring-bouncy,ease)}
.em-pick svg{width:15px;height:15px;stroke-width:3}
.em-pick:hover{border-color:#12a86a}
.em-pick.on{background:linear-gradient(155deg,#12a86a,#0a6a45);border-color:#0a6a45;color:#fff;transform:scale(1.08);box-shadow:0 6px 14px -6px rgba(10,106,69,.8)}
.em-pick.dark{background:rgba(255,255,255,.12);border-color:rgba(255,255,255,.45);backdrop-filter:blur(4px)}
.em-pick.dark.on{background:#e9c877;border-color:#e9c877;color:#052a1c}
.em-rhead .who{gap:10px}
.em-bandl{display:flex;align-items:center;gap:8px;min-width:0}
.em-row.picked{background:linear-gradient(90deg,#e6f6ed,#f5fbf8)!important;box-shadow:inset 3px 0 0 #12a86a}
.em-card.picked{border-color:#12a86a;box-shadow:0 0 0 2px #12a86a,0 24px 44px -30px rgba(10,106,69,.9);transform:translateY(-2px)}
.em-row.moved,.em-card.moved{animation:emMoved 1.6s var(--spring-bouncy,ease) both}
@keyframes emMoved{0%{box-shadow:0 0 0 0 rgba(18,168,106,.5)}30%{box-shadow:0 0 0 6px rgba(18,168,106,.25)}100%{box-shadow:0 0 0 0 transparent}}
.em:has(.tb-dock){padding-bottom:110px}
@media (prefers-reduced-motion:reduce){.em-kpi>span.live i{animation:none}.em-card{transition:none}}
`
