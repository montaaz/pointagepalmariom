"use client"

import { Sidebar } from "@/components/sidebar"
import { StatCard } from "@/components/stat-card"
import { RealTimeTracking } from "@/components/real-time-tracking"
import { NotificationBell } from "@/components/notification-bell"
import { DashboardSkeleton } from "@/components/dashboard-skeleton"
import { Users, Clock, DollarSign, AlertCircle, Calendar, CheckCircle, Coffee, History, ChevronRight } from "lucide-react"
import { mockUsers, mockAttendance, mockAdvances, currentUser } from "@/lib/mock-data"
import { Card } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { gql, useQuery, useMutation, useLazyQuery } from "@apollo/client"
import { Suspense, useEffect, useMemo, useState } from "react"
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog"
import { format } from "date-fns"
import { fr } from "date-fns/locale"
import { useRouter } from "next/navigation"
import { getCurrentUser, setCurrentUser } from "@/lib/mock-data"
import Swal from "@/lib/nice-swal"

// Optimized query - fetch only active users
const GET_PERSONNEL_STATUS = gql`
  query GetPersonnelStatus($date: String) {
    personnelStatus(date: $date) {
      user {
        id
        username
        role
        departement
        base_salary
        photo
        is_blocked
      }
      clockIn
      clockOut
      state
      shift
      p1_in
      p1_out
      p2_in
      p2_out
      delay
      infraction
      remarque
    }
  }
`

const GET_PAYROLL_LOGS = gql`
  query GetPayrollLogs($month: String!) {
    getPayrollLogs(month: $month) {
      userId
      username
      date
      ts
      manager
      action
    }
  }
`

const GET_FINANCIAL_DATA = gql`
  query GetFinancialData($month: String, $payrollMonth: String!) {
    getAdvances(month: $month) {
      id
      user_id
      montant
    }
    getPayroll(month: $payrollMonth) {
      user_id
      date
      present
      infraction
      prime
      extra
      doublage
      acompte
    }
    getExtras(month: $payrollMonth) {
      id
      user_id
      montant
    }
  }
`

const SYNC_ATTENDANCE = gql`
    mutation SyncAttendance($date: String) {
      syncAttendance(date: $date)
    }
  `

const CHECK_USER_BLOCKED = gql`
  query CheckUserBlocked($username: String!) {
    checkUserBlocked(username: $username)
  }
`

function DashboardContent() {
  const router = useRouter();
  const [syncAttendance] = useMutation(SYNC_ATTENDANCE);
  const [checkBlocked] = useLazyQuery(CHECK_USER_BLOCKED, { fetchPolicy: "network-only" });

  // Check if current user is blocked on mount
  useEffect(() => {
    const sessionUser = getCurrentUser();
    if (!sessionUser?.name) return;

    const doCheck = async () => {
      try {
        const { data } = await checkBlocked({ variables: { username: sessionUser.name } });
        if (data?.checkUserBlocked === true) {
          setCurrentUser(null);
          await Swal.fire({
            icon: 'error',
            title: 'Compte Bloqué',
            text: 'Votre compte a été bloqué. Veuillez contacter l\'administrateur.',
            confirmButtonColor: '#1f6f54',
            allowOutsideClick: false,
            allowEscapeKey: false,
          });
          window.location.href = "/login";
        }
      } catch (e) {
        console.error("Block check error:", e);
      }
    };
    doCheck();
  }, []);

  // Use month format that matches server `month` column (e.g. "décembre 2025")
  // Logical Today (respected 07:00 AM cutoff)
  const getLogicalNow = () => {
    const d = new Date();
    if (d.getHours() < 4) {
      d.setDate(d.getDate() - 1);
    }
    return d;
  };

  const logicalNow = getLogicalNow();
  const currentMonth = logicalNow.toLocaleString('fr-FR', { month: 'long', year: 'numeric' });
  const payrollMonth = format(logicalNow, 'yyyy_MM');
  const today = format(logicalNow, 'yyyy-MM-dd');

  // Trigger sync on mount (non-blocking, in background)
  useEffect(() => {
    // Use setTimeout to ensure this doesn't block initial render
    const timer = setTimeout(() => {
      syncAttendance({ variables: { date: today } }).catch(e => console.error("Sync Error:", e));
    }, 100);
    return () => clearTimeout(timer);
  }, [today, syncAttendance]);

  // Split queries for better performance - load personnel status first
  const { data: personnelData, loading: personnelLoading, error: personnelError } = useQuery(GET_PERSONNEL_STATUS, {
    variables: { date: today },
    fetchPolicy: "cache-and-network",
    nextFetchPolicy: "cache-first",
    pollInterval: 30000, // Temps réel : toutes les 30 secondes
    onCompleted: (data) => {
    },
    onError: (error) => {
      console.error('[Dashboard] Personnel query error:', error);
    }
  });

  const { data: financialData, loading: financialLoading, error: financialError } = useQuery(GET_FINANCIAL_DATA, {
    variables: {
      month: currentMonth,
      payrollMonth: payrollMonth
    },
    fetchPolicy: "cache-and-network",
    nextFetchPolicy: "cache-first",
    skip: !personnelData,
    onCompleted: (data) => {
    },
    onError: (error) => {
      console.error('[Dashboard] Financial query error:', error);
    }
  });

  // Admin-only: aggregate Fiche de Présence audit logs for the current month
  const sessionRole = String(getCurrentUser()?.role || "").toLowerCase();
  const { data: payrollLogsData, refetch: refetchPayrollLogs } = useQuery(GET_PAYROLL_LOGS, {
    variables: { month: payrollMonth },
    fetchPolicy: "cache-and-network",
    nextFetchPolicy: "network-only",
    skip: sessionRole !== "admin",
  });
  const payrollLogs = payrollLogsData?.getPayrollLogs || [];
  const [logsModalOpen, setLogsModalOpen] = useState(false);

  const openLogsModal = () => {
    refetchPayrollLogs?.();
    setLogsModalOpen(true);
  };

  const error = personnelError || financialError;
  const data = personnelData && financialData ? {
    personnelStatus: personnelData.personnelStatus,
    getAdvances: financialData.getAdvances,
    getPayroll: financialData.getPayroll,
    getExtras: financialData.getExtras,
    getRetards: [],
    getAbsents: []
  } : null;

  useEffect(() => {
    if (personnelLoading) {
    }
    if (financialLoading) {
    }
  }, [personnelLoading, financialLoading]);

  const stats = useMemo(() => {
    if (!data) return null;

    const advances = data.getAdvances || [];
    const advancesTotal = advances.reduce((sum: number, a: any) => sum + (a.montant || 0), 0);
    const advancesCount = advances.length;
    const personnel = data.personnelStatus || [];
    const payrollRecords = data.getPayroll || [];

    const validPersonnel = personnel.filter((p: any) => p.user.role !== "admin" && !p.user.is_blocked);
    const theoreticalTotalSalaries = validPersonnel.reduce((sum: number, p: any) => sum + (p.user.base_salary || 0), 0);

    const totalInfractions = payrollRecords.reduce((sum: number, r: any) => sum + (r.infraction || 0), 0);
    const totalPrimes = payrollRecords.reduce((sum: number, r: any) => sum + (r.prime || 0), 0);
    const totalExtras = payrollRecords.reduce((sum: number, r: any) => sum + (r.extra || 0), 0);
    const totalDoublages = payrollRecords.reduce((sum: number, r: any) => sum + (r.doublage || 0), 0);

    const yesterday = getLogicalNow();
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayStr = format(yesterday, 'yyyy-MM-dd');

    const totalAbsenceCosts = validPersonnel.reduce((sum: number, p: any) => {
      const userRecords = payrollRecords.filter((r: any) => String(r.user_id) === String(p.user.id));
      const dayValue = (p.user.base_salary || 0) / 30;

      const absenceCount = userRecords.filter((r: any) => {
        return r.date && r.date <= yesterdayStr && r.present === 0;
      }).length;

      return sum + (absenceCount * dayValue);
    }, 0);

    const totalPenaltiesAndAbsences = totalInfractions + totalAbsenceCosts;
    // Net Salary Logic: (Base + Primes + Extras + Doublages) - Advances - Deductions
    const resteAPayer = (theoreticalTotalSalaries + totalPrimes + totalExtras + totalDoublages) - advancesTotal - totalPenaltiesAndAbsences;

    const totalEmployees = validPersonnel.length;
    const expectedToday = validPersonnel.filter((p: any) => p.state !== "Repos" && p.state !== "Congé");
    const presentCount = expectedToday.filter((p: any) => p.state === "Présent" || p.state === "Retard").length;
    const retardsCount = expectedToday.filter((p: any) => p.state === "Retard").length;

    const absentsCount = validPersonnel.filter((p: any) => p.state === "Absent" || p.state === "Missing_Exit").length;
    const reposCount = validPersonnel.filter((p: any) => p.state === "Repos").length;

    // Sur place en ce moment : a pointé son entrée et pas encore sa sortie.
    // En coupure : sorti à la pause (P1 sortie) jusqu'au retour (P2 entrée).
    const t = (v: any) => (v && /\d/.test(String(v)) ? String(v) : null);
    const isOnSite = (p: any) => {
      if (!t(p.clockIn) && !t(p.p1_in)) return false;
      if (t(p.p2_in)) return !t(p.p2_out);
      if (t(p.p1_out)) return false;
      return !t(p.clockOut);
    };
    const onSiteCount = validPersonnel.filter(isOnSite).length;
    const leftCount = Math.max(0, presentCount - expectedToday.filter((p: any) => (p.state === "Présent" || p.state === "Retard") && isOnSite(p)).length);

    const attendanceRate = expectedToday.length > 0 ? Math.round((presentCount / expectedToday.length) * 100) : 0;

    const totalDelayMins = expectedToday.reduce((sum: number, p: any) => {
      if (p.state === "Retard" && p.delay) {
        let mins = 0;
        const hMatch = p.delay.match(/(\d+)h/);
        const mMatch = p.delay.match(/(\d+)m($|\s)/); // Match 'm' at end or followed by space
        const minMatch = p.delay.match(/(\d+) min/);

        if (hMatch) mins += parseInt(hMatch[1]) * 60;
        if (mMatch) mins += parseInt(mMatch[1]);
        if (minMatch) mins += parseInt(minMatch[1]);

        if (!hMatch && !mMatch && !minMatch) {
          const simpleMatch = p.delay.match(/^(\d+)$/);
          if (simpleMatch) mins += parseInt(simpleMatch[1]);
        }
        return sum + mins;
      }
      return sum;
    }, 0);

    return {
      advances,
      advancesTotal,
      advancesCount,
      theoreticalTotalSalaries,
      totalInfractions,
      totalPenaltiesAndAbsences,
      resteAPayer,
      presentCount,
      onSiteCount,
      leftCount,
      retardsCount,
      absentsCount,
      reposCount,
      totalDelayMins,
      totalEmployees,
      attendanceRate,
      personnel
    };
  }, [data]);

  // Show skeleton only if we have no data at all
  if (personnelLoading && !personnelData) {
    return <DashboardSkeleton />;
  }

  // Show partial data while financial data loads
  if (personnelData && financialLoading && !financialData) {
    // Will render with partial data below
  }

  if (error) {
    return (
      <div className="flex h-screen items-center justify-center bg-[#f4f8f5]">
        <div className="text-center space-y-4 p-8 bg-white rounded-xl shadow-xl border border-red-100">
          <AlertCircle className="h-12 w-12 text-red-500 mx-auto" />
          <h2 className="text-xl font-bold text-[#12332a]">Erreur de Connexion</h2>
          <p className="text-[#4d665d] max-w-md">{error.message}</p>
          <Button onClick={() => window.location.reload()} className="bg-[#1f6f54] text-white">Réessayer</Button>
        </div>
      </div>
    );
  }

  const {
    advances = [],
    advancesTotal = 0,
    advancesCount = 0,
    resteAPayer = 0,
    totalPenaltiesAndAbsences = 0,
    presentCount = 0,
    onSiteCount = 0,
    leftCount = 0,
    retardsCount = 0,
    absentsCount = 0,
    reposCount = 0,
    totalDelayMins = 0,
    totalEmployees = 0,
    attendanceRate = 0,
    personnel = []
  } = stats || {};

  // Determine permissions
  let permissions: any = {};
  if (currentUser.permissions) {
    try {
      permissions = JSON.parse(currentUser.permissions) || {};
    } catch (e) {
      permissions = {};
    }
  }

  const canSee = (cat: string, key: string) => {
    if (currentUser.role === 'admin') return true;
    if (!permissions[cat]) return true; // Default to true if not set? Request says "on/off", imply control.
    return permissions[cat][key] !== false;
  }

  // Admin and Manager Dashboard
  if (currentUser.role === "admin" || currentUser.role === "manager") {

    return (
      <div className="flex h-screen overflow-hidden flex-col bg-[#f4f8f5] lg:flex-row">
        <Sidebar />
        <main className="flex-1 overflow-y-auto pt-16 lg:pt-0 h-full">
          <div className="px-4 pt-5 sm:px-6 lg:px-10 lg:pt-8">
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="text-xs sm:text-sm font-medium text-[#4d665d] first-letter:uppercase">
                  {format(logicalNow, 'EEEE d MMMM', { locale: fr })} · {currentUser.role === "admin" ? "Contrôle total" : "Gestion magasin"}
                </p>
                <h1 className="text-2xl sm:text-3xl lg:text-4xl font-semibold text-[#12332a] tracking-tight truncate">
                  Tableau de bord
                </h1>
              </div>
              <NotificationBell />
            </div>

            <div className="hero-card relative mt-5 overflow-hidden rounded-[28px] p-5 sm:p-7 lg:p-9 text-white">
              <div className="relative z-10 flex items-center justify-between gap-5">
                <div className="min-w-0 space-y-3 sm:space-y-4">
                  <span className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-[11px] font-medium backdrop-blur-sm">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-300 animate-pulse" />
                    En direct
                  </span>
                  <h2 className="text-xl sm:text-3xl lg:text-4xl font-semibold leading-tight tracking-tight">
                    Bonjour {currentUser.name},
                    <span className="block text-white/70">
                      {canSee('dashboard', 'presence_actuelle')
                        ? `${onSiteCount} collaborateur${onSiteCount > 1 ? "s" : ""} au travail.`
                        : "bonne journée de travail."}
                    </span>
                  </h2>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      onClick={() => router.push("/attendance")}
                      className="rounded-full bg-white px-4 py-2 text-xs sm:text-sm font-semibold text-[#12332a] shadow-sm active:scale-95 transition-transform"
                    >
                      Voir les présences
                    </button>
                    <button
                      onClick={() => router.push("/calendar/all")}
                      className="rounded-full border border-white/30 bg-white/10 px-4 py-2 text-xs sm:text-sm font-semibold text-white active:scale-95 transition-transform"
                    >
                      Calendrier
                    </button>
                  </div>
                </div>
                {canSee('dashboard', 'presence_actuelle') && (
                  <div className="relative h-24 w-24 sm:h-32 sm:w-32 lg:h-36 lg:w-36 shrink-0">
                    <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
                      <circle cx="50" cy="50" r="42" fill="none" stroke="rgba(255,255,255,0.16)" strokeWidth="9" />
                      <circle
                        cx="50" cy="50" r="42" fill="none" stroke="#f1d98a" strokeWidth="9" strokeLinecap="round"
                        strokeDasharray={2 * Math.PI * 42}
                        strokeDashoffset={2 * Math.PI * 42 * (1 - Math.min(100, Math.max(0, attendanceRate)) / 100)}
                        style={{ transition: "stroke-dashoffset 800ms ease" }}
                      />
                    </svg>
                    <div className="absolute inset-0 flex flex-col items-center justify-center">
                      <span className="text-xl sm:text-3xl font-semibold leading-none">{attendanceRate}%</span>
                      <span className="mt-1 text-[9px] sm:text-[11px] font-medium text-white/70">présence</span>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="p-4 sm:p-6 lg:p-10 space-y-8 lg:space-y-10">
            <div className="grid gap-3 sm:gap-5 grid-cols-2 md:grid-cols-3 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-4 animate-in fade-in slide-in-from-top-10 duration-700 items-stretch">
              {canSee('dashboard', 'total_personnel') && currentUser.role !== 'manager' && (
                <StatCard
                  title="Total Personnel"
                  value={totalEmployees}
                  icon={Users}
                  color="bronze"
                  change={`${totalEmployees} collaborateurs`}
                  trend="neutral"
                  href="/employees"
                />
              )}
              {canSee('dashboard', 'presence_actuelle') && (
                <StatCard
                  title="Présence Actuelle"
                  value={onSiteCount}
                  icon={CheckCircle}
                  color="copper"
                  change={`Sur place · ${leftCount} sorti${leftCount > 1 ? "s" : ""} sur ${presentCount} pointé${presentCount > 1 ? "s" : ""}`}
                  trend="neutral"
                  href="/attendance"
                />
              )}

              {canSee('dashboard', 'en_retard') && (
                <StatCard
                  title="En Retard"
                  value={retardsCount}
                  icon={Clock}
                  color="red"
                  change={`- ${totalDelayMins >= 60 ? `${Math.floor(totalDelayMins / 60)}h ${totalDelayMins % 60}m` : `${totalDelayMins} min`} total`}
                  trend={retardsCount > 0 ? "down" : "up"}
                  href="/attendance"
                />
              )}
              {canSee('dashboard', 'absences') && (
                <StatCard
                  title="Absences"
                  value={absentsCount}
                  icon={AlertCircle}
                  color="red"
                  change={`- ${absentsCount} aujourd'hui`}
                  trend={absentsCount > 0 ? "down" : "up"}
                  href="/attendance"
                />
              )}
              {canSee('dashboard', 'en_repos') && (
                <StatCard
                  title="En Repos"
                  value={reposCount}
                  icon={Coffee}
                  color="copper"
                  change={`${reposCount} aujourd'hui`}
                  trend="neutral"
                  href="/attendance"
                />
              )}
              {canSee('dashboard', 'les_avances') && (
                <StatCard
                  title="Les Avances"
                  value={`${advancesTotal} DT`}
                  icon={DollarSign}
                  color="gold"
                  change={`${advancesCount} avances`}
                  trend={advancesTotal > 0 ? "up" : "down"}
                  href="/advances"
                />
              )}
              {canSee('dashboard', 'reste_a_payer') && (
                <StatCard
                  title="Reste à Payer"
                  value={`${Math.round(resteAPayer)} DT`}
                  icon={DollarSign}
                  color="gold"
                  change={`Pénalités: -${Math.round(totalPenaltiesAndAbsences)} DT`}
                  trend="down"
                  href="/payroll"
                />
              )}
              {currentUser.role === "admin" && (
                <StatCard
                  title="Journal Fiches"
                  value={payrollLogs.length >= 500 ? "500+" : payrollLogs.length}
                  icon={History}
                  color="bronze"
                  change="Voir les modifications"
                  trend="neutral"
                  onClick={openLogsModal}
                />
              )}
            </div>

            <div className="mt-8 lg:mt-10">
              <RealTimeTracking initialData={personnel} />
            </div>
          </div>
        </main>

        {/* Admin-only: Journal des Fiches de Présence modal */}
        {currentUser.role === "admin" && (
          <Dialog open={logsModalOpen} onOpenChange={setLogsModalOpen}>
            <DialogContent className="bg-white sm:max-w-[560px] w-[95vw] rounded-[2rem] p-0 overflow-hidden border-none shadow-2xl max-h-[85vh] flex flex-col">
              <div className="bg-gradient-to-r from-[#1f6f54] to-[#a67c2e] p-6 text-white shrink-0">
                <DialogTitle className="text-xl font-black uppercase tracking-tight flex items-center gap-3">
                  <History className="h-6 w-6" /> Journal des Fiches de Présence
                </DialogTitle>
                <DialogDescription className="text-white/80 font-bold text-[11px] uppercase tracking-[0.15em] mt-1">
                  {payrollLogs.length} action(s) · {format(logicalNow, 'MMMM yyyy', { locale: fr })}
                </DialogDescription>
              </div>
              <div className="p-4 sm:p-5 overflow-y-auto custom-scrollbar">
                {payrollLogs.length === 0 ? (
                  <p className="text-center text-sm text-[#4d665d]/60 font-medium py-10">Aucune modification enregistrée ce mois-ci.</p>
                ) : (
                  <div className="divide-y divide-[#b9cfc4]/15">
                    {payrollLogs.map((log: any, i: number) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => { setLogsModalOpen(false); router.push(`/payroll/fiche/${log.userId}?month=${payrollMonth}&date=${log.date}`) }}
                        className="w-full flex items-center gap-3 text-left py-3 px-2 hover:bg-[#f4f8f5]/70 rounded-lg transition-colors group"
                      >
                        <div className="bg-[#1f6f54]/10 p-2 rounded-xl shrink-0">
                          <History className="h-4 w-4 text-[#1f6f54]" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-bold text-[#12332a] leading-snug">
                            <span className="text-[#1f6f54]">{log.manager}</span> {log.action}
                          </p>
                          <p className="text-[11px] text-[#4d665d]/70 mt-0.5">
                            {log.username} · {log.date ? format(new Date(log.date), "dd/MM/yyyy", { locale: fr }) : ""}
                            {log.ts ? ` · ${format(new Date(log.ts), "HH:mm", { locale: fr })}` : ""}
                          </p>
                        </div>
                        <ChevronRight className="h-4 w-4 text-[#1f6f54]/40 group-hover:text-[#1f6f54] shrink-0" />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </DialogContent>
          </Dialog>
        )}
      </div>
    )
  }

  // Employee Dashboard (Keep using mock/mixed for personal view until fully migrated)
  const userAttendance = mockAttendance.filter((a) => a.userId === currentUser.id)
  const todayRecord = userAttendance.find((a) => a.date === today)
  const thisWeekHours = userAttendance.filter((a) => a.hours).reduce((sum, a) => sum + (a.hours || 0), 0)
  const thisMonthDays = userAttendance.filter((a) => a.date.startsWith(today.substring(0, 7))).length

  // Calculate personal advances total and count
  const myAdvances = advances.filter((a: any) => ((a.user_id || a.userId || "") + "") === currentUser.id);
  const myAdvancesTotal = myAdvances.reduce((sum: number, a: any) => sum + (a.montant || 0), 0);
  const myAdvancesCount = myAdvances.length;

  return (
    <div className="flex h-screen overflow-hidden flex-col bg-[#f4f8f5] lg:flex-row">
      <Sidebar />
      <main className="flex-1 overflow-y-auto pt-16 lg:pt-0 h-full">
        <div className="border-b border-[#b9cfc4] bg-white p-6 sm:p-8 lg:p-10 shadow-sm">
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="pa-eyebrow">Accueil</p>
              <h1 className="font-[family-name:var(--font-heading)] text-3xl sm:text-4xl lg:text-5xl font-bold text-[#1f6f54]">
                Mon Tableau de bord
              </h1>
              <p className="mt-2 text-base sm:text-lg lg:text-xl text-[#4d665d]">Bienvenue {currentUser.name}</p>
            </div>
            <NotificationBell />
          </div>
        </div>

        <div className="p-6 sm:p-8 lg:p-10">
          {/* Personal Statistics */}
          <div className="grid gap-6 sm:gap-8 grid-cols-1 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              title="Heures Cette Semaine"
              value={`${thisWeekHours}h`}
              icon={Clock}
              color="bronze"
              change={thisWeekHours >= 40 ? "Objectif atteint" : `${40 - thisWeekHours}h restantes`}
              trend={thisWeekHours >= 40 ? "up" : "down"}
              href="/attendance"
            />
            <StatCard
              title="Statut Aujourd'hui"
              value={
                todayRecord
                  ? todayRecord.status === "present"
                    ? "Présent"
                    : todayRecord.status === "late"
                      ? "En retard"
                      : "Absent"
                  : "Non pointé"
              }
              icon={CheckCircle}
              color="copper"
              change={todayRecord ? `${todayRecord.hours || 0}h travaillées` : "Pointer maintenant"}
              trend={todayRecord && todayRecord.status === "present" ? "up" : "down"}
              href="/attendance"
            />
            <StatCard
              title="Jours ce Mois"
              value={thisMonthDays}
              icon={Calendar}
              color="gold"
              change="Jours travaillés"
              trend="up"
              href="/attendance"
            />
            <StatCard
              title="Mes Avances"
              value={`${myAdvancesTotal} DT`}
              icon={DollarSign}
              color="bronze"
              change={myAdvancesCount > 0 ? `${myAdvancesCount} demandes` : "Aucune demande"}
              trend={myAdvancesCount > 0 ? "up" : "down"}
              href="/advances"
            />
          </div>

          {/* Quick Actions */}
          <div className="mt-8 lg:mt-10">
            <h2 className="font-[family-name:var(--font-heading)] text-2xl sm:text-3xl lg:text-4xl font-bold text-[#1f6f54] mb-6">
              Actions Rapides
            </h2>
            <div className="grid gap-6 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
              <Card className="border-[#b9cfc4] bg-white p-6 lg:p-8 shadow-md hover:shadow-lg transition-shadow cursor-pointer hover:border-[#1f6f54]">
                <div className="flex items-center gap-4 lg:gap-6">
                  <div className="rounded-full bg-gradient-to-br from-[#1f6f54]/20 to-[#1f6f54]/5 p-4 lg:p-5 border border-[#1f6f54]/30">
                    <Clock className="h-7 w-7 lg:h-8 lg:w-8 text-[#1f6f54]" />
                  </div>
                  <div>
                    <h3 className="font-semibold text-lg lg:text-xl text-[#12332a]">Pointer</h3>
                    <p className="text-base lg:text-lg text-[#4d665d]">Entrée/Sortie</p>
                  </div>
                </div>
              </Card>

              <Card className="border-[#b9cfc4] bg-white p-6 lg:p-8 shadow-md hover:shadow-lg transition-shadow cursor-pointer hover:border-[#a67c2e]">
                <div className="flex items-center gap-4 lg:gap-6">
                  <div className="rounded-full bg-gradient-to-br from-[#a67c2e]/20 to-[#a67c2e]/5 p-4 lg:p-5 border border-[#a67c2e]/30">
                    <DollarSign className="h-7 w-7 lg:h-8 lg:w-8 text-[#a67c2e]" />
                  </div>
                  <div>
                    <h3 className="font-semibold text-lg lg:text-xl text-[#12332a]">Demander Avance</h3>
                    <p className="text-base lg:text-lg text-[#4d665d]">Nouvelle demande</p>
                  </div>
                </div>
              </Card>

              <Card className="border-[#b9cfc4] bg-white p-6 lg:p-8 shadow-md hover:shadow-lg transition-shadow cursor-pointer hover:border-[#c9a227]">
                <div className="flex items-center gap-4 lg:gap-6">
                  <div className="rounded-full bg-gradient-to-br from-[#c9a227]/20 to-[#c9a227]/5 p-4 lg:p-5 border border-[#c9a227]/30">
                    <Calendar className="h-7 w-7 lg:h-8 lg:w-8 text-[#c9a227]" />
                  </div>
                  <div>
                    <h3 className="font-semibold text-lg lg:text-xl text-[#12332a]">Mon Planning</h3>
                    <p className="text-base lg:text-lg text-[#4d665d]">Voir calendrier</p>
                  </div>
                </div>
              </Card>
            </div>
          </div>

          {/* Recent Activity */}
          <div className="mt-8 lg:mt-10">
            <h2 className="font-[family-name:var(--font-heading)] text-2xl sm:text-3xl lg:text-4xl font-bold text-[#1f6f54] mb-6">
              Activité Récente
            </h2>
            <Card className="border-[#b9cfc4] bg-white shadow-md">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[600px]">
                  <thead>
                    <tr className="border-b border-[#b9cfc4]">
                      <th className="p-4 sm:p-5 lg:p-6 text-left text-sm sm:text-base lg:text-lg font-medium text-[#4d665d]">
                        Date
                      </th>
                      <th className="p-4 sm:p-5 lg:p-6 text-left text-sm sm:text-base lg:text-lg font-medium text-[#4d665d]">
                        Entrée
                      </th>
                      <th className="p-4 sm:p-5 lg:p-6 text-left text-sm sm:text-base lg:text-lg font-medium text-[#4d665d]">
                        Sortie
                      </th>
                      <th className="p-4 sm:p-5 lg:p-6 text-left text-sm sm:text-base lg:text-lg font-medium text-[#4d665d]">
                        Heures
                      </th>
                      <th className="p-4 sm:p-5 lg:p-6 text-left text-sm sm:text-base lg:text-lg font-medium text-[#4d665d]">
                        Statut
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {userAttendance.slice(0, 5).map((record) => (
                      <tr key={record.id} className="border-b border-[#b9cfc4]/50">
                        <td className="p-4 sm:p-5 lg:p-6 text-sm sm:text-base lg:text-lg text-[#12332a]">
                          {format(new Date(record.date), "dd/MM/yyyy")}
                        </td>
                        <td className="p-4 sm:p-5 lg:p-6 text-sm sm:text-base lg:text-lg text-[#12332a]">
                          {record.clockIn}
                        </td>
                        <td className="p-4 sm:p-5 lg:p-6 text-sm sm:text-base lg:text-lg text-[#12332a]">
                          {record.clockOut || "-"}
                        </td>
                        <td className="p-4 sm:p-5 lg:p-6 font-[family-name:var(--font-heading)] text-sm sm:text-base lg:text-lg font-bold text-[#12332a]">
                          {record.hours || 0}h
                        </td>
                        <td className="p-4 sm:p-5 lg:p-6">
                          <span
                            className={`rounded-full px-3 sm:px-4 lg:px-5 py-1.5 sm:py-2 text-sm sm:text-base font-medium ${record.status === "present"
                              ? "bg-emerald-100 text-emerald-700 border border-emerald-200"
                              : record.status === "late"
                                ? "bg-amber-100 text-amber-700 border border-amber-200"
                                : record.status === "absent"
                                  ? "bg-red-100 text-red-700 border border-red-200"
                                  : "bg-blue-100 text-blue-700 border border-blue-200"
                              }`}
                          >
                            {record.status === "present"
                              ? "Présent"
                              : record.status === "late"
                                ? "Retard"
                                : record.status === "absent"
                                  ? "Absent"
                                  : "Demi-journée"}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {userAttendance.length === 0 && (
                <div className="p-12 text-center text-[#4d665d]">
                  <p className="text-base lg:text-lg">Aucune activité récente</p>
                </div>
              )}
            </Card>
          </div>
        </div>
      </main>
    </div>
  )
}

export default function DashboardPage() {
  return (
    <Suspense fallback={<div>Chargement...</div>}>
      <DashboardContent />
    </Suspense>
  )
}


