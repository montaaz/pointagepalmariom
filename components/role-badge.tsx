import type { Role } from "@/lib/mock-data"

export function RoleBadge({ role }: { role: Role }) {
  const styles = {
    admin: "bg-[#1f6f54]/15 text-[#1f6f54] border-[#1f6f54]/40",
    manager: "bg-[#a67c2e]/15 text-[#a67c2e] border-[#a67c2e]/40",
    user: "bg-[#c9a227]/15 text-[#c9a227] border-[#c9a227]/40",
  }

  const roleNames = {
    admin: "Admin",
    manager: "Gérant",
    user: "Employé",
  }

  return (
    <span className={`rounded-full border px-2 sm:px-3 py-1 text-xs font-medium ${styles[role]}`}>
      {roleNames[role]}
    </span>
  )
}
