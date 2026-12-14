"use client"

import { Sidebar } from "@/components/sidebar"
import { Card } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { currentUser } from "@/lib/mock-data"
import { User, Shield, Bell, Palette, Eye, EyeOff } from "lucide-react"

import { useState, useEffect } from "react"
import { PointageRules } from "./PointageRules"
import { gql, useMutation } from "@apollo/client"
import { useRouter } from "next/navigation"

const CHANGE_PASSWORD = gql`
  mutation ChangePassword($userId: ID!, $oldPassword: String!, $newPassword: String!) {
    changePassword(userId: $userId, oldPassword: $oldPassword, newPassword: $newPassword)
  }
`

export default function SettingsPage() {
  const router = useRouter()
  const [currentPassword, setCurrentPassword] = useState("")
  const [newPassword, setNewPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")


  const [showCurrentPassword, setShowCurrentPassword] = useState(false)
  const [showNewPassword, setShowNewPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)

  const [changePassword, { loading: updatingPassword }] = useMutation(CHANGE_PASSWORD)

  const handlePasswordUpdate = async () => {
    if (!currentPassword || !newPassword || !confirmPassword) {
      alert("Veuillez remplir tous les champs")
      return
    }

    if (newPassword !== confirmPassword) {
      alert("Les nouveaux mots de passe ne correspondent pas")
      return
    }

    try {
      if (!currentUser?.id) {
        alert("Utilisateur non identifié")
        return
      }

      await changePassword({
        variables: {
          userId: currentUser.id,
          oldPassword: currentPassword,
          newPassword: newPassword
        }
      })

      alert("Mot de passe modifié avec succès")
      setCurrentPassword("")
      setNewPassword("")
      setConfirmPassword("")
    } catch (e: any) {
      console.error(e)
      alert(e.message || "Erreur lors de la modification du mot de passe")
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#f4f8f5] lg:flex-row">
      <Sidebar />
      <main className="flex-1 overflow-y-auto pt-16 lg:pt-0">
        <div className="border-b border-[#b9cfc4] bg-white p-4 sm:p-6 shadow-sm">
          <p className="pa-eyebrow">Compte</p>
          <h1 className="font-[family-name:var(--font-heading)] text-2xl sm:text-3xl font-bold text-[#1f6f54]">
            Paramètres
          </h1>
          <p className="mt-1 text-sm sm:text-base text-[#4d665d]">Gérer votre compte et vos préférences</p>
        </div>

        <div className="p-4 sm:p-6">
          <div className="space-y-4 sm:space-y-6">
            {currentUser?.role === "admin" && <PointageRules />}

            <Card className="border-[#b9cfc4] bg-white p-4 sm:p-6 shadow-md">
              <div className="mb-4 flex items-center gap-2">
                <User className="h-5 w-5 text-[#1f6f54]" />
                <h3 className="font-[family-name:var(--font-heading)] text-base sm:text-lg font-semibold text-[#12332a]">
                  Informations du Profil
                </h3>
              </div>
              <div className="space-y-4">
                <div>
                  <label htmlFor="name" className="mb-2 block text-sm font-medium text-[#12332a]">
                    Nom Complet
                  </label>
                  <Input
                    id="name"
                    defaultValue={currentUser.name}
                    className="bg-[#f4f8f5] border-[#b9cfc4] text-[#4d665d]"
                    disabled
                  />
                </div>
                <div>
                  <label htmlFor="email" className="mb-2 block text-sm font-medium text-[#12332a]">
                    Adresse Email
                  </label>
                  <Input
                    id="email"
                    type="email"
                    defaultValue={currentUser.email}
                    className="bg-[#f4f8f5] border-[#b9cfc4] text-[#4d665d]"
                    disabled
                  />
                </div>
                <div>
                  <label htmlFor="department" className="mb-2 block text-sm font-medium text-[#12332a]">
                    Département
                  </label>
                  <Input
                    id="department"
                    defaultValue={currentUser.department}
                    className="bg-[#f4f8f5] border-[#b9cfc4] text-[#4d665d]"
                    disabled
                  />
                </div>
<p className="text-sm text-[#4d665d]">Ces informations se modifient dans « Gestion Accès », par l'administrateur.</p>
              </div>
            </Card>

            <Card className="border-[#b9cfc4] bg-white p-4 sm:p-6 shadow-md">
              <div className="mb-4 flex items-center gap-2">
                <Shield className="h-5 w-5 text-[#1f6f54]" />
                <h3 className="font-[family-name:var(--font-heading)] text-base sm:text-lg font-semibold text-[#12332a]">
                  Sécurité
                </h3>
              </div>
              <div className="space-y-4">
                <div>
                  <label htmlFor="current-password" className="mb-2 block text-sm font-medium text-[#12332a]">
                    Mot de Passe Actuel
                  </label>
                  <div className="relative">
                    <Input
                      id="current-password"
                      type={showCurrentPassword ? "text" : "password"}
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      className="bg-[#f4f8f5] border-[#b9cfc4] text-[#12332a] pr-10"
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="absolute right-0 top-0 h-full px-3 py-2 hover:bg-transparent"
                      onClick={() => setShowCurrentPassword(!showCurrentPassword)}
                    >
                      {showCurrentPassword ? (
                        <EyeOff className="h-4 w-4 text-[#1f6f54]" />
                      ) : (
                        <Eye className="h-4 w-4 text-[#1f6f54]" />
                      )}
                    </Button>
                  </div>
                </div>
                <div>
                  <label htmlFor="new-password" className="mb-2 block text-sm font-medium text-[#12332a]">
                    Nouveau Mot de Passe
                  </label>
                  <div className="relative">
                    <Input
                      id="new-password"
                      type={showNewPassword ? "text" : "password"}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className="bg-[#f4f8f5] border-[#b9cfc4] text-[#12332a] pr-10"
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="absolute right-0 top-0 h-full px-3 py-2 hover:bg-transparent"
                      onClick={() => setShowNewPassword(!showNewPassword)}
                    >
                      {showNewPassword ? (
                        <EyeOff className="h-4 w-4 text-[#1f6f54]" />
                      ) : (
                        <Eye className="h-4 w-4 text-[#1f6f54]" />
                      )}
                    </Button>
                  </div>
                </div>
                <div>
                  <label htmlFor="confirm-password" className="mb-2 block text-sm font-medium text-[#12332a]">
                    Confirmer le Mot de Passe
                  </label>
                  <div className="relative">
                    <Input
                      id="confirm-password"
                      type={showConfirmPassword ? "text" : "password"}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      className="bg-[#f4f8f5] border-[#b9cfc4] text-[#12332a] pr-10"
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="absolute right-0 top-0 h-full px-3 py-2 hover:bg-transparent"
                      onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                    >
                      {showConfirmPassword ? (
                        <EyeOff className="h-4 w-4 text-[#1f6f54]" />
                      ) : (
                        <Eye className="h-4 w-4 text-[#1f6f54]" />
                      )}
                    </Button>
                  </div>
                </div>
                <Button
                  variant="outline"
                  className="border-[#b9cfc4] text-[#12332a] hover:bg-[#f4f8f5] bg-transparent w-full sm:w-auto"
                  onClick={handlePasswordUpdate}
                  disabled={updatingPassword}
                >
                  {updatingPassword ? "Modification..." : "Modifier le Mot de Passe"}
                </Button>
              </div>
            </Card>



            <Card className="border-[#b9cfc4] bg-white p-4 sm:p-6 shadow-md">
              <div className="mb-4 flex items-center gap-2">
                <Palette className="h-5 w-5 text-[#1f6f54]" />
                <h3 className="font-[family-name:var(--font-heading)] text-base sm:text-lg font-semibold text-[#12332a]">
                  Apparence
                </h3>
              </div>
              <div className="space-y-4">
                <div className="flex items-center gap-3">
                  <div className="h-10 w-10 sm:h-12 sm:w-12 flex-shrink-0 rounded-lg bg-gradient-to-br from-[#1f6f54] to-[#a67c2e] neon-glow" />
                  <div>
                    <p className="font-medium text-[#12332a] text-sm sm:text-base">Thème Bronze Élégance (Actif)</p>
                    <p className="text-xs sm:text-sm text-[#4d665d]">Tons crème avec accents bronze lumineux</p>
                  </div>
                </div>
              </div>
            </Card>
          </div>
        </div>
      </main>
    </div>
  )
}
