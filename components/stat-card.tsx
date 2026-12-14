"use client"

import type { LucideIcon } from "lucide-react"
import { Card } from "@/components/ui/card"
import { useRouter } from "next/navigation"

interface StatCardProps {
  title: string
  value: string | number
  change?: string
  icon: LucideIcon
  trend?: "up" | "down" | "neutral"
  color: "bronze" | "copper" | "gold" | "red"
  href?: string
  onClick?: () => void
  className?: string
}

export function StatCard({ title, value, change, icon: Icon, trend, color, href, onClick, className }: StatCardProps) {
  const router = useRouter()
  const colorClasses = {
    bronze: "from-[#1f6f54]/20 to-[#1f6f54]/5 text-[#1f6f54] border-[#1f6f54]/30",
    copper: "from-[#a67c2e]/20 to-[#a67c2e]/5 text-[#a67c2e] border-[#a67c2e]/30",
    gold: "from-[#c9a227]/20 to-[#c9a227]/5 text-[#c9a227] border-[#c9a227]/30",
    red: "from-red-200 to-red-50 text-red-600 border-red-300",
  }

  const trendClasses = {
    up: "text-emerald-600",
    down: "text-red-500",
    neutral: "text-[#4d665d]/60",
  }

  const handleClick = () => {
    if (onClick) {
      onClick()
    } else if (href) {
      router.push(href)
    }
  }

  const clickable = !!href || !!onClick

  return (
    <Card
      className={`p-3.5 sm:p-4 lg:p-5 gap-0 transition-all h-full ${clickable ? "cursor-pointer hover:-translate-y-0.5 active:scale-[0.98]" : ""
        } ${className || ""}`}
      onClick={handleClick}
    >
      <div className="flex items-start justify-between gap-2 lg:gap-4 h-full">
        <div className="min-w-0 flex-1 flex flex-col justify-between h-full">
          <div>
            <p className="text-[11px] sm:text-xs font-medium text-[#4d665d] leading-tight">{title}</p>
            <p className="mt-1 sm:mt-1.5 font-[family-name:var(--font-heading)] text-2xl sm:text-3xl font-semibold text-[#12332a] tracking-tight break-words">
              {value}
            </p>
          </div>
          {change && (
            <p
              className={`mt-2 text-[11px] sm:text-xs font-medium leading-snug ${trendClasses[trend || "neutral"]}`}
            >
              {change}
            </p>
          )}
        </div>
        <div className={`flex-shrink-0 rounded-full bg-gradient-to-br p-2 sm:p-2.5 ${colorClasses[color]} border-0`}>
          <Icon className="h-4 w-4 sm:h-5 sm:w-5" />
        </div>
      </div>
    </Card>
  )
}
