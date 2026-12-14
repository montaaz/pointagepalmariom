"use client"

import { pickFile } from "@/components/nice-file"
import { askConfirm } from "@/components/nice-dialogs"
import { useRef, useState } from "react"
import { gql, useMutation, useQuery } from "@apollo/client"
import { Check, CheckCircle2, Copy, FileKey2, Lock, Package, ShieldCheck, Trash2, Upload, AlertTriangle, Sparkles } from "lucide-react"
import { Sidebar } from "@/components/sidebar"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { cn } from "@/lib/utils"
import { getCurrentUser } from "@/lib/mock-data"
import { GET_MODULES, useModules, type AppModule } from "@/hooks/use-modules"
import { BASE_PACK_NAME, BASE_PACK_PRICE_HT, PRICE_UNIT, VENDOR, formatPrice } from "@/lib/modules"

const GET_INFO = gql`
  query GetModuleAdminInfo {
    getInstallationInfo { installationId employeeCount }
    getModuleLicenses { licenseId client modules issuedAt expiresAt maxEmployees installedAt installedBy expired }
  }
`
const INSTALL = gql`
  mutation InstallModuleFile($content: String!) {
    installModuleFile(content: $content) { success message modules }
  }
`
const REMOVE = gql`
  mutation RemoveModuleLicense($licenseId: String!) { removeModuleLicense(licenseId: $licenseId) }
`

const fmtDate = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString("fr-FR", { day: "2-digit", month: "long", year: "numeric" }) : "—")

export default function ModulesPage() {
  const user = getCurrentUser()
  const isAdmin = user?.role === "admin"
  const { modules, ready, refetch } = useModules()
  const { data: info, refetch: refetchInfo } = useQuery(GET_INFO, { fetchPolicy: "cache-and-network", skip: !isAdmin })
  const [install, { loading: installing }] = useMutation(INSTALL, { refetchQueries: [{ query: GET_MODULES }] })
  const [remove] = useMutation(REMOVE, { refetchQueries: [{ query: GET_MODULES }] })

  const fileRef = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const [copied, setCopied] = useState(false)
  const [result, setResult] = useState<{ success: boolean; message: string } | null>(null)

  const baseModules = modules.filter((m) => m.tier === "base")
  const paidModules = modules.filter((m) => m.tier === "paid")
  const activePaid = paidModules.filter((m) => m.active)
  const monthlyTotal = BASE_PACK_PRICE_HT + activePaid.reduce((s, m) => s + (m.priceHT || 0), 0)
  const installationId: string = info?.getInstallationInfo?.installationId || ""
  const employeeCount: number = info?.getInstallationInfo?.employeeCount ?? 0
  const licenses: any[] = info?.getModuleLicenses || []
  const nameOf = (key: string) => modules.find((m) => m.key === key)?.name || key

  const handleFile = async (file?: File | null) => {
    if (!file) return
    setResult(null)
    if (file.size > 64 * 1024) {
      setResult({ success: false, message: "Fichier trop volumineux : un fichier module (.axmod) fait quelques Ko." })
      return
    }
    try {
      const content = await file.text()
      const res = await install({ variables: { content } })
      setResult(res.data?.installModuleFile || { success: false, message: "Réponse inattendue du serveur." })
      await Promise.all([refetch(), refetchInfo()])
    } catch (e: any) {
      setResult({ success: false, message: e?.message || "Erreur pendant l'installation." })
    } finally {
      if (fileRef.current) fileRef.current.value = ""
    }
  }

  const handleRemove = async (licenseId: string, names: string) => {
    if (!await askConfirm(`Désinstaller ${names} ?\n\nLes données sont conservées, mais les pages seront verrouillées jusqu'à la réinstallation du fichier module.`)) return
    await remove({ variables: { licenseId } })
    setResult(null)
    await Promise.all([refetch(), refetchInfo()])
  }

  const copyId = async () => {
    try { await navigator.clipboard.writeText(installationId); setCopied(true); setTimeout(() => setCopied(false), 1500) } catch { }
  }

  if (!isAdmin) {
    return (
      <div className="flex h-screen overflow-hidden flex-col bg-[#f4f8f5] lg:flex-row">
        <Sidebar />
        <main className="flex-1 flex items-center justify-center p-6 pt-24 lg:pt-6">
          <p className="text-[#4d665d] font-medium">Cette page est réservée à l'administrateur.</p>
        </main>
      </div>
    )
  }

  return (
    <div className="flex h-screen overflow-hidden flex-col bg-[#f4f8f5] lg:flex-row">
      <Sidebar />
      <main className="flex-1 overflow-y-auto pt-20 lg:pt-0 h-full">
        {/* Header */}
        <div className="border-b border-[#b9cfc4]/30 bg-white/95 backdrop-blur-md">
          <div className="px-4 sm:px-8 lg:px-10 py-5 sm:py-6 lg:py-8 flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <div className="min-w-0">
              <p className="pa-eyebrow">Administration</p>
              <h1 className="font-[family-name:var(--font-heading)] text-3xl sm:text-4xl font-bold text-[#12332a] flex items-center gap-3">
                <Package className="h-8 w-8 text-[#1f6f54] shrink-0" /> Modules
              </h1>
              <p className="mt-1 text-sm sm:text-base text-[#4d665d]">
                Activez les fonctionnalités dont vous avez besoin. Solution éditée par {VENDOR}.
              </p>
            </div>
            <div className="rounded-2xl border border-[#b9cfc4]/50 bg-[#f4f8f5] px-5 py-3 text-right shrink-0">
              <p className="text-[10px] font-black uppercase tracking-[0.2em] text-[#4d665d]">Votre licence</p>
              <p className="font-[family-name:var(--font-heading)] text-2xl font-black text-[#1f6f54] leading-tight">{formatPrice(monthlyTotal)}</p>
              <p className="text-[11px] text-[#4d665d]">{PRICE_UNIT}</p>
            </div>
          </div>
        </div>

        <div className="px-4 sm:px-8 lg:px-10 py-6 sm:py-8 space-y-8 max-w-7xl">
          {/* Install zone */}
          <div className="grid gap-4 sm:gap-6 grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
            <Card
              onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => { e.preventDefault(); setDragging(false); handleFile(e.dataTransfer.files?.[0]) }}
              className={cn(
                "border-2 border-dashed bg-white p-5 sm:p-8 rounded-2xl text-center transition-colors",
                dragging ? "border-[#1f6f54] bg-[#1f6f54]/5" : "border-[#b9cfc4]"
              )}
            >
              <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#f4f8f5] text-[#1f6f54] border border-[#b9cfc4]/50">
                <FileKey2 className="h-7 w-7" />
              </div>
              <h2 className="text-lg sm:text-xl font-bold text-[#12332a]">Installer un module</h2>
              <p className="mt-1 text-sm text-[#4d665d]">
                Déposez ici le fichier <span className="font-bold">.axmod</span> reçu de {VENDOR}, ou choisissez-le sur votre ordinateur.
              </p>
              <input
                ref={fileRef}
                type="file"
                accept=".axmod,application/json"
                className="hidden"
                onChange={(e) => handleFile(e.target.files?.[0])}
              />
              <Button
                onClick={async () => handleFile(await pickFile({ title: "Installer un module", accept: ".axmod,application/json", hint: "Fichier module .axmod" }))}
                disabled={installing}
                className="mt-4 self-center max-w-full bg-gradient-to-r from-[#1f6f54] to-[#a67c2e] text-white hover:opacity-90 h-11 px-6 rounded-xl font-bold"
              >
                <Upload className="mr-2 h-5 w-5" /> {installing ? "Installation…" : "Choisir un fichier module"}
              </Button>
              {result && (
                <div
                  role="status"
                  className={cn(
                    "mt-4 flex items-start gap-2 rounded-xl border px-4 py-3 text-left text-sm font-medium",
                    result.success ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-red-200 bg-red-50 text-red-700"
                  )}
                >
                  {result.success ? <CheckCircle2 className="h-5 w-5 shrink-0" /> : <AlertTriangle className="h-5 w-5 shrink-0" />}
                  <span>{result.message}</span>
                </div>
              )}
            </Card>

            <Card className="border-[#b9cfc4] bg-white p-5 sm:p-6 rounded-2xl">
              <h2 className="text-sm font-black uppercase tracking-[0.15em] text-[#1f6f54] flex items-center gap-2">
                <ShieldCheck className="h-4 w-4" /> Votre installation
              </h2>
              <p className="mt-3 text-xs text-[#4d665d]">
                Communiquez cet identifiant à {VENDOR} pour commander un module : le fichier sera émis pour cette installation uniquement.
              </p>
              <div className="mt-3 flex items-center gap-2">
                <code className="min-w-0 flex-1 truncate rounded-lg border border-[#b9cfc4]/50 bg-[#f4f8f5] px-3 py-2 text-xs font-bold text-[#12332a]">
                  {installationId || "…"}
                </code>
                <Button variant="outline" size="sm" onClick={copyId} className="shrink-0 border-[#b9cfc4] text-[#1f6f54] h-9">
                  {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                  <span className="ml-1.5">{copied ? "Copié" : "Copier"}</span>
                </Button>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3 text-center">
                <div className="rounded-xl bg-[#f4f8f5] p-3">
                  <p className="text-2xl font-black text-[#12332a]">{employeeCount}</p>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-[#4d665d]">Employés</p>
                </div>
                <div className="rounded-xl bg-[#f4f8f5] p-3">
                  <p className="text-2xl font-black text-[#12332a]">{activePaid.length}<span className="text-sm text-[#4d665d]"> / {paidModules.length}</span></p>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-[#4d665d]">Modules payants</p>
                </div>
              </div>
            </Card>
          </div>

          {/* Base pack */}
          <section>
            <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
              <h2 className="font-[family-name:var(--font-heading)] text-xl sm:text-2xl font-bold text-[#12332a]">{BASE_PACK_NAME}</h2>
              <p className="text-sm font-bold text-[#1f6f54]">
                {formatPrice(BASE_PACK_PRICE_HT)} <span className="font-medium text-[#4d665d]">{PRICE_UNIT}</span>
              </p>
            </div>
            <Card className="border-[#b9cfc4] bg-white p-4 sm:p-6 rounded-2xl">
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {baseModules.map((m) => (
                  <div key={m.key} className="flex items-start gap-3 rounded-xl bg-[#f4f8f5] p-3 sm:p-4">
                    <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
                    <div className="min-w-0">
                      <p className="font-bold text-[#12332a] text-sm sm:text-base">{m.name}</p>
                      <p className="text-xs text-[#4d665d]">{m.description}</p>
                    </div>
                  </div>
                ))}
                {!ready && <p className="text-sm text-[#4d665d]">Chargement…</p>}
              </div>
            </Card>
          </section>

          {/* Paid modules */}
          <section>
            <h2 className="mb-3 font-[family-name:var(--font-heading)] text-xl sm:text-2xl font-bold text-[#12332a] flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-[#a67c2e]" /> Modules complémentaires
            </h2>
                        {ready && paidModules.length === 0 && (
              <Card className="border-[#b9cfc4] bg-white p-6 rounded-2xl text-sm text-[#4d665d]">
                Aucun module complémentaire n'est disponible pour le moment. Les nouveaux modules proposés par {VENDOR} apparaîtront ici.
              </Card>
            )}
<div className="grid gap-4 sm:gap-6 sm:grid-cols-2 2xl:grid-cols-4">
              {paidModules.map((m: AppModule) => (
                <Card
                  key={m.key}
                  className={cn(
                    "relative flex flex-col bg-white p-5 sm:p-6 rounded-2xl border-2 transition-shadow hover:shadow-lg",
                    m.active ? "border-emerald-300" : "border-[#b9cfc4]/60"
                  )}
                >
                  <div className="flex items-start justify-between gap-3">
                    <h3 className="font-bold text-lg text-[#12332a] leading-tight">{m.name}</h3>
                    <span
                      className={cn(
                        "shrink-0 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-black uppercase tracking-wider border",
                        m.active ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-[#f4f8f5] text-[#4d665d] border-[#b9cfc4]/60"
                      )}
                    >
                      {m.active ? <Check className="h-3 w-3" /> : <Lock className="h-3 w-3" />}
                      {m.active ? "Installé" : "Verrouillé"}
                    </span>
                  </div>
                  <p className="mt-2 text-sm text-[#4d665d]">{m.description}</p>
                  <ul className="mt-3 space-y-1.5 text-sm text-[#12332a]">
                    {m.features.map((f) => (
                      <li key={f} className="flex items-start gap-2">
                        <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#1f6f54]" /> <span>{f}</span>
                      </li>
                    ))}
                  </ul>
                  {m.requires.length > 0 && (
                    <p className="mt-3 text-xs font-medium text-[#a67c2e]">Nécessite : {m.requires.map(nameOf).join(", ")}</p>
                  )}
                  {m.licensed && !m.active && m.missingRequirements.length > 0 && (
                    <p className="mt-2 rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-xs font-medium text-amber-800">
                      Fichier installé, mais il manque : {m.missingRequirements.join(", ")}.
                    </p>
                  )}
                  <div className="mt-auto pt-5 flex items-end justify-between gap-2">
                    <p className="font-[family-name:var(--font-heading)] text-2xl font-black text-[#1f6f54] leading-none">
                      + {formatPrice(m.priceHT)}
                      <span className="block mt-1 text-[11px] font-medium text-[#4d665d]">{PRICE_UNIT}</span>
                    </p>
                    {m.active && (
                      <p className="text-right text-[11px] text-[#4d665d]">
                        {m.expiresAt ? <>Valable jusqu'au<br /><span className="font-bold text-[#12332a]">{fmtDate(m.expiresAt)}</span></> : <span className="font-bold text-[#12332a]">Licence perpétuelle</span>}
                      </p>
                    )}
                  </div>
                </Card>
              ))}
            </div>
          </section>

          {/* Installed files */}
          <section className="pb-10">
            <h2 className="mb-3 font-[family-name:var(--font-heading)] text-xl sm:text-2xl font-bold text-[#12332a]">Fichiers modules installés</h2>
            <Card className="border-[#b9cfc4] bg-white rounded-2xl overflow-hidden">
              {licenses.length === 0 ? (
                <p className="p-6 text-sm text-[#4d665d]">Aucun fichier module installé pour le moment.</p>
              ) : (
                <ul className="divide-y divide-[#dde9e3]">
                  {licenses.map((l) => (
                    <li key={l.licenseId} className="flex flex-col gap-3 p-4 sm:p-5 sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0">
                        <p className="font-bold text-[#12332a] break-words">{l.modules.map(nameOf).join(" · ")}</p>
                        <p className="mt-0.5 text-xs text-[#4d665d] break-all">
                          {l.licenseId} — {l.client}
                        </p>
                        <p className="mt-0.5 text-xs text-[#4d665d]">
                          Installé le {fmtDate(l.installedAt)}{l.installedBy ? ` par ${l.installedBy}` : ""} ·{" "}
                          {l.expiresAt ? (
                            <span className={cn("font-bold", l.expired ? "text-red-600" : "text-[#12332a]")}>
                              {l.expired ? "Expiré le" : "Expire le"} {fmtDate(l.expiresAt)}
                            </span>
                          ) : <span className="font-bold text-[#12332a]">Perpétuel</span>}
                          {l.maxEmployees ? ` · ${l.maxEmployees} employés max` : ""}
                        </p>
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleRemove(l.licenseId, l.modules.map(nameOf).join(", "))}
                        className="shrink-0 self-start sm:self-auto border-red-200 text-red-600 hover:bg-red-50"
                      >
                        <Trash2 className="mr-1.5 h-4 w-4" /> Désinstaller
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </section>
        </div>
      </main>
    </div>
  )
}

